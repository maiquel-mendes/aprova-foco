#!/usr/bin/env bash
# Lanes de trabalho paralelas do AprovaFoco.
#
# Uma lane é o conjunto: git worktree + branch + porta de dev + banco Postgres
# + .env próprios. O checkout canônico continua sendo o ambiente principal;
# nenhuma lane altera a `main`.
#
# Uso:
#   scripts/lane.sh new <slug> [--port N] [--type feature|fix|docs|chore] [--base main]
#   scripts/lane.sh list
#   scripts/lane.sh env <slug>
#   scripts/lane.sh dev <slug>
#   scripts/lane.sh open <slug>
#   scripts/lane.sh run <slug> --agent <papel> "<instrução>"
#   scripts/lane.sh sync <slug> [--base main]
#   scripts/lane.sh rm <slug> [--force] [--drop-db] [--base main]
#
# Regras: docs/runbooks/paralelismo-lanes.md. Decisão: ADR-0023.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(git -C "$SCRIPT_DIR/.." rev-parse --show-toplevel)"
# O diretório principal é o primeiro listado por `git worktree list`.
CANONICAL="$(git -C "$REPO_ROOT" worktree list --porcelain | awk 'NR == 1 && $1 == "worktree" { sub(/^worktree /, ""); print }')"
LANES_DIR="${LANES_DIR:-$(dirname "$CANONICAL")/$(basename "$CANONICAL")-worktrees}"
DB_PREFIX="${LANE_DB_PREFIX:-aprovafoco_}"

die() {
  echo "erro: $*" >&2
  exit 1
}

info() {
  echo "lane: $*"
}

usage() {
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "${BASH_SOURCE[0]}"
}

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "'$1' não encontrado no PATH"
}

validate_slug() {
  [[ "$1" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] ||
    die "slug inválido '$1': use minúsculas, números e hífens (ex.: feat-pdf-chunked)"
}

worktree_of() {
  echo "$LANES_DIR/$1"
}

# Valida o slug e devolve o diretório da lane, garantindo que fica sob LANES_DIR.
resolve_lane() {
  local slug="${1:-}"
  [ -n "$slug" ] || die "informe o slug"
  validate_slug "$slug"
  local worktree="$LANES_DIR/$slug"
  [ -d "$worktree" ] || die "lane '$slug' não existe"
  local resolved base
  resolved="$(cd -- "$worktree" && pwd -P)"
  base="$(cd -- "$LANES_DIR" && pwd -P)"
  case "$resolved" in
    "$base"/*) ;;
    *) die "lane '$slug' resolve fora de $LANES_DIR: $resolved" ;;
  esac
  printf '%s\n' "$worktree"
}

# Serializa a criação de lanes (porta e banco não podem ser escolhidos em paralelo).
acquire_lock() {
  mkdir -p "$LANES_DIR"
  if command -v flock >/dev/null 2>&1; then
    exec 9>"$LANES_DIR/.lane.lock"
    flock 9
  else
    echo "aviso: flock ausente; a criação de lanes não será serializada" >&2
  fi
}

branch_of() {
  local slug="$1" type="${2:-feature}"
  echo "$type/$slug"
}

db_of() {
  echo "${DB_PREFIX}$(printf '%s' "$1" | tr '-' '_')"
}

# Lê KEY=valor de um .env sem executar o arquivo.
env_value() {
  local file="$1" key="$2"
  [ -f "$file" ] || return 1
  sed -n "s/^${key}=//p" "$file" | tail -n 1 | sed 's/^["'\'']//; s/["'\'']$//'
}

canonical_db_url() {
  local from_env
  from_env="$(env_value "$CANONICAL/.env" DATABASE_URL || true)"
  echo "${DATABASE_URL:-${from_env:-postgres://aprovafoco:aprovafoco@localhost:5432/aprovafoco}}"
}

with_db_name() {
  local url="$1" name="$2" base query=""
  base="${url%%\?*}"
  [[ "$url" == *\?* ]] && query="?${url#*\?}"
  echo "${base%/*}/$name$query"
}

port_in_use() {
  if command -v lsof >/dev/null 2>&1; then
    lsof -ti:"$1" >/dev/null 2>&1
  elif command -v ss >/dev/null 2>&1; then
    ss -ltn 2>/dev/null | awk '{ print $4 }' | grep -qE "[:.]$1$"
  else
    return 1
  fi
}

next_port() {
  local port=3101 lane
  # Portas já reservadas pelas lanes existentes têm prioridade sobre a busca.
  # `${line#worktree }` preserva caminhos com espaço (awk truncaria no $2).
  while IFS= read -r line; do
    case "$line" in
      worktree\ *)
        lane="${line#worktree }"
        [ "$lane" = "$CANONICAL" ] && continue
        local reserved
        reserved="$(env_value "$lane/.env" PORT || true)"
        if [[ "$reserved" =~ ^[0-9]+$ ]] && [ "$reserved" -ge "$port" ]; then
          port=$((reserved + 1))
        fi
        ;;
    esac
  done < <(git -C "$CANONICAL" worktree list --porcelain)
  while port_in_use "$port"; do
    port=$((port + 1))
  done
  echo "$port"
}

ensure_database() {
  local db_name="$1" admin_url="$2"
  if ! command -v psql >/dev/null 2>&1 || ! command -v createdb >/dev/null 2>&1; then
    echo "aviso: psql/createdb ausentes; crie o banco '$db_name' manualmente antes de migrar" >&2
    return 1
  fi
  if ! psql "$admin_url" -tAc 'SELECT 1' >/dev/null 2>&1; then
    echo "aviso: sem conexão com o Postgres em $admin_url; crie o banco '$db_name' manualmente" >&2
    return 1
  fi
  local exists
  exists="$(psql "$admin_url" -tAc "SELECT 1 FROM pg_database WHERE datname='$db_name'" 2>/dev/null || true)"
  if [ "$exists" = "1" ]; then
    info "banco '$db_name' já existe; reutilizando"
    return 0
  fi
  if ! createdb --maintenance-db="$admin_url" "$db_name"; then
    echo "aviso: não foi possível criar '$db_name'; crie manualmente" >&2
    return 1
  fi
  info "banco '$db_name' criado"
}

cmd_new() {
  local slug="" port="" type="feature" base="main"
  while [ $# -gt 0 ]; do
    case "$1" in
      --port) port="${2:?--port exige um número}"; shift 2 ;;
      --type) type="${2:?--type exige um valor}"; shift 2 ;;
      --base) base="${2:?--base exige uma ref}"; shift 2 ;;
      -*) die "opção desconhecida: $1" ;;
      *) slug="$1"; shift ;;
    esac
  done
  [ -n "$slug" ] || die "informe o slug: scripts/lane.sh new <slug>"
  validate_slug "$slug"
  if [ -n "$port" ]; then
    [[ "$port" =~ ^[0-9]+$ ]] || die "--port exige um número (ex.: --port 3101)"
    [ "$port" -ge 1024 ] && [ "$port" -le 65535 ] || die "--port fora da faixa 1024-65535: $port"
  fi
  acquire_lock

  local worktree branch dir_url db_name db_ready=false
  worktree="$(worktree_of "$slug")"
  branch="$(branch_of "$slug" "$type")"
  db_name="$(db_of "$slug")"

  [ ! -e "$worktree" ] || die "worktree já existe: $worktree"
  if git -C "$CANONICAL" show-ref --verify --quiet "refs/heads/$branch"; then
    die "branch já existe: $branch"
  fi

  if [ -z "$port" ]; then
    port="$(next_port)"
  fi
  dir_url="$(with_db_name "$(canonical_db_url)" "$db_name")"

  mkdir -p "$LANES_DIR"
  info "criando worktree $branch em $worktree"
  git -C "$CANONICAL" worktree add -q -b "$branch" "$worktree" "$base"

  local env_src="$CANONICAL/.env"
  [ -f "$env_src" ] || env_src="$CANONICAL/.env.example"
  {
    grep -vE '^(PORT|DATABASE_URL)=' "$env_src" || true
    echo "PORT=$port"
    echo "DATABASE_URL=\"$dir_url\""
  } >"$worktree/.env"
  info ".env criado (PORT=$port, banco=$db_name)"

  ensure_database "$db_name" "$(canonical_db_url)" && db_ready=true || db_ready=false

  info "instalando dependências (npm ci)"
  (cd "$worktree" && npm ci --prefer-offline --no-audit --fund=false >/dev/null)

  if [ "$db_ready" = true ] && [ -f "$worktree/drizzle.config.ts" ]; then
    info "aplicando migrações no banco da lane"
    (cd "$worktree" && DATABASE_URL="$dir_url" npx drizzle-kit migrate >/dev/null)
  else
    echo "aviso: migrações não aplicadas; crie o banco '$db_name' e rode 'DATABASE_URL=$dir_url npx drizzle-kit migrate'" >&2
  fi

  cat <<EOF

Lane pronta.
  diretório : $worktree
  branch    : $branch
  porta     : $port
  banco     : $db_name
  dev       : scripts/lane.sh dev $slug
  agente    : scripts/lane.sh run $slug --agent developer "<instrução>"
  remover   : scripts/lane.sh rm $slug
EOF
}

cmd_list() {
  require_cmd git
  printf '%-28s %-34s %-6s %s\n' "SLUG" "BRANCH" "PORT" "DIRETÓRIO"
  local path="" branch="" skip=false
  while IFS= read -r line; do
    case "$line" in
      worktree\ *)
        path="${line#worktree }"
        branch=""
        skip=false
        if [ "$path" = "$CANONICAL" ]; then
          skip=true
        fi
        ;;
      branch\ *)
        branch="${line#branch refs/heads/}"
        if [ "$skip" = false ]; then
          local port
          port="$(env_value "$path/.env" PORT || echo '-')"
          printf '%-28s %-34s %-6s %s\n' "$(basename "$path")" "$branch" "${port:--}" "$path"
        fi
        ;;
    esac
  done < <(git -C "$CANONICAL" worktree list --porcelain)
}

cmd_env() {
  local slug="${1:?informe o slug}"
  local worktree
  worktree="$(resolve_lane "$slug")"
  local port db
  port="$(env_value "$worktree/.env" PORT || echo 3101)"
  db="$(env_value "$worktree/.env" DATABASE_URL || true)"
  echo "export PORT=$port"
  echo "export DATABASE_URL=\"$db\""
}

cmd_dev() {
  local slug="${1:?informe o slug}"
  local worktree port
  worktree="$(resolve_lane "$slug")"
  port="$(env_value "$worktree/.env" PORT || echo 3101)"
  cd "$worktree"
  PORT="$port" exec bash scripts/dev-server.sh
}

cmd_open() {
  local slug="${1:?informe o slug}"
  local worktree
  worktree="$(resolve_lane "$slug")"
  cd "$worktree"
  exec opencode .
}

cmd_run() {
  local slug="${1:?informe o slug}"
  shift
  local agent="developer" title="" prompt=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --agent) agent="${2:?--agent exige um papel}"; shift 2 ;;
      --title) title="${2:?--title exige um texto}"; shift 2 ;;
      *) prompt="${prompt:+$prompt }$1"; shift ;;
    esac
  done
  [ -n "$prompt" ] || die 'informe a instrução entre aspas'
  case "$agent" in
    arquiteto | design | developer | testing | security | review | versionamento) ;;
    build)
      die "o papel build é interativo; despache um dos sete papéis (build mantém 'ask' para merge)"
      ;;
    *) die "papel inválido '$agent': use arquiteto, design, developer, testing, security, review ou versionamento" ;;
  esac
  local worktree port
  worktree="$(resolve_lane "$slug")"
  port="$(env_value "$worktree/.env" PORT || echo 3101)"
  require_cmd opencode
  info "despachando agente '$agent' na lane '$slug'"
  local extra=()
  if [ -n "$title" ]; then
    extra=(--title "$title")
  fi
  # O processo filho não herda agente SSH nem helper de credencial: sem isso,
  # `--auto` poderia aprovar um push composto (ex.: `xargs git push`) que a
  # denylist textual não alcança. Isto reduz a superfície, não é sandbox.
  (
    cd "$worktree"
    env -u SSH_AUTH_SOCK -u GIT_ASKPASS -u SSH_ASKPASS \
      GIT_TERMINAL_PROMPT=0 \
      GIT_CONFIG_COUNT=1 \
      GIT_CONFIG_KEY_0=credential.helper \
      GIT_CONFIG_VALUE_0= \
      PORT="$port" \
      opencode run --auto --agent "$agent" ${extra[@]+"${extra[@]}"} "$prompt"
  )
}

cmd_sync() {
  local slug="${1:?informe o slug}"
  shift
  local base="main"
  while [ $# -gt 0 ]; do
    case "$1" in
      --base) base="${2:?--base exige uma ref}"; shift 2 ;;
      *) die "argumento desconhecido: $1" ;;
    esac
  done
  local worktree
  worktree="$(resolve_lane "$slug")"
  git -C "$worktree" rebase "$base"
}

cmd_rm() {
  local slug="${1:?informe o slug}"
  shift
  local force=false drop_db=false base="main"
  while [ $# -gt 0 ]; do
    case "$1" in
      --force) force=true; shift ;;
      --drop-db) drop_db=true; shift ;;
      --base) base="${2:?--base exige uma ref}"; shift 2 ;;
      *) die "argumento desconhecido: $1" ;;
    esac
  done
  local worktree db_name dirty branch force_flag=()
  worktree="$(resolve_lane "$slug")"
  dirty="$(git -C "$worktree" status --porcelain)"
  if [ -n "$dirty" ] && [ "$force" != true ]; then
    die "lane '$slug' tem alterações não commitadas; use --force após revisar"
  fi
  branch="$(git -C "$worktree" rev-parse --abbrev-ref HEAD)"
  if [ "$force" != true ] && ! git -C "$CANONICAL" merge-base --is-ancestor "$branch" "$base" 2>/dev/null; then
    die "lane '$slug' ($branch) não está mesclada em $base; use --force após revisar"
  fi
  if [ "$force" = true ]; then
    force_flag=(--force)
  fi
  git -C "$CANONICAL" worktree remove ${force_flag[@]+"${force_flag[@]}"} "$worktree"
  info "worktree removido: $worktree"
  if [ "$drop_db" = true ]; then
    db_name="$(db_of "$slug")"
    if command -v dropdb >/dev/null 2>&1; then
      dropdb --maintenance-db="$(canonical_db_url)" --if-exists "$db_name"
      info "banco '$db_name' removido"
    else
      echo "aviso: dropdb ausente; remova o banco '$db_name' manualmente" >&2
    fi
  fi
}

main() {
  local command="${1:-}"
  shift || true
  case "$command" in
    new) cmd_new "$@" ;;
    list|status) cmd_list ;;
    env) cmd_env "$@" ;;
    dev) cmd_dev "$@" ;;
    open) cmd_open "$@" ;;
    run) cmd_run "$@" ;;
    sync) cmd_sync "$@" ;;
    rm) cmd_rm "$@" ;;
    "" | -h | --help | help) usage ;;
    *) die "comando desconhecido: $command (use --help)" ;;
  esac
}

main "$@"

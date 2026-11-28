import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const errors = [];

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function git(args) {
  return execFileSync('git', args, {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

function check(condition, message) {
  if (!condition) errors.push(message);
}

function unquote(value) {
  return value.replace(/^["']|["']$/g, '');
}

/** Subconjunto de YAML suficiente para o frontmatter dos manifestos e pareceres. */
function parseFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return {};
  const end = lines.indexOf('---', 1);
  if (end < 0) return {};
  const out = {};
  let key = null;
  for (const line of lines.slice(1, end)) {
    const item = line.match(/^\s*-\s+(.+?)\s*$/);
    if (item && key) {
      out[key].push(unquote(item[1]));
      continue;
    }
    const pair = line.match(/^([A-Za-z_][\w-]*):\s*(.*?)\s*$/);
    if (pair) {
      key = pair[1];
      out[key] = pair[2] === '' ? [] : unquote(pair[2]);
    }
  }
  return out;
}

function localBranch() {
  return git(['rev-parse', '--abbrev-ref', 'HEAD']);
}

/** No CI o checkout de PR deixa HEAD destacado; o alvo dos artefatos vem do ambiente. */
function artifactBranch() {
  return process.env.GITHUB_HEAD_REF || process.env.GITHUB_REF_NAME || localBranch();
}

/** Só isenta artefatos em push na main; PR de fork com head `main` falha fechado. */
function isPushToMain(branch) {
  const event = process.env.GITHUB_EVENT_NAME;
  if (event === 'pull_request' || event === 'pull_request_target') return false;
  if (process.env.GITHUB_HEAD_REF) return false;
  return branch === 'main';
}

function resolveBase(declared) {
  if (declared) {
    try {
      git(['rev-parse', '--verify', declared]);
      return declared;
    } catch {
      errors.push(`base declarada no manifesto não existe: ${declared}`);
      return null;
    }
  }
  const branch = localBranch();
  if (branch !== 'main') return 'main';
  try {
    return git(['rev-parse', 'HEAD^2']);
  } catch {
    return 'HEAD^';
  }
}

/** Arquivos do diff mais árvore de trabalho, sem os artefatos do processo. */
function changedFiles(base) {
  const committed = git(['diff', `${base}..HEAD`, '--name-only']);
  const staged = git(['diff', '--cached', '--name-only']);
  const unstaged = git(['diff', '--name-only']);
  const untracked = git(['ls-files', '--others', '--exclude-standard']);
  const isArtifact = (file) => /^docs\/deliveries\/[^/]+\/(?:MANIFESTO|REVIEW)\.md$/.test(file);
  return [
    ...new Set(
      [committed, staged, unstaged, untracked]
        .flatMap((output) => output.split('\n').filter(Boolean))
        .map((file) => file.split(' -> ').pop()),
    ),
  ].filter((file) => file && !isArtifact(file));
}

function loadFrontmatter(rel, label) {
  if (!exists(rel)) {
    errors.push(`${label} ausente: ${rel}`);
    return {};
  }
  return parseFrontmatter(read(rel));
}

const DELIVERIES = 'docs/deliveries';

/** `feat/foo` vira `feat-foo`, como nos diretórios de entrega. */
function artifactName(branch) {
  return branch.replaceAll('/', '-');
}

function manifestoPath(branch) {
  return `${DELIVERIES}/${artifactName(branch)}/MANIFESTO.md`;
}

function reviewPath(branch) {
  return `${DELIVERIES}/${artifactName(branch)}/REVIEW.md`;
}

function checkInvariants() {
  const roles = [
    'arquiteto',
    'design',
    'developer',
    'testing',
    'security',
    'review',
    'versionamento',
  ];
  const required = [
    'AGENTS.md',
    'CLAUDE.md',
    'opencode.jsonc',
    'docs/agents/README.md',
    'docs/agents/00-contexto-projeto.md',
    ...roles.map((role, i) => `docs/agents/0${i + 1}-${role}.md`),
    ...roles.map((role) => `.opencode/agents/${role}.md`),
    ...roles.map((role) => `.claude/agents/${role}.md`),
  ];
  for (const file of required) {
    check(exists(file), `arquivo de instrução ausente: ${file}`);
  }

  const rootArtifacts = fs
    .readdirSync(ROOT)
    .filter((file) => /^(?:MANIFESTO|REVIEW)_.*\.md$/.test(file));
  check(
    rootArtifacts.length === 0,
    `artefatos de entrega fora de ${DELIVERIES}/: ${rootArtifacts.join(', ')}`,
  );

  const version = JSON.parse(read('package.json')).version;
  const context = exists('docs/agents/00-contexto-projeto.md')
    ? read('docs/agents/00-contexto-projeto.md')
    : '';
  check(
    context.includes(`\`${version}\``),
    `docs/agents/00-contexto-projeto.md desatualizado: versão ${version} do package.json não aparece`,
  );

  const journal = JSON.parse(read('drizzle/meta/_journal.json'));
  const tags = journal.entries.map((entry) => entry.tag);
  const sqlFiles = fs
    .readdirSync(path.join(ROOT, 'drizzle'))
    .filter((file) => file.endsWith('.sql'));
  for (const sql of sqlFiles) {
    const tag = sql.replace(/\.sql$/, '');
    check(tags.includes(tag), `migração órfã: ${sql} não está no _journal.json`);
    const prefix = tag.match(/^\d{4}/)?.[0];
    check(
      prefix && exists(`drizzle/meta/${prefix}_snapshot.json`),
      `snapshot ausente para a migração ${tag}`,
    );
  }
  for (const tag of tags) {
    check(sqlFiles.includes(`${tag}.sql`), `entrada do journal sem SQL: ${tag}`);
  }

  const adrIndex = read('docs/adr/README.md');
  const adrs = fs
    .readdirSync(path.join(ROOT, 'docs/adr'))
    .filter((file) => /^\d{4}-.*\.md$/.test(file));
  for (const adr of adrs) {
    check(adrIndex.includes(`./${adr}`), `ADR não indexado em docs/adr/README.md: ${adr}`);
  }

  const config = JSON.parse(read('opencode.jsonc').replace(/,\s*([}\]])/g, '$1'));
  for (const entry of config.instructions ?? []) {
    check(exists(entry), `instrução configurada não existe: ${entry}`);
  }

  for (const file of required.filter((item) => item.startsWith('docs/agents/'))) {
    if (!exists(file)) continue;
    const text = read(file);
    check(text.includes('## 1.'), `spec sem estrutura canônica (seção 1 ausente): ${file}`);
  }
}

function checkBranch() {
  check(localBranch() !== 'main', 'commit direto na main é proibido; crie uma branch de trabalho');
}

function isMergeCommit() {
  try {
    git(['rev-parse', '--verify', 'HEAD^2']);
    return true;
  } catch {
    return false;
  }
}

function checkDeliveryArtifacts(branch) {
  if (isPushToMain(branch)) {
    // Manifesto e parecer pertencem à branch mesclada, não ao merge commit.
    check(isMergeCommit(), 'main só recebe merge --no-ff; commit direto não é permitido');
    return;
  }
  checkManifesto(branch);
  checkReview(branch);
}

function checkManifesto(branch) {
  const fm = loadFrontmatter(manifestoPath(branch), `manifesto da branch ${branch}`);
  check(Boolean(fm.agente), 'manifesto sem campo agente');
  check(fm.branch === branch, `manifesto declara branch "${fm.branch}"`);
  check(Boolean(fm.base), 'manifesto sem campo base');
  check(
    Array.isArray(fm.arquivos_alterados) && fm.arquivos_alterados.length > 0,
    'manifesto sem arquivos_alterados',
  );
  check(
    Array.isArray(fm.verificacoes_executadas) && fm.verificacoes_executadas.length > 0,
    'manifesto sem verificacoes_executadas',
  );
  check(Boolean(fm.delegado_para_revisao), 'manifesto sem delegado_para_revisao');
  if (!Array.isArray(fm.arquivos_alterados)) return;

  const base = resolveBase(fm.base);
  if (!base) return;
  const changed = changedFiles(base);
  const declared = fm.arquivos_alterados;
  const missing = changed.filter((file) => !declared.includes(file));
  const stale = declared.filter((file) => !changed.includes(file));
  check(missing.length === 0, `arquivos ausentes no manifesto: ${missing.join(', ')}`);
  check(stale.length === 0, `arquivos inexistentes no manifesto: ${stale.join(', ')}`);
}

function checkReview(branch) {
  const fm = loadFrontmatter(reviewPath(branch), `parecer da branch ${branch}`);
  check(Boolean(fm.revisor), 'parecer sem campo revisor');
  check(Boolean(fm.autor), 'parecer sem campo autor');
  check(fm.revisor !== fm.autor, 'revisor é o próprio autor (auto-revisão)');
  check(fm.resultado === 'APROVADO', `resultado do parecer: ${fm.resultado ?? 'ausente'}`);
  check(
    Array.isArray(fm.veredito_por_arquivo) && fm.veredito_por_arquivo.length > 0,
    'parecer sem veredito_por_arquivo',
  );
  if (!Array.isArray(fm.veredito_por_arquivo)) return;

  const manifesto = loadFrontmatter(manifestoPath(branch), 'manifesto');
  const declared = manifesto.arquivos_alterados ?? [];
  const verdicts = new Map(
    fm.veredito_por_arquivo.map((entry) => {
      const index = entry.lastIndexOf(':');
      return [entry.slice(0, index).trim(), entry.slice(index + 1).trim()];
    }),
  );
  for (const file of declared) {
    check(verdicts.has(file), `arquivo sem veredito no parecer: ${file}`);
  }
  for (const [file, verdict] of verdicts) {
    check(
      ['APROVADO', 'PENDENTE', 'BLOQUEANTE'].includes(verdict),
      `veredito inválido para ${file}: ${verdict}`,
    );
    check(verdict !== 'BLOQUEANTE', `veredito bloqueante para ${file}`);
  }
}

const mode = process.argv[2] ?? 'all';
const target = process.argv[3] ?? artifactBranch();

if (mode === 'branch') checkBranch();
else if (mode === 'invariants') checkInvariants();
else if (mode === 'manifesto') checkManifesto(target);
else if (mode === 'review') checkReview(target);
else if (mode === 'all') {
  checkInvariants();
  checkDeliveryArtifacts(target);
} else {
  errors.push(`modo desconhecido: ${mode}`);
}

if (errors.length > 0) {
  console.error(`agentic-gate [${mode}]: FALHA`);
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}
console.log(`agentic-gate [${mode}]: OK`);

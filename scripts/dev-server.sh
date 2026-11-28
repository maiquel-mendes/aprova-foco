#!/usr/bin/env bash
# Reinicia limpo o servidor de desenvolvimento da AprovaFoco.
# Mata qualquer processo que esteja na porta 3000 antes de subir,
# evitando conflitos de porta e logs de servidor antigo.
set -euo pipefail

PORT="${PORT:-3000}"

echo "Liberando a porta ${PORT} (se houver processo antigo)..."
if command -v fuser >/dev/null 2>&1; then
  fuser -k "${PORT}/tcp" 2>/dev/null || true
elif command -v lsof >/dev/null 2>&1; then
  lsof -ti:"${PORT}" | xargs -r kill 2>/dev/null || true
fi

# Aguarda um pouco para o SO liberar a porta
sleep 1

echo "Iniciando o servidor da AprovaFoco na porta ${PORT}..."
exec tsx server.ts

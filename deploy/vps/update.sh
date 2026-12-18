#!/usr/bin/env bash
# Atualiza o FaculDoug na VPS. Rode com o usuário administrador dono de /opt/faculdoug, nunca como root: assim os
# scripts de build das dependências (better-sqlite3) não rodam como root. Só o restart usa sudo.
# Para no primeiro erro, e a versão anterior continua rodando até o restart, que é o último passo.
set -euo pipefail

git -C /opt/faculdoug pull --ff-only
cd /opt/faculdoug
pnpm install --frozen-lockfile
# Heap maior para o vite build caber na VM de 887 MB (usa o swap quando precisa).
NODE_OPTIONS=--max-old-space-size=1536 pnpm build
sudo systemctl restart faculdoug
echo "FaculDoug atualizado para o commit $(git -C /opt/faculdoug rev-parse --short HEAD)."

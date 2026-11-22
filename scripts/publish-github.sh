#!/usr/bin/env bash
set -euo pipefail

REPO_NAME="${1:-basa43-auditoria-compras-publicas}"
VISIBILITY="${2:-private}"

echo "==> Verificando dependencias..."
if ! command -v git >/dev/null 2>&1; then
  echo "Error: git no está instalado."
  exit 1
fi

if [ ! -d ".git" ]; then
  git init -b main
fi

git add .
if ! git diff --cached --quiet; then
  git commit -m "feat: Basa43 Auditoría Compras Públicas full producción + K8s + Terraform"
else
  echo "Sin cambios pendientes por confirmar."
fi

if command -v gh >/dev/null 2>&1; then
  echo "==> Publicando en GitHub usando GitHub CLI (gh)..."
  if gh auth status >/dev/null 2>&1; then
    if git remote get-url origin >/dev/null 2>&1; then
      git push -u origin main
    else
      gh repo create "$REPO_NAME" "--$VISIBILITY" --source=. --remote=origin --push
    fi
    echo "==> Repositorio publicado correctamente en GitHub."
    exit 0
  fi
fi

echo "==> GitHub CLI no autenticado o no disponible."
echo "Cree el repositorio vacío en https://github.com/new y luego ejecute:"
echo "  git remote add origin https://github.com/SU-USUARIO/${REPO_NAME##*/}.git"
echo "  git push -u origin main"

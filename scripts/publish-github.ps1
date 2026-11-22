param(
  [string]$Repo = "basa43-auditoria-compras-publicas",
  [ValidateSet("private", "public")]
  [string]$Visibility = "private"
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Error "git no está instalado en el sistema."
}

if (-not (Test-Path ".git")) {
  git init -b main
}

git add .
$status = git status --porcelain
if ($status) {
  git commit -m "feat: Basa43 Auditoría Compras Públicas full producción + K8s + Terraform"
}

if (Get-Command gh -ErrorAction SilentlyContinue) {
  try {
    gh auth status | Out-Null
    $hasOrigin = $true
    try { git remote get-url origin | Out-Null } catch { $hasOrigin = $false }
    if ($hasOrigin) {
      git push -u origin main
    } else {
      gh repo create $Repo "--$Visibility" --source=. --remote=origin --push
    }
    Write-Host "Repositorio publicado correctamente en GitHub." -ForegroundColor Green
    exit 0
  } catch {
    Write-Warning "No se detectó sesión activa en gh CLI."
  }
}

$shortRepo = ($Repo -split "/")[-1]
Write-Host "Cree el repositorio vacío en https://github.com/new y ejecute:" -ForegroundColor Yellow
Write-Host "  git remote add origin https://github.com/SU-USUARIO/$shortRepo.git"
Write-Host "  git push -u origin main"

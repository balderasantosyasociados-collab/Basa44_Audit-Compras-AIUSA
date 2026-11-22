# Basa43 Auditoría Compras Entidades Públicas — Inteligencia Forense & Normativa

Plataforma full-stack de auditoría forense y control normativo para procesos de contratación pública (ISSAI 4000 / OCDS / NOBACI), lista para producción en la nube con escalabilidad automática en **Kubernetes (HPA)** e Infraestructura como Código con **Terraform (GKE Autopilot)**.

## Capacidades Principales

- **Estación Forense y Asistente Normativo (6 pasos)**: Carga por lotes (`CSV`, `TSV`, `JSON/OCDS`), pegado tabular o ingreso manual, con validación determinística de fraccionamiento, colusión, sobrecostos y plazos legales hábiles.
- **Auditoría Multianual desde Cero (1 a 20 años)**: Resolución de entidad pública por **nombre o RNC/NIT**, generación estructurada multianual, evaluación forense completa, consolidado por ejercicio fiscal y síntesis ejecutiva con Gemini (`gemini-4-hydrogen`).
- **Historial de Sesiones (`localStorage`)**: Guardado de snapshots nombrados, restauración con respaldo automático, renombrado, importación/exportación `.json` y descarga individual en `.ZIP`.
- **Exportación `.ZIP` Full (PC y Celular)**:
  - **Expediente de Auditoría (`.ZIP`)**: Informe ejecutivo HTML autónomo, matriz de procesos, hallazgos ISSAI y consolidado multianual en CSV (BOM UTF-8) + JSON.
  - **Sistema Completo + IaC (`.ZIP`)**: Código fuente completo, `Dockerfile`, manifiestos `k8s/`, módulos `terraform/` y pipeline `.github/workflows/ci-cd.yml` desde `/api/export/system-zip`.
- **Seguridad & Producción**: Express + Helmet + Compression + Zod + `@google/genai` exclusivamente en servidor (`GEMINI_API_KEY` vía `process.env` / Secret Manager).

## Estructura del Repositorio

```text
├── server.ts                    # Servidor Express + API Gemini + /api/healthz + /api/readyz + /api/export/system-zip
├── src/                         # Aplicación React 19 + TypeScript + Tailwind CSS v4
├── k8s/                         # Manifiestos Kubernetes (Deployment, HPA v2, PDB, Ingress, NetworkPolicy)
├── terraform/                   # Infraestructura GKE Autopilot, VPC, Artifact Registry, Secret Manager
├── .github/workflows/ci-cd.yml  # Pipeline CI/CD (Typecheck, Build, Terraform validate, Kustomize, GKE deploy)
├── scripts/                     # Scripts automatizados de publicación a GitHub (Linux/macOS/Windows)
├── Dockerfile                   # Imagen multi-stage Node 22 Alpine no-root
├── docker-compose.yml           # Ejecución local reproducible en contenedor
└── DEPLOYMENT.md                # Guía paso a paso de despliegue cloud
```

## Inicio Rápido Local

```bash
npm install
cp .env.example .env
# Configure GEMINI_API_KEY en .env para habilitar consultas legales y síntesis IA en servidor
npm run dev
```

La aplicación estará disponible en `http://localhost:3000`.

### Compilación y Producción

```bash
npm run lint
npm run build
NODE_ENV=production node server.ts
```

## Publicación en GitHub

Puede publicar este repositorio completo en su cuenta de GitHub ejecutando:

- **Linux / macOS / Git Bash**:
  ```bash
  bash scripts/publish-github.sh mi-usuario/basa43-auditoria-compras-publicas
  ```
- **Windows PowerShell**:
  ```powershell
  .\scripts\publish-github.ps1 -Repo "mi-usuario/basa43-auditoria-compras-publicas"
  ```

Para activar el despliegue automático a GKE en `.github/workflows/ci-cd.yml`, defina en **GitHub Settings → Secrets and variables → Actions**:
- `GCP_PROJECT_ID`
- `GCP_WORKLOAD_IDENTITY_PROVIDER`
- `GCP_DEPLOY_SA`

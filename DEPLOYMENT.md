# Basa43 Auditoría Compras Entidades Públicas — Guía de Despliegue en Producción

## 1. Arquitectura Cloud-Native
- **Aplicación Full-Stack**: Express (`server.ts`) + React 19 / Vite + Tailwind CSS v4 + `@google/genai` (consumo exclusivo en servidor vía `/api/ai/*`).
- **Sondas Kubernetes**: `/api/healthz` (liveness/startup) y `/api/readyz` (readiness).
- **Escalabilidad Automática**: `HorizontalPodAutoscaler` (`autoscaling/v2`, 2 a 20 réplicas) sobre GKE Autopilot con `PodDisruptionBudget` (`minAvailable: 1`) y distribución multizona (`topologySpreadConstraints`).
- **Infraestructura como Código (Terraform)**: VPC privada, Cloud NAT, Artifact Registry, Secret Manager, IAM con Workload Identity y clúster GKE Autopilot.

## 2. Verificación Local con Docker
```bash
docker compose up --build -d
curl -f http://localhost:3000/api/healthz
```

## 3. Aprovisionamiento de Infraestructura con Terraform
```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars
# Edite project_id en terraform.tfvars
terraform init
terraform plan
terraform apply
```

## 4. Despliegue en Kubernetes (GKE / Kustomize)
```bash
# Configurar credenciales del clúster
eval $(terraform -chdir=terraform output -raw kubeconfig_command)

# Publicar imagen en Artifact Registry
REGISTRY=$(terraform -chdir=terraform output -raw artifact_registry_url)
docker build -t "$REGISTRY/basa43-auditoria:1.0.0" .
docker push "$REGISTRY/basa43-auditoria:1.0.0"

# Crear secreto en el namespace basa43-prod sin subir credenciales al repositorio
kubectl create namespace basa43-prod --dry-run=client -o yaml | kubectl apply -f -
kubectl -n basa43-prod create secret generic basa43-secrets \
  --from-literal=GEMINI_API_KEY="SU_CLAVE_EN_SECRET_MANAGER" \
  --dry-run=client -o yaml | kubectl apply -f -

# Aplicar manifiestos Kubernetes con HPA y NetworkPolicy
kubectl apply -k k8s/
kubectl -n basa43-prod rollout status deployment/basa43-auditoria
```

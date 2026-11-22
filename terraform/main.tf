locals {
  name_prefix = "basa43-${var.environment}"
  common_labels = {
    app         = "basa43-auditoria"
    environment = var.environment
    managed_by  = "terraform"
  }
}

resource "google_project_service" "required_apis" {
  for_each = toset([
    "compute.googleapis.com",
    "container.googleapis.com",
    "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com",
    "iam.googleapis.com",
  ])
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

# VPC & Private Subnetwork with Secondary Ranges for GKE Autopilot
resource "google_compute_network" "vpc" {
  name                    = "${local.name_prefix}-vpc"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.required_apis]
}

resource "google_compute_subnetwork" "gke_subnet" {
  name                     = "${local.name_prefix}-subnet"
  ip_cidr_range            = var.network_cidr
  region                   = var.region
  network                  = google_compute_network.vpc.id
  private_ip_google_access = true

  secondary_ip_range {
    range_name    = "pods"
    ip_cidr_range = var.pods_cidr
  }

  secondary_ip_range {
    range_name    = "services"
    ip_cidr_range = var.services_cidr
  }
}

# Cloud Router & NAT for Private Node Outbound HTTPS (Gemini API)
resource "google_compute_router" "nat_router" {
  name    = "${local.name_prefix}-router"
  region  = var.region
  network = google_compute_network.vpc.id
}

resource "google_compute_router_nat" "nat_gw" {
  name                               = "${local.name_prefix}-nat"
  router                             = google_compute_router.nat_router.name
  region                             = var.region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "ALL_SUBNETWORKS_ALL_IP_RANGES"
}

# Global Static IP for Production Ingress Load Balancer
resource "google_compute_global_address" "ingress_ip" {
  name       = "${local.name_prefix}-ingress-ip"
  depends_on = [google_project_service.required_apis]
}

# Artifact Registry for Container Images
resource "google_artifact_registry_repository" "docker_repo" {
  location      = var.region
  repository_id = "basa43-repo"
  description   = "Basa43 Auditoría Compras Entidades Públicas Docker Registry"
  format        = "DOCKER"
  labels        = local.common_labels
  depends_on    = [google_project_service.required_apis]
}

# Secret Manager Container for Gemini API Key (value populated out-of-band)
resource "google_secret_manager_secret" "gemini_api_key" {
  secret_id = "${local.name_prefix}-gemini-api-key"
  labels    = local.common_labels

  replication {
    auto {}
  }

  depends_on = [google_project_service.required_apis]
}

# Least-Privilege IAM Service Account for GKE Workload Identity
resource "google_service_account" "workload_sa" {
  account_id   = "${local.name_prefix}-workload"
  display_name = "Basa43 GKE Workload Service Account"
  depends_on   = [google_project_service.required_apis]
}

resource "google_secret_manager_secret_iam_member" "secret_accessor" {
  secret_id = google_secret_manager_secret.gemini_api_key.id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.workload_sa.email}"
}

resource "google_artifact_registry_repository_iam_member" "repo_reader" {
  location   = google_artifact_registry_repository.docker_repo.location
  repository = google_artifact_registry_repository.docker_repo.name
  role       = "roles/artifactregistry.reader"
  member     = "serviceAccount:${google_service_account.workload_sa.email}"
}

resource "google_service_account_iam_member" "workload_identity_binding" {
  service_account_id = google_service_account.workload_sa.name
  role               = "roles/iam.workloadIdentityUser"
  member             = "serviceAccount:${var.project_id}.svc.id.goog[basa43-prod/basa43-workload-sa]"
  depends_on         = [google_container_cluster.autopilot]
}

# Regional GKE Autopilot Cluster with Automatic Node & Pod Scaling
resource "google_container_cluster" "autopilot" {
  name             = var.cluster_name
  location         = var.region
  enable_autopilot = true
  network          = google_compute_network.vpc.id
  subnetwork       = google_compute_subnetwork.gke_subnet.id
  resource_labels  = local.common_labels

  ip_allocation_policy {
    cluster_secondary_range_name  = "pods"
    services_secondary_range_name = "services"
  }

  private_cluster_config {
    enable_private_nodes    = true
    enable_private_endpoint = false
    master_ipv4_cidr_block  = "172.16.0.0/28"
  }

  release_channel {
    channel = "REGULAR"
  }

  depends_on = [google_project_service.required_apis]
}

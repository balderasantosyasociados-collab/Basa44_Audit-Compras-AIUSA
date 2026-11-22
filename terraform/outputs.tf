output "cluster_name" {
  description = "Provisioned GKE Autopilot cluster name"
  value       = google_container_cluster.autopilot.name
}

output "cluster_endpoint" {
  description = "GKE control plane endpoint"
  value       = google_container_cluster.autopilot.endpoint
}

output "artifact_registry_url" {
  description = "Docker image repository URL"
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.docker_repo.repository_id}"
}

output "ingress_static_ip" {
  description = "Reserved global static IP for production HTTPS Ingress"
  value       = google_compute_global_address.ingress_ip.address
}

output "workload_service_account_email" {
  description = "Least-privilege IAM Service Account email"
  value       = google_service_account.workload_sa.email
}

output "kubeconfig_command" {
  description = "Command to configure kubectl credentials"
  value       = "gcloud container clusters get-credentials ${google_container_cluster.autopilot.name} --region ${var.region} --project ${var.project_id}"
}

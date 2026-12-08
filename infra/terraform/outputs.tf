output "cloud_run_url" {
  description = "Managed HTTPS URL of the CampusEvents Cloud Run service"
  value       = google_cloud_run_v2_service.app.uri
}

output "artifact_registry_image_base" {
  description = "Base Artifact Registry Docker image path"
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.docker_repo.repository_id}/${var.service_name}"
}

output "posters_bucket_name" {
  description = "Cloud Storage bucket for event posters"
  value       = google_storage_bucket.posters.name
}

output "pubsub_domain_events_topic" {
  description = "Pub/Sub topic for application domain events"
  value       = google_pubsub_topic.domain_events.name
}

output "pubsub_scheduler_topic" {
  description = "Pub/Sub topic triggered by Cloud Scheduler"
  value       = google_pubsub_topic.scheduler_jobs.name
}

output "scheduled_worker_function" {
  description = "Cloud Functions Gen2 scheduled reminder & lifecycle worker name"
  value       = google_cloudfunctions2_function.scheduled_jobs_worker.name
}

output "domain_worker_function" {
  description = "Cloud Functions Gen2 domain event audit worker name"
  value       = google_cloudfunctions2_function.domain_event_worker.name
}

output "cloud_armor_load_balancer_ip" {
  description = "External Load Balancer IP when Cloud Armor is enabled"
  value       = var.enable_cloud_armor ? google_compute_global_address.lb_ip[0].address : null
}

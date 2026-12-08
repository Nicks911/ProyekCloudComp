resource "google_pubsub_topic" "domain_events" {
  name       = "${var.service_name}-domain-events"
  depends_on = [google_project_service.required]
}

resource "google_pubsub_topic" "scheduler_jobs" {
  name       = "${var.service_name}-scheduler-jobs"
  depends_on = [google_project_service.required]
}

resource "google_pubsub_topic" "dead_letter" {
  name       = "${var.service_name}-dlq"
  depends_on = [google_project_service.required]
}

resource "google_cloud_scheduler_job" "hourly_event_jobs" {
  name        = "${var.service_name}-hourly-reminders"
  description = "Triggers Cloud Functions via Pub/Sub to complete expired events and send 24h reminders"
  region      = var.region
  schedule    = var.scheduler_schedule
  time_zone   = var.scheduler_timezone
  depends_on  = [google_project_service.required]

  pubsub_target {
    topic_name = google_pubsub_topic.scheduler_jobs.id
    data = base64encode(jsonencode({
      job = "process_event_lifecycle_and_reminders"
    }))
    attributes = {
      source = "cloud-scheduler"
    }
  }
}

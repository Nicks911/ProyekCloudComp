resource "google_service_account" "cloud_run" {
  account_id   = "${var.service_name}-run"
  display_name = "CampusEvents Cloud Run Service Account"
  depends_on   = [google_project_service.required]
}

resource "google_service_account" "functions" {
  account_id   = "${var.service_name}-fn"
  display_name = "CampusEvents Cloud Functions Service Account"
  depends_on   = [google_project_service.required]
}

# Cloud Run, Cloud Functions, and Cloud Build IAM
locals {
  cloud_run_project_roles = toset([
    "roles/datastore.user",
    "roles/aiplatform.user",
    "roles/secretmanager.secretAccessor",
  ])
  functions_project_roles = toset([
    "roles/datastore.user",
    "roles/eventarc.eventReceiver",
    "roles/run.invoker",
    "roles/secretmanager.secretAccessor",
    "roles/serviceusage.serviceUsageConsumer",
  ])
  cloud_build_roles = toset([
    "roles/run.admin",
    "roles/cloudfunctions.developer",
    "roles/iam.serviceAccountUser",
    "roles/artifactregistry.writer",
  ])
}

resource "google_project_iam_member" "cloud_run_roles" {
  for_each = local.cloud_run_project_roles
  project  = var.project_id
  role     = each.value
  member   = "serviceAccount:${google_service_account.cloud_run.email}"
}

resource "google_project_iam_member" "functions_roles" {
  for_each = local.functions_project_roles
  project  = var.project_id
  role     = each.value
  member   = "serviceAccount:${google_service_account.functions.email}"
}

resource "google_project_iam_member" "cloud_build_roles" {
  for_each   = local.cloud_build_roles
  project    = var.project_id
  role       = each.value
  member     = "serviceAccount:${data.google_project.current.number}@cloudbuild.gserviceaccount.com"
  depends_on = [google_project_service.required]
}

resource "google_storage_bucket_iam_member" "cloud_run_posters_admin" {
  bucket = google_storage_bucket.posters.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.cloud_run.email}"
}

resource "google_pubsub_topic_iam_member" "cloud_run_domain_publisher" {
  topic  = google_pubsub_topic.domain_events.name
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:${google_service_account.cloud_run.email}"
}

resource "google_pubsub_topic_iam_member" "cloud_run_scheduler_publisher" {
  topic  = google_pubsub_topic.scheduler_jobs.name
  role   = "roles/pubsub.publisher"
  member = "serviceAccount:${google_service_account.cloud_run.email}"
}

# Required by Eventarc / Cloud Functions Gen2 Pub/Sub triggers
resource "google_project_iam_member" "pubsub_token_creator" {
  project    = var.project_id
  role       = "roles/iam.serviceAccountTokenCreator"
  member     = "serviceAccount:service-${data.google_project.current.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
  depends_on = [google_project_service.required]
}

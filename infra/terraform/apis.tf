locals {
  base_apis = [
    "run.googleapis.com",
    "cloudfunctions.googleapis.com",
    "cloudbuild.googleapis.com",
    "artifactregistry.googleapis.com",
    "firestore.googleapis.com",
    "secretmanager.googleapis.com",
    "storage.googleapis.com",
    "pubsub.googleapis.com",
    "cloudscheduler.googleapis.com",
    "aiplatform.googleapis.com",
    "eventarc.googleapis.com",
    "iam.googleapis.com",
  ]
  networking_apis = (var.enable_custom_vpc || var.enable_cloud_armor) ? ["compute.googleapis.com"] : []
  enabled_apis    = toset(concat(local.base_apis, local.networking_apis))
}

resource "google_project_service" "required" {
  for_each           = local.enabled_apis
  project            = var.project_id
  service            = each.value
  disable_on_destroy = false
}

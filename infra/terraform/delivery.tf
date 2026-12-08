locals {
  use_2nd_gen_repo = var.cloudbuild_repository != ""
  trigger_location = var.cloudbuild_trigger_location != "" ? var.cloudbuild_trigger_location : var.region
}

resource "google_cloudbuild_trigger" "github_delivery" {
  count       = var.enable_github_trigger ? 1 : 0
  name        = "${var.service_name}-github-deploy"
  description = "Build Docker image, push to Artifact Registry, and deploy to Cloud Run on push to main"
  location    = local.trigger_location
  filename    = "cloudbuild.yaml"
  depends_on  = [google_project_service.required]

  dynamic "repository_event_config" {
    for_each = local.use_2nd_gen_repo ? [1] : []
    content {
      repository = var.cloudbuild_repository
      push {
        branch = var.github_branch_regex
      }
    }
  }

  dynamic "github" {
    for_each = local.use_2nd_gen_repo ? [] : [1]
    content {
      owner = var.github_owner
      name  = var.github_repo
      push {
        branch = var.github_branch_regex
      }
    }
  }

  substitutions = {
    _REGION                = var.region
    _AR_REPOSITORY         = google_artifact_registry_repository.docker_repo.repository_id
    _CLOUD_RUN_SERVICE     = google_cloud_run_v2_service.app.name
    _POSTERS_BUCKET_SUFFIX = "${var.service_name}-posters"
    _PUBSUB_EVENTS         = google_pubsub_topic.domain_events.name
    _PUBSUB_SCHEDULER      = google_pubsub_topic.scheduler_jobs.name
    _VERTEX_LOCATION       = var.vertex_ai_location
    _VERTEX_MODEL          = var.vertex_ai_model
    _JWT_SECRET_NAME       = google_secret_manager_secret.jwt_secret.secret_id
    _RUN_SA_NAME           = google_service_account.cloud_run.account_id
    _FN_SA_NAME            = google_service_account.functions.account_id
  }
}

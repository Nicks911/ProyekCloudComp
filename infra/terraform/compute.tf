resource "google_cloud_run_v2_service" "app" {
  name     = var.service_name
  location = var.region
  ingress  = (var.enable_cloud_armor && var.restrict_cloud_run_ingress) ? "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER" : "INGRESS_TRAFFIC_ALL"

  depends_on = [
    google_project_service.required,
    google_firestore_database.default,
    google_secret_manager_secret_version.jwt_secret_initial,
    google_project_iam_member.cloud_run_roles,
  ]

  template {
    service_account = google_service_account.cloud_run.email

    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }

    dynamic "vpc_access" {
      for_each = var.enable_custom_vpc ? [1] : []
      content {
        network_interfaces {
          network    = google_compute_network.vpc[0].id
          subnetwork = google_compute_subnetwork.run_subnet[0].id
        }
        egress = "PRIVATE_RANGES_ONLY"
      }
    }

    containers {
      image = var.container_image

      ports {
        container_port = 8080
      }

      env {
        name  = "NODE_ENV"
        value = "production"
      }
      env {
        name  = "DATA_BACKEND"
        value = "firestore"
      }
      env {
        name  = "GOOGLE_CLOUD_PROJECT"
        value = var.project_id
      }
      env {
        name  = "GCS_BUCKET_NAME"
        value = google_storage_bucket.posters.name
      }
      env {
        name  = "GCS_PUBLIC_URL_MODE"
        value = "proxy"
      }
      env {
        name  = "PUBSUB_TOPIC_EVENTS"
        value = google_pubsub_topic.domain_events.name
      }
      env {
        name  = "PUBSUB_TOPIC_SCHEDULER"
        value = google_pubsub_topic.scheduler_jobs.name
      }
      env {
        name  = "VERTEX_AI_LOCATION"
        value = var.vertex_ai_location
      }
      env {
        name  = "VERTEX_AI_MODEL"
        value = var.vertex_ai_model
      }
      env {
        name  = "CLOUD_RUN_SECRETS_MOUNTED"
        value = "true"
      }
      env {
        name = "JWT_SECRET"
        value_source {
          secret_key_ref {
            secret  = google_secret_manager_secret.jwt_secret.secret_id
            version = "latest"
          }
        }
      }

      startup_probe {
        http_get {
          path = "/api/health"
        }
      }

      liveness_probe {
        http_get {
          path = "/api/health"
        }
      }
    }
  }

  lifecycle {
    # Cloud Build deploys new container revisions using Artifact Registry images
    ignore_changes = [
      template[0].containers[0].image,
      client,
      client_version,
    ]
  }
}

resource "google_cloud_run_v2_service_iam_member" "public_invoker" {
  count    = var.allow_unauthenticated ? 1 : 0
  project  = var.project_id
  location = google_cloud_run_v2_service.app.location
  name     = google_cloud_run_v2_service.app.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# Package Cloud Functions Gen2 source from functions/event-worker
data "archive_file" "event_worker_zip" {
  type        = "zip"
  source_dir  = "${path.module}/../../functions/event-worker"
  output_path = "${path.module}/.terraform-event-worker.zip"
  excludes    = ["node_modules", "test", ".git"]
}

resource "google_storage_bucket_object" "event_worker_archive" {
  name   = "event-worker-${data.archive_file.event_worker_zip.output_md5}.zip"
  bucket = google_storage_bucket.functions_source.name
  source = data.archive_file.event_worker_zip.output_path
}

resource "google_cloudfunctions2_function" "scheduled_jobs_worker" {
  name        = "${var.service_name}-scheduled-worker"
  location    = var.region
  description = "Processes hourly Cloud Scheduler Pub/Sub jobs (reminders & event completion)"

  depends_on = [
    google_project_service.required,
    google_firestore_database.default,
    google_project_iam_member.functions_roles,
    google_project_iam_member.pubsub_token_creator,
  ]

  build_config {
    runtime     = "nodejs22"
    entry_point = "processScheduledJobs"
    source {
      storage_source {
        bucket = google_storage_bucket.functions_source.name
        object = google_storage_bucket_object.event_worker_archive.name
      }
    }
  }

  service_config {
    max_instance_count    = 3
    available_memory      = "256M"
    timeout_seconds       = 120
    service_account_email = google_service_account.functions.email
    environment_variables = {
      GOOGLE_CLOUD_PROJECT  = var.project_id
      REMINDER_WINDOW_HOURS = "24"
    }
  }

  event_trigger {
    trigger_region        = var.region
    event_type            = "google.cloud.pubsub.topic.v1.messagePublished"
    pubsub_topic          = google_pubsub_topic.scheduler_jobs.id
    retry_policy          = "RETRY_POLICY_RETRY"
    service_account_email = google_service_account.functions.email
  }
}

resource "google_cloudfunctions2_function" "domain_event_worker" {
  name        = "${var.service_name}-domain-worker"
  location    = var.region
  description = "Consumes domain events published by Cloud Run to Pub/Sub and writes audit logs"

  depends_on = [
    google_project_service.required,
    google_firestore_database.default,
    google_project_iam_member.functions_roles,
    google_project_iam_member.pubsub_token_creator,
    google_cloudfunctions2_function.scheduled_jobs_worker,
  ]

  build_config {
    runtime     = "nodejs22"
    entry_point = "processDomainEvent"
    source {
      storage_source {
        bucket = google_storage_bucket.functions_source.name
        object = google_storage_bucket_object.event_worker_archive.name
      }
    }
  }

  service_config {
    max_instance_count    = 3
    available_memory      = "256M"
    timeout_seconds       = 60
    service_account_email = google_service_account.functions.email
    environment_variables = {
      GOOGLE_CLOUD_PROJECT = var.project_id
    }
  }

  event_trigger {
    trigger_region        = var.region
    event_type            = "google.cloud.pubsub.topic.v1.messagePublished"
    pubsub_topic          = google_pubsub_topic.domain_events.id
    retry_policy          = "RETRY_POLICY_RETRY"
    service_account_email = google_service_account.functions.email
  }
}

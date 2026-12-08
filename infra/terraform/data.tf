resource "google_firestore_database" "default" {
  project     = var.project_id
  name        = "(default)"
  location_id = var.firestore_location
  type        = "FIRESTORE_NATIVE"
  depends_on  = [google_project_service.required]
}

locals {
  firestore_indexes = {
    events_status_end = {
      collection = "events"
      fields = [
        { field_path = "status", order = "ASCENDING" },
        { field_path = "endDate", order = "ASCENDING" },
      ]
    }
    events_status_created = {
      collection = "events"
      fields = [
        { field_path = "status", order = "ASCENDING" },
        { field_path = "createdAt", order = "ASCENDING" },
      ]
    }
    events_organizer_start = {
      collection = "events"
      fields = [
        { field_path = "organizerId", order = "ASCENDING" },
        { field_path = "startDate", order = "ASCENDING" },
      ]
    }
    organizer_profiles_pending = {
      collection = "organizerProfiles"
      fields = [
        { field_path = "approvalStatus", order = "ASCENDING" },
        { field_path = "createdAt", order = "ASCENDING" },
      ]
    }
    registrations_student = {
      collection = "registrations"
      fields = [
        { field_path = "studentId", order = "ASCENDING" },
        { field_path = "registeredAt", order = "DESCENDING" },
      ]
    }
    registrations_event_active = {
      collection = "registrations"
      fields = [
        { field_path = "eventId", order = "ASCENDING" },
        { field_path = "registrationStatus", order = "ASCENDING" },
        { field_path = "registeredAt", order = "ASCENDING" },
      ]
    }
    notifications_user = {
      collection = "notifications"
      fields = [
        { field_path = "userId", order = "ASCENDING" },
        { field_path = "createdAt", order = "DESCENDING" },
      ]
    }
    attendances_event = {
      collection = "attendances"
      fields = [
        { field_path = "eventId", order = "ASCENDING" },
        { field_path = "checkedInAt", order = "ASCENDING" },
      ]
    }
    certificates_student = {
      collection = "certificates"
      fields = [
        { field_path = "studentId", order = "ASCENDING" },
        { field_path = "issuedAt", order = "DESCENDING" },
      ]
    }
    feedback_event = {
      collection = "feedback"
      fields = [
        { field_path = "eventId", order = "ASCENDING" },
        { field_path = "createdAt", order = "DESCENDING" },
      ]
    }
  }
}

resource "google_firestore_index" "composite" {
  for_each   = local.firestore_indexes
  project    = var.project_id
  database   = google_firestore_database.default.name
  collection = each.value.collection

  dynamic "fields" {
    for_each = each.value.fields
    content {
      field_path = fields.value.field_path
      order      = fields.value.order
    }
  }
}

# Secret Manager secrets
resource "google_secret_manager_secret" "jwt_secret" {
  secret_id  = "${var.service_name}-jwt-secret"
  depends_on = [google_project_service.required]

  replication {
    auto {}
  }
}

resource "random_password" "jwt_secret" {
  length  = 48
  special = false
}

resource "google_secret_manager_secret_version" "jwt_secret_initial" {
  secret      = google_secret_manager_secret.jwt_secret.id
  secret_data = random_password.jwt_secret.result

  lifecycle {
    ignore_changes = [secret_data]
  }
}

resource "google_secret_manager_secret" "stripe_secret_key" {
  secret_id  = "${var.service_name}-stripe-secret-key"
  depends_on = [google_project_service.required]

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "stripe_webhook_secret" {
  secret_id  = "${var.service_name}-stripe-webhook-secret"
  depends_on = [google_project_service.required]

  replication {
    auto {}
  }
}

resource "google_secret_manager_secret" "smtp_password" {
  secret_id  = "${var.service_name}-smtp-password"
  depends_on = [google_project_service.required]

  replication {
    auto {}
  }
}

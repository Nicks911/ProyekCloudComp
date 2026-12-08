variable "project_id" {
  description = "Google Cloud Project ID"
  type        = string
}

variable "region" {
  description = "Primary GCP region for Cloud Run, Artifact Registry, Cloud Functions, and Cloud Scheduler"
  type        = string
  default     = "asia-southeast2"
}

variable "firestore_location" {
  description = "Cloud Firestore database location ID"
  type        = string
  default     = "asia-southeast2"
}

variable "service_name" {
  description = "Base name for CampusEvents Cloud Run service and resources"
  type        = string
  default     = "campus-events"
}

variable "artifact_registry_repo" {
  description = "Artifact Registry Docker repository ID"
  type        = string
  default     = "campus-events"
}

variable "container_image" {
  description = "Initial container image for Cloud Run bootstrap (Cloud Build updates the deployed image on push)"
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}

variable "allow_unauthenticated" {
  description = "Allow public HTTPS invocation of the Cloud Run web application"
  type        = bool
  default     = true
}

variable "min_instances" {
  description = "Minimum Cloud Run instances"
  type        = number
  default     = 0
}

variable "max_instances" {
  description = "Maximum Cloud Run instances"
  type        = number
  default     = 5
}

variable "vertex_ai_location" {
  description = "Vertex AI endpoint location ('global' required for Gemini 4 Interactions API)"
  type        = string
  default     = "global"
}

variable "vertex_ai_model" {
  description = "Gemini model on Vertex AI used for event description generation"
  type        = string
  default     = "gemini-4-hydrogen"
}

variable "scheduler_schedule" {
  description = "Cron schedule for Cloud Scheduler event reminder & auto-completion job"
  type        = string
  default     = "0 * * * *"
}

variable "scheduler_timezone" {
  description = "Time zone for Cloud Scheduler"
  type        = string
  default     = "Asia/Jakarta"
}

variable "enable_custom_vpc" {
  description = "Provision an optional custom VPC, subnet with Private Google Access, and Cloud NAT for Cloud Run Direct VPC Egress"
  type        = bool
  default     = false
}

variable "enable_cloud_armor" {
  description = "Provision an optional Global External Application Load Balancer + Serverless NEG + Cloud Armor WAF policy"
  type        = bool
  default     = false
}

variable "restrict_cloud_run_ingress" {
  description = "When Cloud Armor Load Balancer is enabled, restrict direct *.run.app ingress to internal/load-balancer only"
  type        = bool
  default     = true
}

variable "domain_name" {
  description = "Optional custom domain for managed HTTPS SSL certificate on the Cloud Armor Load Balancer"
  type        = string
  default     = ""
}

variable "enable_github_trigger" {
  description = "Create a Cloud Build trigger connected to GitHub (requires GitHub App repo connection in Cloud Build)"
  type        = bool
  default     = false
}

variable "github_owner" {
  description = "GitHub repository owner/organization for Cloud Build trigger"
  type        = string
  default     = ""
}

variable "github_repo" {
  description = "GitHub repository name for Cloud Build trigger"
  type        = string
  default     = "ProyekCloudComp"
}

variable "github_branch_regex" {
  description = "Branch regex that triggers Cloud Build delivery"
  type        = string
  default     = "^main$"
}

variable "cloudbuild_repository" {
  description = "Optional Cloud Build 2nd-gen repository resource path (projects/.../locations/.../connections/.../repositories/...). Leave empty to use 1st-gen GitHub connection."
  type        = string
  default     = ""
}

variable "cloudbuild_trigger_location" {
  description = "Region/location for the Cloud Build trigger (defaults to var.region; set to 'global' if using a global 1st-gen GitHub connection)"
  type        = string
  default     = ""
}

variable "force_destroy_buckets" {
  description = "Allow Terraform to destroy non-empty GCS buckets (use false in production)"
  type        = bool
  default     = false
}

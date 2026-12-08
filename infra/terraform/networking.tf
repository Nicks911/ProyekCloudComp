# Optional Custom VPC + Direct VPC Egress + Cloud NAT
resource "google_compute_network" "vpc" {
  count                   = var.enable_custom_vpc ? 1 : 0
  name                    = "${var.service_name}-vpc"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.required]
}

resource "google_compute_subnetwork" "run_subnet" {
  count                    = var.enable_custom_vpc ? 1 : 0
  name                     = "${var.service_name}-run-subnet"
  ip_cidr_range            = "10.10.0.0/24"
  region                   = var.region
  network                  = google_compute_network.vpc[0].id
  private_ip_google_access = true
}

resource "google_compute_router" "nat_router" {
  count   = var.enable_custom_vpc ? 1 : 0
  name    = "${var.service_name}-router"
  region  = var.region
  network = google_compute_network.vpc[0].id
}

resource "google_compute_router_nat" "nat" {
  count                              = var.enable_custom_vpc ? 1 : 0
  name                               = "${var.service_name}-nat"
  router                             = google_compute_router.nat_router[0].name
  region                             = var.region
  nat_ip_allocate_option             = "AUTO_ONLY"
  source_subnetwork_ip_ranges_to_nat = "ALL_SUBNETWORKS_ALL_IP_RANGES"
}

# Optional Cloud Armor WAF + Global External Application Load Balancer -> Serverless NEG (Cloud Run)
resource "google_compute_security_policy" "cloud_armor" {
  count      = var.enable_cloud_armor ? 1 : 0
  name       = "${var.service_name}-armor-policy"
  depends_on = [google_project_service.required]

  rule {
    action   = "throttle"
    priority = 1000
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 120
        interval_sec = 60
      }
    }
    description = "Per-IP rate limiting across CampusEvents endpoints"
  }

  rule {
    action   = "deny(403)"
    priority = 1100
    match {
      expr {
        expression = "evaluatePreconfiguredWaf('sqli-v33-stable')"
      }
    }
    description = "Block SQL injection attempts"
  }

  rule {
    action   = "deny(403)"
    priority = 1200
    match {
      expr {
        expression = "evaluatePreconfiguredWaf('xss-v33-stable')"
      }
    }
    description = "Block cross-site scripting (XSS) attempts"
  }

  rule {
    action   = "allow"
    priority = 2147483647
    match {
      versioned_expr = "SRC_IPS_V1"
      config {
        src_ip_ranges = ["*"]
      }
    }
    description = "Default allow rule"
  }
}

resource "google_compute_region_network_endpoint_group" "serverless_neg" {
  count                 = var.enable_cloud_armor ? 1 : 0
  name                  = "${var.service_name}-neg"
  network_endpoint_type = "SERVERLESS"
  region                = var.region

  cloud_run {
    service = google_cloud_run_v2_service.app.name
  }
}

resource "google_compute_backend_service" "cloud_run_backend" {
  count                 = var.enable_cloud_armor ? 1 : 0
  name                  = "${var.service_name}-backend"
  protocol              = "HTTP"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  security_policy       = google_compute_security_policy.cloud_armor[0].id

  backend {
    group = google_compute_region_network_endpoint_group.serverless_neg[0].id
  }
}

resource "google_compute_url_map" "lb" {
  count           = var.enable_cloud_armor ? 1 : 0
  name            = "${var.service_name}-url-map"
  default_service = google_compute_backend_service.cloud_run_backend[0].id
}

resource "google_compute_global_address" "lb_ip" {
  count      = var.enable_cloud_armor ? 1 : 0
  name       = "${var.service_name}-lb-ip"
  depends_on = [google_project_service.required]
}

resource "google_compute_managed_ssl_certificate" "lb_cert" {
  count = (var.enable_cloud_armor && var.domain_name != "") ? 1 : 0
  name  = "${var.service_name}-ssl-cert"

  managed {
    domains = [var.domain_name]
  }
}

resource "google_compute_target_https_proxy" "https_proxy" {
  count            = (var.enable_cloud_armor && var.domain_name != "") ? 1 : 0
  name             = "${var.service_name}-https-proxy"
  url_map          = google_compute_url_map.lb[0].id
  ssl_certificates = [google_compute_managed_ssl_certificate.lb_cert[0].id]
}

resource "google_compute_global_forwarding_rule" "https_forwarding" {
  count                 = (var.enable_cloud_armor && var.domain_name != "") ? 1 : 0
  name                  = "${var.service_name}-https-rule"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb_ip[0].id
  port_range            = "443"
  target                = google_compute_target_https_proxy.https_proxy[0].id
}

# HTTP fallback proxy when Cloud Armor is enabled without a custom domain yet
resource "google_compute_target_http_proxy" "http_proxy" {
  count   = (var.enable_cloud_armor && var.domain_name == "") ? 1 : 0
  name    = "${var.service_name}-http-proxy"
  url_map = google_compute_url_map.lb[0].id
}

resource "google_compute_global_forwarding_rule" "http_forwarding" {
  count                 = (var.enable_cloud_armor && var.domain_name == "") ? 1 : 0
  name                  = "${var.service_name}-http-rule"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb_ip[0].id
  port_range            = "80"
  target                = google_compute_target_http_proxy.http_proxy[0].id
}

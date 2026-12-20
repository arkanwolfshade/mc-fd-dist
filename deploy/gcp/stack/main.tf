# The Google counterpart of deploy/aws/stack.yaml, for a trial that holds test data only
# (ADR 0037). Deploy applies it through Infrastructure Manager as im-stack before each release.
# It creates one free-tier server, kept by an auto-healing group that restarts it if it stops
# answering and holds on to its disk and address, on a network of its own, so the project's
# default network and its open SSH rule never apply to it.

terraform {
  required_version = "~> 1.5.0" # Infrastructure Manager's free tier runs 1.5.7 at most
  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.12"
    }
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
  zone    = var.zone
}

locals {
  name   = "mc-fd-dist"
  labels = { app = "mc-fd-dist" }
}

resource "google_compute_network" "trial" {
  name                    = local.name
  auto_create_subnetworks = false
}

resource "google_compute_subnetwork" "trial" {
  # checkov:skip=CKV_GCP_26: flow logs are charged, and the trial holds test data only.
  name                     = local.name
  network                  = google_compute_network.trial.id
  ip_cidr_range            = "10.10.0.0/24"
  private_ip_google_access = true
}

resource "google_compute_firewall" "web" {
  # checkov:skip=CKV_GCP_106: Let's Encrypt checks the site over HTTP, and Caddy redirects the rest to HTTPS.
  name          = "${local.name}-web"
  network       = google_compute_network.trial.id
  direction     = "INGRESS"
  source_ranges = ["0.0.0.0/0"]
  target_tags   = [local.name]
  allow {
    protocol = "tcp"
    ports    = ["80", "443"]
  }
  allow {
    protocol = "udp"
    ports    = ["443"]
  }
}

# SSH only from Google's Identity-Aware Proxy, never from the internet.
resource "google_compute_firewall" "iap_ssh" {
  name          = "${local.name}-iap-ssh"
  network       = google_compute_network.trial.id
  direction     = "INGRESS"
  source_ranges = ["35.235.240.0/20"]
  target_tags   = [local.name]
  allow {
    protocol = "tcp"
    ports    = ["22"]
  }
}

# A daily snapshot of the whole disk, at 04:00 Phoenix after the nightly backup and the update
# window, as Lightsail's was. They stay in the region and outlive the disk if it is deleted.
resource "google_compute_resource_policy" "snapshots" {
  name   = "${local.name}-daily"
  region = var.region
  snapshot_schedule_policy {
    schedule {
      daily_schedule {
        days_in_cycle = 1
        start_time    = "11:00" # UTC; Phoenix keeps UTC-7 all year
      }
    }
    retention_policy {
      max_retention_days    = 7
      on_source_disk_delete = "KEEP_AUTO_SNAPSHOTS"
    }
    snapshot_properties {
      labels            = local.labels
      storage_locations = [var.region]
    }
  }
}

# Google's health checks come from these two ranges. The group asks one question: does
# something answer on port 80? Caddy does whenever the server is up and configured, and a bad
# release does not change that, so a release can never make the group restart the server in a
# loop. App errors reach the maintainer through the uptime alert instead.
resource "google_compute_firewall" "health_check" {
  name          = "${local.name}-health-check"
  network       = google_compute_network.trial.id
  direction     = "INGRESS"
  source_ranges = ["130.211.0.0/22", "35.191.0.0/16"]
  target_tags   = [local.name]
  allow {
    protocol = "tcp"
    ports    = ["80"]
  }
}

# Five minutes of silence, because a nightly update restart takes the port away for about one.
# Google allows at most 10 failed checks in a row, so it is 10 checks, 30 seconds apart.
resource "google_compute_health_check" "server" {
  name                = "${local.name}-port-80"
  check_interval_sec  = 30
  timeout_sec         = 5
  healthy_threshold   = 2
  unhealthy_threshold = 10
  tcp_health_check {
    port = 80
  }
}

# A new template for each release, because a template can't change. The group takes it up the
# next time it makes a server, never by restarting the one that is running.
resource "google_compute_instance_template" "server" {
  # checkov:skip=CKV_GCP_40: a public address is how stations reach the site; SSH is closed to it.
  # checkov:skip=CKV_GCP_38: Google-managed disk encryption; a customer key adds a charge.
  name_prefix  = "${local.name}-"
  machine_type = "e2-micro" # the free tier's machine
  tags         = [local.name]
  labels       = local.labels

  disk {
    source_image      = "ubuntu-os-cloud/ubuntu-2404-lts-amd64"
    disk_size_gb      = 30 # the free tier's limit
    disk_type         = "pd-standard"
    boot              = true
    auto_delete       = true
    device_name       = "boot-disk" # the group's stateful policy names it
    resource_policies = [google_compute_resource_policy.snapshots.id]
  }

  network_interface {
    subnetwork = google_compute_subnetwork.trial.id
    access_config {} # the group turns this address into a reserved one that stays
  }

  service_account {
    email  = var.vm_service_account_email
    scopes = ["cloud-platform"]
  }

  shielded_instance_config {
    enable_secure_boot          = true
    enable_vtpm                 = true
    enable_integrity_monitoring = true
  }

  metadata = {
    enable-oslogin          = "TRUE"
    block-project-ssh-keys  = "TRUE"
    enable-guest-attributes = "TRUE" # publishes the host keys that Deploy trusts
    serial-port-enable      = "FALSE"
    startup-script          = templatefile("${path.module}/startup.sh.tftpl", { commit = var.setup_commit })
  }

  lifecycle {
    create_before_destroy = true
  }
}

# One server that Google restarts when it stops answering. The group names it
# mc-fd-dist-<four letters>, so nothing may depend on a fixed name. Its boot disk holds the
# database, the settings and Docker's volumes, so the group keeps the disk, and the reserved
# address, across a restart. Google advises against stateful boot disks, because
# a corrupt one can't be healed by a new server; the snapshots and backups cover that.
resource "google_compute_instance_group_manager" "server" {
  name               = local.name
  zone               = var.zone
  base_instance_name = local.name
  target_size        = 1

  version {
    instance_template = google_compute_instance_template.server.self_link_unique
  }

  auto_healing_policies {
    health_check      = google_compute_health_check.server.id
    initial_delay_sec = 3600 # the most Google allows: a new server waits for its .env to be filled in
  }

  stateful_disk {
    device_name = "boot-disk"
    delete_rule = "NEVER"
  }

  stateful_external_ip {
    interface_name = "nic0"
    delete_rule    = "ON_PERMANENT_INSTANCE_DELETION"
  }

  # Stateful groups can only replace a server by recreating it. This one never does so on its
  # own: a new template waits for the next time the group makes a server.
  update_policy {
    type                  = "OPPORTUNISTIC"
    minimal_action        = "REPLACE"
    replacement_method    = "RECREATE"
    max_surge_fixed       = 0
    max_unavailable_fixed = 1
  }
}

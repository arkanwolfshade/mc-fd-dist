# Alerts go to one email address, which is a secret in the deploy environment and never in the
# repository (it is public). Uptime checks are free up to a million runs a month, and alerts on
# uptime metrics are never charged. See ADR 0052.
resource "google_monitoring_notification_channel" "email" {
  display_name = "${local.name} alerts"
  type         = "email"
  labels       = { email_address = var.alert_email }
}

# Google's checkers ask the site's health route from several places, through Cloudflare and the
# tunnel to the app, so a break anywhere along the way shows up.
resource "google_monitoring_uptime_check_config" "site" {
  display_name = "${local.name} site"
  period       = "300s"
  timeout      = "10s"
  http_check {
    path         = "/api/health"
    port         = 443
    use_ssl      = true
    validate_ssl = true
  }
  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = var.site_host
    }
  }
  content_matchers {
    content = "\"status\":\"ok\""
    matcher = "CONTAINS_STRING"
  }
}

# Fires when the check fails from at least two places at once, so one flaky probe does not.
resource "google_monitoring_alert_policy" "site_down" {
  display_name          = "${local.name}: the site is not answering"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = "The health check fails from two or more places"
    condition_threshold {
      filter = join(" AND ", [
        "metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\"",
        "resource.type=\"uptime_url\"",
        "metric.labels.check_id=\"${google_monitoring_uptime_check_config.site.uptime_check_id}\"",
      ])
      duration        = "60s"
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      aggregations {
        alignment_period     = "1200s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.*"]
      }
    }
  }
  documentation {
    mime_type = "text/markdown"
    content   = "The site has not answered for a few minutes. The server's group restarts it after about five minutes of silence on port 80, but a break in the tunnel or the app is not cured that way. See docs/developer/operations.md."
  }
}

# Fires when no backup has reached the bucket for about a day. The nightly backup alone writes
# once a day, so the window is the longest Monitoring allows (25 hours, alignment plus duration).
# A bucket that reports nothing counts as a failure, not as silence.
resource "google_monitoring_alert_policy" "backups_stale" {
  display_name          = "${local.name}: no backup has been stored for a day"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = "No successful upload to the backup bucket in 25 hours"
    condition_threshold {
      filter = join(" AND ", [
        "metric.type=\"storage.googleapis.com/api/request_count\"",
        "resource.type=\"gcs_bucket\"",
        "resource.labels.bucket_name=\"${var.project_id}-backups\"",
        "metric.labels.method=\"WriteObject\"",
        "metric.labels.response_code=\"OK\"",
      ])
      duration                = "3600s"
      comparison              = "COMPARISON_LT"
      threshold_value         = 1
      evaluation_missing_data = "EVALUATION_MISSING_DATA_ACTIVE"
      aggregations {
        alignment_period     = "86400s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
      }
    }
  }
  documentation {
    mime_type = "text/markdown"
    content   = "No backup was stored in the bucket for a day. Check the server's backup timers and the last run (docs/developer/operations.md), then run backup.sh by hand."
  }
}

# The server writes a metric every hour while its automatic updates are working (patching.sh,
# ADR 0055). A day without one means they stopped, a restart did not happen or the check died.
# The query also fires when nothing was ever written, so a server that can't write is noticed.
resource "google_monitoring_alert_policy" "patching" {
  display_name          = "${local.name}: automatic updates are not working"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.id]
  conditions {
    display_name = "No report of working updates for a day"
    condition_prometheus_query_language {
      query                     = "absent_over_time(custom_googleapis_com:mc_fd_dist_patching_ok[23h])"
      duration                  = "3600s" # the first release writes its report within this
      evaluation_interval       = "600s"
      disable_metric_validation = true # the metric first exists when the server writes it
    }
  }
  documentation {
    mime_type = "text/markdown"
    content   = "The server has not reported working updates for a day. On the server, run `sudo /opt/mc-fd-dist/patching.sh check` to see why (docs/developer/operations.md)."
  }
}

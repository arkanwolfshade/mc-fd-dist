# 0055. Install all of Ubuntu's updates at night, and alert when that stops

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

The server installed Ubuntu's security updates every day and restarted at 03:30 when one needed it. A check on 2026-12-23 showed this working, and three gaps:

- Ordinary updates, such as a new kernel, waited for ever.
- Installs ran at about 6am, up to the start of a shift. An update to Docker restarts the app.
- Nothing would say if updates stopped.

A running server never repeats its first setup, so a change made only in `server-setup.sh` would not reach it.

## Decision

`deploy/patching.sh`, run by the first setup and by every release:

- **Ordinary updates install as well as security ones.** A restart, when one is needed, stays at 03:30.
- **Package lists are fetched at 02:15 and installed at 02:30,** after the 02:00 backup. A run missed while the server was off is not made up at boot.
- **The server reports that updates work.** Every hour it writes one metric to Cloud Monitoring if the lists were fetched and an install run ended well within 30 hours, and no restart is pending. An alert emails when a day passes with no report, so one alert covers updates that stopped, a restart that did not happen and a check that died.

## Alternatives considered

- **Security updates only,** as before. Fewer changes, but the server keeps listing updates it will never install.
- **Ubuntu Pro,** for fixes to packages outside Ubuntu's main set. Declined: it is tied to one person's account, and a rebuilt server or a handoff would need it again.
- **Google's VM Manager patch jobs.** A second agent and more setup for what Ubuntu already does.
- **A log line and a log-based metric,** which needs one more Terraform resource and a wider role than writing the metric directly.

## Consequences

- More changes reach the server with no one looking, new versions of Docker among them. A bad one can leave the site down until the outage alert arrives. The daily disk snapshot (ADR 0052) is the way back.
- Packages outside Ubuntu's main set get no extra security fixes, and the sign-in message goes on advertising them.
- The alert takes about a day or two to arrive after updates stop.
- The server's account gains `roles/monitoring.metricWriter`, so `deploy/gcp/prepare-project.sh` must run again before the first Deploy of this change. Without it the server cannot report, and the alert fires.
- Google's alerting charge for metric conditions (ADR 0052) applies to this alert too, from 2027-09-01 at the soonest.
- Neither the Terraform nor the alert has been tried against Google yet.

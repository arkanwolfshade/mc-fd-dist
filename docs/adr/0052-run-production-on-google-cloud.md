# 0052. Run production on Google Cloud, with backups, a shield and a way back

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

ADR 0037 put a trial server on Google Cloud for test data only, and ADR 0048 removed the AWS server, so the Google server is the only running copy. Before it holds a real shift it needs what ADR 0015 gave the AWS server and the trial never had:

- Its backups never leave it. `BACKUP_UPLOAD=off`, and the scripts only knew S3. Losing the disk loses everything.
- Ports 80 and 443 are open to the internet, with nothing in front to absorb a flood.
- Nothing restarts the server if it stops, and nothing tells anyone it has.

The cost target stays about where the trial is: roughly $4 a month, with a ceiling of about $10. The database is one SQLite file, which allows one writer, so a standby server is not available without a replication tool. ADR 0014 already makes paper the procedure for a long outage.

## Decision

**Where.** The existing project MC-FD-DIST on the maintainer's Google account, for now. The food bank is to own the project and its billing later, so that its data does not live in a volunteer's personal account; until then, every backup must restore into a different project.

**Backups.** Three layers:

- A nightly backup at 02:00, kept 365 days, as in ADR 0015.
- A backup every 15 minutes during a shift (the shifts in `tools/deploy-window.ts`, plus one as each ends), so a lost server costs at most 15 minutes of cards. They are deleted 2 days after upload, not 1, so one failed nightly backup does not leave a shift uncovered.
- A daily snapshot of the whole disk at 04:00 Phoenix, kept 7 days, in the same region, and kept after the disk is deleted.

The bucket is in the bootstrap, so taking the stack down never removes it. The server's own Google account may add and read backups but not replace or delete one, so a stolen server cannot rewrite the history (the property ADR 0015 gave the AWS key). Expiry is the bucket's own lifecycle rules, never the server. `BACKUP_BUCKET=gs://...` selects Cloud Storage in `backup.sh` and `restore.sh`; a bare name still means S3.

**Shield.** Cloudflare's free plan, on a subdomain of the maintainer's own domain until the handoff, reached through a Cloudflare Tunnel, so the server accepts no web traffic from the internet. The shield and the tunnel come in a later change.

**Way back.** One server in an auto-healing instance group, which restarts a server that stops answering on its port, plus an uptime alert and a backup-freshness alert to the maintainer, plus a script that rebuilds the server in another zone or project from the latest snapshot and backup, rehearsed every quarter. The target is back within about 45 minutes of the alert; the front desk uses paper meanwhile. The group is a single-server managed instance group. It restarts the server when nothing has answered on port 80 for five minutes, a check that a bad release cannot fail, so a release never sends it into a restart loop. It keeps the boot disk and the server's address across a restart, because the database, the settings and Docker's volumes live on that disk. The group names its server (`mc-fd-dist-` and four letters), so Deploy looks the name up, and the deploy account's sign-in right matches the prefix. The alerts and the rebuild script come in a later change.

**Releases.** The Google deploy waits for a window outside shift hours, as the AWS one did (ADR 0022). A later change adds it.

**Not done.** No scheduled start and stop: the server and its disk are in the free tier, and a stopped server's static address costs the same. No Google load balancer or Cloud Armor, which would cost several times today's bill. No continuous replication of the database.

## Alternatives considered

- **Google load balancer with Cloud Armor:** the Google-native shield. Not chosen: it multiplies the monthly bill for a food bank that reads a small wall display.
- **Cloudflare proxy with the ports left open:** simpler, but anyone who finds the address can bypass the shield.
- **Cloudflare with an allowlist of its address ranges:** closes the ports, but the list must be kept current in the stack. The Tunnel needs no list.
- **Litestream, streaming every write to Cloud Storage:** seconds of loss rather than 15 minutes. Not chosen: a second tool to keep running on a small server, for a gap that paper already covers.
- **The server deletes shift-time backups itself, once the shift closes:** exact timing, but it needs delete rights, which reverses the protection above.
- **A second server kept ready in another zone:** automatic failover for roughly doubled cost, and SQLite cannot be shared between two servers.

## Consequences

- Expected cost is about $4 to $4.20 a month: the static address (about $3.65, at Google's in-use rate), a few cents of storage and snapshots, and nothing for the server, the uptime check or Cloudflare. The database's size and the disk's used space were assumed, not measured; the first month's bill must be checked against these figures.
- Recovery depends on the maintainer being reachable during the roughly 35 shift hours a week. Nobody at the food bank can rebuild the server.
- The Tunnel makes the site depend on Cloudflare, with no direct address to fall back to. Cloudflare reads the traffic, including logins and intake initials.
- Moving off the maintainer's subdomain at the handoff changes the site's address, so every tablet must reinstall the app, with every offline queue empty at the switch.
- The bootstrap's account gains `roles/storage.admin` to create the bucket, so `deploy/gcp/prepare-project.sh` must run again before the stack applies.
- The shift-time backup schedule duplicates the shift times in `tools/deploy-window.ts`. A change to one must change the other.
- A server already running keeps its old timers, because the setup script runs only on a new server. Run it again, or rebuild the server, to get the 15-minute backups.
- The backup bucket keeps no access logs, which Checkov and Codacy both flag; each is suppressed in `deploy/gcp/bootstrap/main.tf` with its reason. Logging would need a second bucket that nobody reads. Revisit if the data ever stops being anonymous.
- Google advises against stateful boot disks, and warns that auto-healing cannot cure a corrupt one. Here the snapshots, the backups and the rebuild script cover that case. A separate data disk would let the group rebuild the rest from scratch, at the cost of moving Docker's data and the settings off the boot disk.
- Turning on the group replaced the running server, and with it its disk and its address, so the accounts had to be made again. That was done before any real data existed.
- A new server needs its first release within an hour, or the group restarts it, because nothing answers on port 80 until a release starts the app.
- The group has been applied. A forced recreate and a real repair after Docker was stopped kept the same instance, disk, address and data (2026-12-20). A repair from a destroyed instance was not tried.
- Free-tier limits and Cloudflare's free plan can change; neither was checked beyond the pricing pages named in the cost figures.
- Alerts go to one email address, held as the `ALERT_EMAIL` secret in the `gcp-trial` environment because the repository is public. The stack's account gains three narrow monitoring roles in the bootstrap, so `deploy/gcp/prepare-project.sh` must run again before the first Deploy that creates the alerts, or that Deploy fails with a permission error.
- Two alerts exist: the health route failing from two or more places, and no upload to the backup bucket for 25 hours. The backup alert counts successful uploads through Cloud Storage's own request metric, because the server sends no logs to Google. Monitoring allows a threshold window of 25 hours at most, so a backup run late by more than an hour on a quiet weekend would alert. Both alerts were created by the Deploy, and a test message through the channel reached the address without any verification click (2026-12-20). Whether the backup alert stays quiet on a normal night is not yet known.
- Google's alerting charge for metric conditions, $0.35 a month per metric reference plus a small per-point fee, starts no sooner than 2027-09-01. Alerts on uptime metrics are not charged.
- Behind the tunnel the app sees every request from Caddy, so the sign-in limit counted all users as one address. The setting `CLIENT_IP_HEADER=cf-connecting-ip` makes the app count by the address Cloudflare reports. It is trusted only because the tunnel is the one way in, which Cloudflare's guidance names as a safe setup; the setting must stay empty on any server open to the internet. Cloudflare's documentation does not say outright what it does with a header a client sends. On the live site on 2026-12-21 it refused all 11 such requests (403, error 1000) before they reached the app, and the eleventh plain attempt from one IPv4 address got 429. IPv6 addresses are counted by /64 network, because one connection usually holds a whole one and could otherwise change address to dodge the limit.
- Amends ADR 0037 (the server stops being a trial) and ADR 0015 (Cloud Storage replaces S3 on Google).

## Amendment, 2026-12-21

- The changes described above as coming later are in: the wait for a shift to end, the alerts and the rebuild script (`deploy/gcp/rebuild.sh`).
- The rebuild script does less than "Way back" says. It restores a backup file and has no step for a snapshot. It cannot rebuild in another zone by itself: its zone argument only finds the server, and the Deploy, the stack and the bootstrap all fix the zone to `us-west1-b`. Another zone needs a code change and a release; another project needs its own bootstrap and a copy of the backup. The operations runbook, section 9, has the details.
- The script has not been run against Google yet, so the 45-minute target is untested.

## Amendment, 2026-12-21: keeping bots out

The login page answered anyone, including AI crawlers. They added nothing to the bill, but a flood could slow the server during a shift. The shield now also refuses, at Cloudflare and at no cost:

- visitors outside the US;
- known bots, script tools and visitors that send no browser name;
- AI search, training and agent crawlers, through Cloudflare's own policies;
- an address that sends more than 300 requests in 10 seconds, for 10 seconds.

The first two rules leave out the health route, which Google checks from abroad, and any request with a `session` cookie. They answer 403, and the app drops a queued write on a 403, so a mistaken block must not reach a signed-in tablet. Anyone can send a made-up cookie to pass those two rules; it gains them only the login page that everyone saw before.

Not chosen:

- **A human check (challenge page):** it could strand a tablet or the unattended wall display.
- **Bot Fight Mode:** it allows no exceptions, so it could challenge the health checks.
- **A second sign-in through Cloudflare Access:** another login for volunteers to manage.

What remains: a disguised bot in the US that goes slowly still sees the login page, where the limit of 10 sign-in attempts a minute applies. A signed-out device abroad cannot sign in. The settings live only in Cloudflare; the operations runbook, section 9, lists them.

## Amendment, 2026-12-22: containers and the server's own access

- **Containers cannot reach Google's metadata address,** except for DNS. Anything that can reach it gets the server's access token, which reads and adds backups. A flaw in one container would otherwise be enough to read them all. Only the backup and restore scripts need the token, and they run outside the containers.
- **Every release puts the rule in place,** because a running server never repeats its first setup. A release stops, with the running version untouched, if it cannot.
- **Caddy runs with a read-only filesystem and one privilege,** listening on ports 80 and 443, like the other containers.

Not chosen: blocking the address completely, because Google answers DNS there and the tunnel needs DNS.

## Amendment, 2026-12-23: no Turnstile

Cloudflare Turnstile was considered for the sign-in page and not added. Sign-in is already limited to 10 attempts a minute per address, and Cloudflare refuses known bots and visitors from outside the US. Turnstile would need an exception in the app's content security policy, a secret on the server and a check with Cloudflare on every sign-in, and if that check failed nobody could sign in.

What is accepted: someone guessing slowly from many addresses in the US is not stopped. Passwords, above all the admin's, must be long and used nowhere else.

## Amendment, 2026-12-23: Google's security findings

Google's Security Command Center reported three findings. None showed a way into the server.

- **Public IP address (high): accepted and muted.** The server needs a route out for updates, containers and the tunnel, and removing the address without another route takes the site down. The firewall lets in only Google's health checks and SSH through Identity-Aware Proxy.
- **VPC flow logs off (low): accepted and muted.** They help trace an attack afterwards but stop nothing, and add logs to store.
- **OS Login off for the project (medium): fixed.** The server already had it on. It is now also on for the whole project, so a server made there by hand gets it too. This was set with `gcloud`, not Terraform, so another project needs it set again: `gcloud compute project-info add-metadata --project <id> --metadata enable-oslogin=TRUE`.

Not chosen: Cloud NAT in place of the public address. It is a paid service, and what it adds is protection against a firewall rule opened by mistake.

Unmute the public IP finding if the firewall is ever opened to the internet, because the reason for accepting it is then gone. A replaced server with a new name brings the finding back.

# Operations runbook
**Version 1.34.0** · mc-fd-dist · 2026-12-28 · For the maintainer and the staff owner

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the procedures and the facts they depend on.
Read `[NOTE]` only if the reasoning behind a procedure is needed.
`[?]` blocks describe parts that are not yet in place or not yet tested. Check them before relying on them.

---

## 1. Where things are

**[SPEC]**
Where each part of the system lives:

| Thing | Where |
|---|---|
| Code and issues | GitHub, `arkanwolfshade/mc-fd-dist` |
| Container image | `ghcr.io/arkanwolfshade/mc-fd-dist`, tagged with each commit and `latest`, built on Chainguard's node images (ADR 0027) |
| Google Cloud project | `mc-fd-dist`, on the maintainer's own Google account (ADR 0037) |
| Region | `us-west1`, zone `us-west1-b` |
| Infrastructure | Infrastructure Manager deployments `mc-fd-dist-bootstrap` and `mc-fd-dist-stack`, from `deploy/gcp/` |
| Site | `https://shifts.food-bank.example`, through a Cloudflare Tunnel (section 9). No inbound web port is open on the server. |
| Server | Compute Engine instance in the auto-healing group `mc-fd-dist`, Ubuntu 24.04, app files in `/opt/mc-fd-dist` |
| Backups | Cloud Storage bucket `mc-fd-dist-backups`, plus a daily disk snapshot (section 5) |
| Alerts | Email, from Cloud Monitoring (section 9) |

**[SPEC]**
Where settings and credentials live. None of them is in the repository.

| Setting | Where |
|---|---|
| The admin's Google sign-in | `gcloud auth login` on the admin's computer |
| What GitHub releases with | Variables `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT` of the GitHub `gcp-trial` environment. None is a secret. |
| The tunnel's token | `TUNNEL_TOKEN` in `/opt/mc-fd-dist/.env` on the server, and the Cloudflare dashboard. Nowhere else. |
| The key that signs backups | `BACKUP_SIGNING_KEY` in `/opt/mc-fd-dist/.env` on the server, and a copy in the maintainer's password manager. Nowhere else. |
| The site's hostname | The `SITE_HOST` variable of the GitHub `gcp-trial` environment. This guide writes it as `shifts.food-bank.example`, and its domain as `food-bank.example`. |
| The alert address | The `ALERT_EMAIL` secret of the GitHub `gcp-trial` environment (the repository is public, so it is not in a file) |
| The app's settings | `/opt/mc-fd-dist/.env` on the server, readable by root only |

**[SPEC]**
- On the server, sign in through Google's Identity-Aware Proxy. Its name is `mc-fd-dist-` and four letters, chosen by Google (section 9 shows how to find it): `gcloud compute ssh <name> --zone us-west1-b --tunnel-through-iap --project mc-fd-dist`.

**[NOTE]**
The app also has an AWS target (`deploy/aws/`, ADR 0037), with its own stacks, server and backup bucket. Its stacks, server and bucket were deleted on 2026-12-16 (ADR 0048), and the templates were kept. Sections 3 and 8, and the parts of sections 4, 5 and 6 marked AWS, describe that target for a rebuild.

---

## 2. Current status

**[?]**
- The AWS proof of concept was torn down on 2026-12-16 (ADR 0048). The server on Google Cloud (section 9) is the only one, and ADR 0052 made it the production server.
- It ran `v0.16.5` at `https://shifts.food-bank.example` on 2026-12-21. When real shifts start is the maintainer's call. Before that, wipe the test database and make real accounts with new passwords (section 9, creating the logins).
- Backups go to Cloud Storage nightly and every 15 minutes during shifts, and a disk snapshot is taken daily (section 5). On 2026-12-21 the 02:00 backup and all 29 shift-time backups from 07:00 to 14:00 ran with no failure logged, and the newest copies on the server passed SQLite's integrity check. The bucket's two-day deletion of shift-time backups has not come due yet, so it has not been seen. A restore from the bucket worked for both kinds during the rollout; it has not been repeated since.
- The auto-healing group restarted a server that stopped answering, with the same disk and address, on 2026-12-20. A repair of a truly destroyed instance, and `deploy/gcp/rebuild.sh`, have not been rehearsed against real Google (section 9).
- Two Google alerts exist, and a test message through the email channel arrived on 2026-12-20. Cloudflare's own alert for the tunnel is on too. Both sent a real alert, and its all-clear, for the server's restart on 2026-12-24 (section 9). Whether the backup alert stays quiet on a normal night and fires on a real gap is not yet known.
- A restore drill onto the same AWS server was done on 2026-11-09 (section 6), before the teardown.

---

## 3. First start on a new AWS server

**[?]**
This section describes the AWS server, which was torn down on 2026-12-16 (ADR 0048). It applies only to a rebuilt AWS server. For the Google Cloud server, see section 9.

**[SPEC]**
1. Point the site's DNS record at the stack's `StaticIpAddress` output.
2. Create an access key for the stack's backup user (`BackupWriterUserName` output) in the IAM console.
3. On the server, edit `/opt/mc-fd-dist/.env` from `.env.example`: `SITE_ADDRESS`, `ACME_EMAIL`, `BACKUP_BUCKET`, `AWS_REGION` and the key. Keep the file at `chmod 600`.
4. Start the app: `cd /opt/mc-fd-dist && docker compose up -d`.
5. Create the first admin: `docker compose exec app node dist/server/cli/account.js admin admin`. Sign in as that admin, open **Admin**, and add the station logins (`front_desk`, `distribution`) and the wall display (`display`) under **Accounts**. The command can make any of them too. The wall display has its own role and can read the queue and nothing else (ADR 0033).
6. Open the site, sign in, and check that it shows a padlock (HTTPS).
7. Run `./backup.sh` once and confirm the file appears in S3.

**[NOTE]**
The server's launch script already installed Docker, swap, automatic updates and the nightly backup timer (`deploy/server-setup.sh`).

---

## 4. Updating the app

**[SPEC]**
Each Sunday at noon, the **Weekly release** workflow releases `main` by itself if Dependabot wrote every commit since the last release; you then only approve its **Deploy**. With other work waiting, it opens the issue **Changes on main are waiting for a release** and publishes nothing (ADR 0056).

A release is cut, then deployed (ADRs 0022 and 0029):
1. In the Actions tab, run **Release** from `main` with the new version, for example `0.2.0`. Leave **Dry run** ticked the first time: it publishes nothing and shows the release notes. Run it again with **Dry run** unticked to publish. A published release and its version can never be changed or reused.
2. Publishing starts **Deploy** for that version, with **target** `gcp`: the Google Cloud server (section 9), which has been the default since 2026-11-30. An `aws` deploy needs a rebuilt AWS stack (ADR 0048) and fails at sign-in until there is one. Either way, its first job checks the release and that its image carries this repository's build attestation. Only then does the deploy wait for approval: open it in the Actions tab and choose **Review deployments**, then **Approve and deploy**.
3. A deploy does not run during shifts, on either target: Monday, Tuesday, Thursday and Friday 7am–2pm, and Wednesday 1pm–8pm, Phoenix time. If you approve during a shift, the job waits until the shift ends and then releases. A job can wait about 5 hours 40 minutes, so an approval before about 8:20am (Wednesday: 2:20pm) fails at once and says when to approve again. While a job waits, it holds the release slot: a newer commit's **Deploy** queues behind it, so the older commit goes out first and the newer one then needs its own approval. To deploy during a shift, run **Deploy** by hand from the Actions tab with the version, the **target** and **force** ticked.
4. AWS only: an `aws` deploy applies `deploy/aws/stack.yaml` to the stack, and stops if any resource would be replaced or removed.
5. On the server, `release.sh` backs the database up to the bucket (section 5) if the app is running, runs the release's image by its digest, and goes back to the previous image if the new one is not healthy. Once the new one is healthy, it deletes unused images built more than 30 days ago, so that they do not fill the disk.

**[SPEC]**
- To go back to an earlier version, run **Deploy** by hand with that release's version and **target** `gcp`. During a shift, tick **force** too, or it waits for the shift to end. An earlier version does not start on a database that a later release changed; see the bug below.
- **Deploy refuses a version before `v0.16.4` on `gcp`,** before anyone is asked to approve it. A deploy also applies that release's own Terraform, so an older one would remove what it does not know: the server group and its server (before `v0.16.0`), the tunnel, with the web ports opened to the internet (before `v0.16.2`), the alerts (before `v0.16.3`), or the setting that counts sign-in attempts per address (before `v0.16.4`). The oldest version allowed is `OLDEST_ON_GOOGLE` in `tools/release-version.ts`. Only the Deploy workflow checks it: `deploy/gcp/update-stack.sh` run by hand does not. Nothing on Google checks a newer release for a change that removes a resource.
- `/opt/mc-fd-dist/release-version` holds the version and image digest now running.

**[SPEC]**
After a release, check it on the live site outside shift hours (about 10 minutes). `/api/health` answers `{"status":"ok"}` with the release and commit it runs. That shows the app started and which one it is, not that it works. A browser keeps one login per site, so use three different browsers or devices for the front desk, distribution and wall display. Card numbers 901 to 903 stand out from real cards, and `ZZ` as the initials marks the test.
1. On the wall display's device, sign in as the display login (section 7). It says **Distribution queue**, today's date and **No shift is open today**, or **No families are waiting** if a shift is open.
2. On the front desk, sign in and choose **Open today's shift** if none is open. The wall says **No families are waiting** within a few seconds.
3. On the front desk, add card 901 (8 people, East, Senior Box, note `SMOKE TEST`), card 902 (2 people, Walk) and card 903 (4 people, Bus), each with initials `ZZ`. The wall still says nobody is waiting, because nobody has been called.
4. Press **Call back** on card 903, then 901, then 902. The wall's **Called back (3)** lists 903, 901, 902: the order called, not the order of the numbers. Card 901 shows `8 people · 2 carts`, **2 TEFAP bags**, a Senior Box badge and the note `SMOKE TEST`. `ZZ` appears nowhere on the wall.
5. On the distribution tablet, the queue lists the same order: 903, 901, 902.
6. On distribution, choose **Confirm** on card 903. The wall shows **Confirmed (1)** with 903, and **Called back (2)** with 901 and 902.
7. On the front desk, press **Undo call back** on card 901. It leaves the wall. Call it again, and it returns below 902.
8. On distribution, enter a weight for card 903 and choose **Mark distributed**. It leaves the wall.
9. In a new tab on the wall's device, open `/api/shifts?date=` followed by today's date as year-month-day. It answers `{"error":"Not allowed"}`, which shows the wall cannot read full cards.
10. Turn Wi-Fi off on the wall's device for about 40 seconds. It switches to a full-screen **Not connected** with the time it last updated, and shows no queue. Turn Wi-Fi on, and the queue returns within about 30 seconds.
11. A station that was signed in before the release is still signed in, without asking for a password.
12. Clean up: an admin deletes the test cards on the Admin screen, and the wall says **No families are waiting** again. A shift cannot be deleted, so close it from distribution's **Finish** panel if it was opened only for this test.

**[?]**
Steps 1 to 10 were written for v0.3.0 and have not been run yet. Record the date, the version and anything that failed here when they are. If a step fails, do not restore a backup before deciding with the developer: section 6 explains how, and a release's backup is the `nightly/` file that `release.sh` uploaded before the release (it is named in the Deploy job's log).

**[SPEC]**
To release by hand, for example when GitHub is down, sign in to the server (section 1), then:
```sh
cd /opt/mc-fd-dist
sudo ./release.sh <version> <image digest>   # for example v0.2.0 sha256:...
```

**[SPEC]**
The image digest is in the release's `image.txt`, on its page under Releases.

**[SPEC]**
AWS only: one-time set-up of release access, by an administrator with their own AWS sign-in:
1. Create the release access stack:
   ```sh
   aws cloudformation deploy --profile mc-fd-dist --stack-name mc-fd-dist-github-deploy \
     --template-file deploy/aws/github-deploy.yaml --capabilities CAPABILITY_NAMED_IAM
   ```
2. Copy its `DeployRoleArn` output into the `AWS_DEPLOY_ROLE_ARN` variable of the GitHub `aws` environment.
3. In that environment, require a reviewer, allow deployments from `main` only, and do not let administrators bypass the rules.

**[SPEC]**
AWS only: the security baseline (ADR 0036) is applied by an administrator with their own AWS sign-in, never by GitHub, so a release cannot switch it off. A merged change to `security-baseline.yaml` does nothing until someone applies it:
1. Apply it. It creates no IAM resources, so it needs no capabilities:
   ```sh
   aws cloudformation deploy --profile mc-fd-dist --region us-west-2 \
     --stack-name mc-fd-dist-security-baseline --template-file deploy/aws/security-baseline.yaml
   ```
2. Check the trail: `aws cloudtrail get-trail-status --name mc-fd-dist-trail --profile mc-fd-dist --region us-west-2` shows `IsLogging` as `true`. Log files appear in the stack's bucket (the `TrailBucketName` output) under `AWSLogs/` within about 15 minutes.
3. Check the analyzer: `aws accessanalyzer list-analyzers --profile mc-fd-dist --region us-west-2` lists `mc-fd-dist-external-access` as `ACTIVE`. Its findings are in the IAM console under Access Analyzer, and an empty list means nothing in `us-west-2` is shared outside the account.
4. The template cannot set one thing, so do it once in the S3 console, under Block Public Access settings for this account: turn on all four settings. New buckets already have them on by default, so this covers a bucket made some other way.

**[NOTE]**
The security baseline is a separate stack from `stack.yaml` on purpose. The role that releases use is narrow, so it cannot change the trail, its bucket or the analyzer. The trail records management events only, the first copy of which AWS says is free. Only the storage of its log files is charged.

**[?]**
- The baseline has not been applied yet. Record the date and anything that went wrong here when it is.
- The log files' size, and so their cost, has not been measured. Look at the S3 line of the next month's bill after applying it.
- Nothing alarms on the trail or the analyzer. Someone has to look at them.

**[BUG] AWS: a release stops at "Stack change refused"**
Symptom: The **Update the stack** step lists a resource that would be replaced or removed.
Cause: The change to `stack.yaml` cannot be made in place. Changing the server's launch script replaces the server, and the live database with it.
Fix: Back up the database, then make the change by hand. The stack's CloudFormation role cannot delete the server, so an administrator first widens it in `github-deploy.yaml`, applies the change, and narrows it again. To replace the server, also give the stack's `ServerName` parameter a new value, because CloudFormation cannot replace a resource that keeps its name. The static IP moves to the new server.

**[BUG] A release goes back because partner batches exist**
Symptom: A release that includes migration 6 (ADR 0023) goes back to the previous image. The **Release on the server** step ends with `dependency failed to start: container mc-fd-dist-app-1 is unhealthy`, followed by `Going back to` the previous image. The app's log says the database holds partner batches, which cannot become cards.
Cause: Migration 6 drops the old Door Dash and Helping Hands batches and refuses to run while any exist, because a batch has no card numbers or sizes.
Fix: Stop and decide with the developer before releasing again. The batches must be re-entered by hand as Door Dash or Helping Hands cards, then deleted. The database is not changed by the refused migration.

**[BUG] An earlier version does not start after a release changed the database**
Symptom: Going back to an earlier version does not become healthy. After an automatic return, `release.sh` ends with `The previous image is not healthy either`, and the site is down. The app's log says the database was made by a newer version of the app.
Cause: A release that adds a migration changes the database, and an earlier version refuses to start on a database it does not know, rather than write to it.
Fix: Restore the backup that `release.sh` took before the newer release (section 6), then deploy the earlier version again. Anything entered after that backup is lost, so if the newer release ran for a while, decide with the developer whether to fix it forward instead.

**[BUG] AWS: a release left SSH open**
Symptom: The server's networking tab shows port 22 open to an address other than the Lightsail browser client.
Cause: The release job was killed before it put the port rules back.
Fix: The next release puts them back. To fix it at once, delete the extra port 22 rule in the Lightsail console's networking tab.

---

## 5. Backups

**[SPEC]**
On the Google Cloud server (ADR 0052), `backup.sh` makes each backup with SQLite's backup method, integrity-checks it and uploads it to the `mc-fd-dist-backups` bucket:
- Nightly at 02:00 Phoenix time, into `nightly/`, deleted after 365 days.
- Every 15 minutes during shifts (Monday, Tuesday, Thursday, Friday 07:00 to 14:00, Wednesday 13:00 to 20:00 Phoenix time), into `intraday/`. The bucket deletes these after 2 days. The times repeat those in `tools/deploy-window.ts`, so a change to one must change the other.
- The bucket keeps versions, so a deleted backup stays as an archived copy: about 1 more day for `intraday/`, and 365 more for `nightly/`. To list those too, add `--all-versions` to the command below.
- A disk snapshot daily at 04:00 Phoenix time, kept 7 days. No steps for restoring from one have been written or tried.
- The server's account can add and read backups but not delete or overwrite them (ADR 0015). An add of an existing name fails with 412.
- Copies on the server are kept for about 7 days, and shift-time ones for about 2.
- To list backups: `gcloud storage ls gs://mc-fd-dist-backups/nightly/` (or `intraday/`), as an admin.
- Each uploaded backup has a signature beside it, `<file name>.sig`, made with the server's `BACKUP_SIGNING_KEY` (ADR 0054). A restore refuses a downloaded backup whose signature is missing or wrong. Without the key, backups are still uploaded, unsigned, and `sudo journalctl -u mc-fd-dist-backup.service` says so.
- Data at risk: at most the last 15 minutes of a shift, and a whole day outside shifts.

**[SPEC]**
Making the signing key, once, on the server:
1. Sign in (section 1) and add a key to `.env`. This keeps a key that is already there: `cd /opt/mc-fd-dist && sudo sh -c 'grep -q "^BACKUP_SIGNING_KEY=." .env || { sed -i -e "/^BACKUP_SIGNING_KEY=/d" -e "\$a\\" .env; echo "BACKUP_SIGNING_KEY=$(openssl rand -hex 32)" >> .env; }'`
2. Show it, and save it in the password manager: `sudo grep '^BACKUP_SIGNING_KEY=' .env`. Do not put it in a chat, an issue or a file in the repository. If the server and this copy are both lost, the signed backups can be restored only with `--unsigned`.
3. Run `sudo ./backup.sh`, and check that the newest file in `nightly/` has a `.sig` beside it.

**[?]**
The rest of this section is marked AWS: it describes the AWS server, which was torn down on 2026-12-16 (ADR 0048). It applies only to a rebuilt AWS server.

**[SPEC]**
- Nightly at 02:00 Phoenix time, a systemd timer runs `backup.sh`.
- Each backup is made with SQLite's backup method, integrity-checked, and uploaded to S3.
- S3 keeps backups for 365 days. After 30 days they move to Glacier Instant Retrieval, which still restores at once.
- Overwritten versions are kept as long as current ones, so a stolen backup key cannot quietly replace the history.
- Copies on the server are kept for 7 days.
- `BACKUP_UPLOAD=off` in `.env` keeps backups on the server only. It is for a server with test data alone, never this one: leave it unset or `on` (ADR 0037).
- Lightsail also takes a snapshot of the whole server at 04:00 Phoenix time.

**[NOTE]**
The backup key on the server can add and read backups, but not list or delete them. To see which backups exist, use the S3 console or an admin's own credentials.

---

## 6. Restoring

**[SPEC]**
On the Google Cloud server, run `cd /opt/mc-fd-dist && sudo ./restore.sh <file name>`. Section 5 shows how to list the file names; during or just after a shift, the newest is under `intraday/`. It uses a copy still on the server if there is one, and otherwise downloads the file from the bucket (`nightly/`, or `intraday/` for a file named `mc-fd-dist-intraday-...`). The app is stopped during the restore and the previous database is kept beside it. A restore of both kinds from the bucket, with no local copy, worked during the rollout. It pulls the AWS CLI image onto the server (about 150 MB) even though Google does not need it: a known leftover. To rebuild a lost server, use section 9.

**[BUG] A restore refuses the backup**
Symptom: `restore.sh` says the backup has no signature, does not match its signature, or can't be checked. The app was not stopped, and nothing was changed.
Cause: The backup was made before signing began, `BACKUP_SIGNING_KEY` in `.env` is missing or is not the key it was signed with, or someone other than the server put the file in the bucket or changed it.
Fix: Put the key from the password manager in `.env` and try again, or choose another backup. Only if the key is lost or the backup is older than signing, check when the file was uploaded: `gcloud storage objects describe gs://mc-fd-dist-backups/nightly/<file name> --format 'value(creation_time)'`. Google sets that time, so an uploader can't choose it. It should be within a minute or so of the time in the file's name (both are UTC). If it is not, do not restore the file: tell the developer. If it is, add `--unsigned` after the file name. The bucket does not record who uploaded a file.

**[SPEC]**
After any restore, on any server:
1. Sign every station device and the wall display in again. A restore ends all sessions, because the backup may hold some that were ended since.
2. If a password was changed after the backup was made, change it again on the Admin screen. The restore brought the old one back, so a leaked password works again until you do.
3. Turn off again any account that was turned off after the backup was made.

**[?]**
The steps below are marked AWS: they were written for the AWS server, which was torn down on 2026-12-16 (ADR 0048), and apply to a rebuilt AWS server. The drill below was run on it.

**[SPEC]**
1. Find the backup's file name in S3, under `nightly/`, for example `mc-fd-dist-2026-11-07T090000Z.db`.
2. On the server: `cd /opt/mc-fd-dist && ./restore.sh <file name>`.
3. The script stops the app, checks the backup, keeps the replaced database beside it, and restarts the app.
4. Sign in and compare the totals with what you expect.

**[SPEC]**
- To rebuild a lost server: create the stack again, or a new server from a Lightsail snapshot, then follow section 3 and restore the latest backup.

**[SPEC]**
Restore drill, 2026-11-09, on the running server:
1. A backup was taken, then an account (`drill-test`) was added after it.
2. The server's own copy of the backup was deleted, so the restore had to download it from S3 with the server's backup key.
3. `./restore.sh` restored it. The script reported schema version 5 with no shifts or cards, and the app became healthy.
4. The `front-desk` account signed in, and `drill-test` could not, which shows the database was replaced.

**[?]**
- The drill restored onto the same server. A full drill on a new server has not been done yet: set a server up as in section 3, then restore the latest backup from S3. A new server setting itself up has been seen working (it was replaced on 2026-11-08), and so has a restore from S3, but not both together. Do it before the app goes live, and then regularly.

---

## 7. During a shift

**[BUG] The site is down during a shift**
Symptom: Stations show **Connection lost** for more than a few minutes, and the site does not load from another device.
Cause: The server, the app, Caddy, the Cloudflare Tunnel, DNS, the network at the food bank, or the cloud provider.
Fix: Switch the shift to the paper sheets. Then sign in to the server (section 1) and run `cd /opt/mc-fd-dist`, `sudo docker compose ps` and `sudo docker compose logs --tail=100`. On Google, `app`, `caddy` and `cloudflared` should all be running. If nothing answers on port 80 for five minutes, Google restarts the server by itself. If the server or its disk is gone, rebuild it (section 9). A **Deploy** during a shift waits for the shift to end unless **force** is ticked. After the shift, enter the paper records in the app and close the shift.

**[SPEC]**
Reading the log of an earlier shift. The app, Caddy and the tunnel write to the server's journal, which keeps their lines when a release replaces the containers:
- On the server, with the shift's own date and hours: `sudo journalctl CONTAINER_NAME=mc-fd-dist-app-1 --since "2027-01-04 07:00" --until "2027-01-04 14:00" -o cat`. The others are `mc-fd-dist-caddy-1` and `mc-fd-dist-cloudflared-1`. `sudo docker compose logs` shows only the containers running now.
- The journal takes at most a tenth of the disk (2.8 GB on this server) and then drops its oldest lines.
- The lines hold sign-in names and the network addresses of devices, so never paste them into an issue or another public page.

**[?]**
How many shifts fit has been estimated, not measured: about two months, at least 40 shifts, where the last ten are wanted. After a few shifts, run `sudo journalctl --disk-usage`, and look at the oldest line with `sudo journalctl CONTAINER_NAME=mc-fd-dist-app-1 -o short-iso | head -1`.

**[BUG] The nightly backup failed**
Symptom: No new file for the previous night in the app's `/data/backups` folder, or under `nightly/` in the backup bucket (section 5).
Cause: Usually a missing or wrong value in `.env`, or the app was not running.
Fix: On the server, run `sudo systemctl status mc-fd-dist-backup.service` and `sudo journalctl -u mc-fd-dist-backup.service`, correct the cause, then run `cd /opt/mc-fd-dist && sudo ./backup.sh`. For shift-time backups, the service is `mc-fd-dist-backup-intraday.service`.

**[BUG] A station password has leaked**
Symptom: Someone outside the food bank knows a station password.
Cause: The password was written down or passed on.
Fix: An admin changes it on the Admin screen. That ends the station's sessions everywhere. Sign the station devices in again. If you later restore a backup made before the change, change the password again (section 6).

**[SPEC]**
Try the app on the real devices before the first shift, and again when the devices change. The browser tests emulate a Chromebook and a phone (ADR 0031), but they cannot show these. Do each on a front desk's Chromebook, on Distribution's Windows laptop in Edge, and on an Android phone if one is the backup, signed in as that station:
1. Install the app, open it from its icon, and sign in.
2. Enter a card. On a phone, check that the on-screen keyboard does not hide the field being typed in or the Save card button. On a Chromebook, scroll with the touchpad while the pointer is over **# in Family**, and check that the number does not change.
3. On a phone, turn it sideways in the middle of a card, then back. Check that nothing typed is lost.
4. Close the lid, or lock the screen, for a minute, then open it. Check that the station says it is connected again and shows a card entered meanwhile on another device.
5. Turn Wi-Fi off (on a phone, turn on airplane mode), enter a card, then turn it back on. Check that the card is sent once, and none is lost or doubled.
6. Turn Wi-Fi off again, close the app, and open it again. Check that it opens with its fonts and the saved shift. Then open Help and check that each missing picture shows its description.
7. Zoom the page to 200%, or on a phone set the largest text size. Check that every button can still be reached and pressed.
8. Tap each round **?** button. Check that its card opens, that **Close** closes it, that tapping outside it closes it, and that nothing typed is lost.

**[?]**
This checklist has not been run yet. Record the date, the devices and anything that failed here when it is.

**[SPEC]**
Setting up the wall display in the distribution room (ADR 0033 and 0034):
1. Create its login: as an admin, open **Admin**, and under **Accounts** add `wall` with the role **Wall display**. Or, on the server, run `cd /opt/mc-fd-dist && sudo docker compose exec app node dist/server/cli/account.js wall display` and type a password.
2. On the television's computer or stick, open the app's address in a browser, sign in as `wall`, and make the page full screen. The screen needs no mouse or keyboard after that.
3. Turn off the screen saver and sleep on that device, so that it stays on during a shift.
4. Its session lasts 90 days. Put a reminder in the staff runbook for about every three months, and see the next block for what it looks like when it ends.
5. To sign it out, for example before the device is used for something else, choose the small **Sign out** in the bottom left corner, then **Yes, sign out**. Signing in again needs a keyboard and the password.

**[?]**
The wall display has been tried only in an emulated browser. On the real television, check once that: the numbers can be read from the far side of the room; the queue follows the tablets within a second or two; it shows **Not connected** when the Wi-Fi is switched off for half a minute and recovers when it is switched on; and it is still on, and still signed in, after an idle night. Check also that a card's note can be read from where the carts are loaded, and that the screen can't be seen from where Families wait, because the note is free text (ADR 0033). Record the date, the television and anything that failed here.

**[BUG] The wall display falls behind the devices**
Symptom: A card confirmed at Distribution takes a while to move on the wall.
Cause: Its live connection dropped, the browser slowed or stopped drawing a window that is minimized or covered, or the casting to the television lags.
Fix: First compare the television with the wall page on the device that casts it. If the page is right and the television is late, the casting is the cause. If the page is late too, see whether its connection dropped: on the server, run `cd /opt/mc-fd-dist && sudo docker compose logs --since 6h app | grep "live connection closed"`. Each line gives the login, whether it was a wall, the close code and how many seconds it was open. Code 1001 is a page closed or reloaded, 1005 usually someone signing out, 1006 a connection lost without a goodbye, and 4401 a session that ended. A device that loses its Wi-Fi may show there long after it dropped.

**[BUG] The wall display shows the sign-in form**
Symptom: The screen in the distribution room asks for a username and password.
Cause: Its session ended. Sessions last 90 days (ADR 0033), or the display's password was changed, or someone chose **Sign out** on it.
Fix: Plug in a keyboard and sign in as the display account. If nobody has the password, an admin sets a new one on the Admin screen, and then the screen is signed in with that.

---

## 8. Handing an AWS account to the food bank

**[?]**
The AWS proof of concept was torn down on 2026-12-16 (ADR 0048), but its account still exists. These steps apply if the food bank takes it over for a rebuilt server.

**[SPEC]**
1. Change the root user's email to a mailbox the food bank controls.
2. Register the food bank's MFA device on the root user, then remove the developer's.
3. Add the food bank's payment method and remove the developer's.
4. Create IAM users for the staff owner, and for the developer if they still maintain the app.
5. Update the budget warning's email address.
6. Record where the account details are kept, in the staff runbook.

**[NOTE]**
ADR 0015 explains why one account serves as both prototype and production.

---

## 9. The Google Cloud server

**[NOTE]**
The production server, on Google Cloud in the MC-FD-DIST project on the maintainer's own Google account, until it moves to a food-bank-owned project (ADR 0052, which amends ADR 0037). It costs about $4 a month, mostly for its static address; the first bill is the check on that figure. The GitHub environment is still named `gcp-trial`, because renaming it changes the deploy's approval gate; the name is historical.

**[SPEC]**
Before the first run (once):
1. Install the gcloud CLI and sign in with your Google account, which must be an owner of the project: `gcloud auth login`.
2. Find the project's ID. It is lowercase and may differ from the display name: `gcloud projects list`.
3. Look at what the project already holds, so nothing here collides with it: `gcloud services list --enabled --project <id>`, `gcloud compute instances list --project <id>` and `gcloud compute firewall-rules list --project <id>`.
4. In the Billing console, under **Budgets & alerts**, create a $5 monthly budget for the project with email alerts at 50%, 90% and 100%. An alert warns; it does not stop spending.
5. From the repository's root: `deploy/gcp/prepare-project.sh <id>`. It enables the APIs, creates `im-bootstrap` and applies `deploy/gcp/bootstrap`, then prints three values.
6. In GitHub, create the `gcp-trial` environment with yourself as a required reviewer, and add the three values as its variables: `GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT`. Add the hostname stations use as its variable `SITE_HOST`, and the address for alerts as its secret `ALERT_EMAIL`; a deploy fails without either.

**[SPEC]**
Making the first server:
1. Choose the release to run: the newest, or the last one that worked, but not one before `v0.16.4`, whose files lack the tunnel, the alerts or the sign-in limit's setting. Get its commit: `git fetch --tags`, then `git rev-list -n 1 v0.16.5`.
2. `SITE_HOST=<hostname> ALERT_EMAIL=<address> deploy/gcp/update-stack.sh <id> <commit> v0.16.5`, with the same tag as in step 1. Infrastructure Manager fetches the stack from GitHub at that tag. The server sets itself up from that commit in about five minutes.
3. Its name: `gcloud compute instance-groups managed list-instances mc-fd-dist --zone us-west1-b --project <id> --format 'value(instance.basename())'`.
4. Its address, if you need it: `gcloud compute instances describe <name> --zone us-west1-b --project <id> --format 'value(networkInterfaces[0].accessConfigs[0].natIP)'`. Nothing answers on it: the site is reached only through the tunnel.
5. Sign in through Google's proxy: `gcloud compute ssh <name> --zone us-west1-b --tunnel-through-iap --project <id>`. When `/opt/mc-fd-dist/setup-commit` exists, setup has finished.
6. Write the settings: `TUNNEL_TOKEN=<token> ACME_EMAIL=<address> BACKUP_SIGNING_KEY=<key> deploy/gcp/rebuild.sh <id> us-west1-b prepare`. It sets `SITE_ADDRESS=:80`, `COMPOSE_PROFILES=tunnel`, `CLIENT_IP_HEADER=cf-connecting-ip`, the token, `ACME_EMAIL`, `BACKUP_UPLOAD=on`, `BACKUP_BUCKET` and the key. The token comes from the tunnel's page in the Cloudflare dashboard. The key comes from the password manager; for a first server, make one with `openssl rand -hex 32` and save it there. Leave the AWS settings empty.
7. Run **Deploy** (below) with the same version within an hour of step 2. During a shift, tick **force**. Until a release starts the app, nothing answers on port 80, and the group restarts a server that stays silent for an hour after it was made.

**[NOTE]**
Google's auto-healing group keeps the one server. If the server stops answering on port 80 for five minutes, the group restarts it, with the same disk and the same address, so the database and the settings survive. The group names the server (`mc-fd-dist-` and four letters), so look the name up as in step 3 rather than keeping it. A restart does not help when the disk itself is damaged: rebuild the server and restore a backup (below). Google advises against stateful boot disks for that reason.

**[SPEC]**
Deploying: run **Deploy** from the Actions tab with the version and **target** `gcp`, then approve it in the `gcp-trial` environment. If a shift is running, it waits for the shift to end (or fails at once if that is more than about 5.5 hours off; the `force` input skips the wait). It applies `deploy/gcp/stack`, then releases through the proxy with a key made for that run. Check the site afterwards at `https://shifts.food-bank.example/api/health` and the post-release check in section 4, using test cards only.

**[SPEC]**
Creating the logins, once, after the first deploy. A new database starts empty and the app has no default logins, so nobody can sign in until the first admin exists:
1. Sign in through Google's proxy, as in step 5 of "Making the first server", and `cd /opt/mc-fd-dist`.
2. Run the account command and type a password when it asks. Use `sudo`, because your sign-in is not in the server's `docker` group: `sudo docker compose exec app node dist/server/cli/account.js admin admin`
3. Sign in to the app as that admin and add the rest under **Admin**, **Accounts**: `front-desk` (Front desk), `distribution` (Distribution) and `wall` (Wall display). The same command makes any of them on the server, with the role `front_desk`, `distribution` or `display`.
4. This is the production server. Never use a password from testing for real shifts, so that a leak from a test does not open it.

**[NOTE]**
- The command takes a username and a role, then asks for the password. Never add the password to the command: the shell saves commands in its history (`~/.bash_history`). If one gets there, run `history -c && history -w`, and choose a different password.
- Run these in a terminal window of your own. A command typed in Claude Code with `!` has no keyboard attached, so an SSH session there cannot take input.

**[SPEC]**
The Cloudflare Tunnel, made once by hand in the Cloudflare dashboard (ADR 0052):
1. Create a tunnel named `mc-fd-dist` and a public hostname `shifts.food-bank.example` that points to `http://caddy:80`. Cloudflare creates the DNS record.
2. Put the tunnel's token in `/opt/mc-fd-dist/.env` as `TUNNEL_TOKEN`, with `COMPOSE_PROFILES=tunnel`, `SITE_ADDRESS=:80` and `CLIENT_IP_HEADER=cf-connecting-ip`. `rebuild.sh ... prepare` does this. The `cloudflared` container then runs beside Caddy, with a read-only filesystem and no extra privileges.
3. The stack's firewall rules open no web port: only Google's health checks (port 80) and IAP SSH remain.

**[SPEC]**
Containers cannot reach `169.254.169.254`, the address that gives out the server's own Google access, except for DNS (port 53). `deploy/block-metadata.sh` adds the rule and a service, `mc-fd-dist-block-metadata`, that puts it back whenever Docker starts. Each release runs it again. Backups and restores ask from the server itself, so they still work.
- To check it: `sudo iptables -S DOCKER-USER` lists one rule with that address, and `sudo docker compose exec app node -e 'fetch("http://169.254.169.254/").catch((e) => console.log(e.cause.code))'` prints `ECONNREFUSED`.
- For a moment while Docker starts, a container may run before the rule is back.

**[BUG] A release stops at `block-metadata.sh`**
Symptom: The Deploy fails before the backup, and the site stays on the version it had.
Cause: Docker's `DOCKER-USER` firewall chain is missing, for example because Docker was set to use nftables.
Fix: Run `sudo systemctl status mc-fd-dist-block-metadata.service` on the server and correct the cause. Do not remove the step to get past it: tell the developer.

**[SPEC]**
The server updates itself (ADR 0055). `deploy/patching.sh` sets this up, and each release runs it again. It fetches package lists at 02:15, installs all of Ubuntu's updates at 02:30, and restarts at 03:30 if an update needs it. The containers are not part of this: they change only with a release.
- Every hour it reports to Cloud Monitoring that this works. To see why it does not: `sudo /opt/mc-fd-dist/patching.sh check` prints the reason, and `/var/log/unattended-upgrades/unattended-upgrades.log` records each run.
- To see when the next run is due: `systemctl list-timers 'apt-*' mc-fd-dist-patching.timer`.
- The sign-in message may still offer updates through Ubuntu Pro (ESM). The server does not use it, by choice.
- Ubuntu rolls some updates out in stages, so a few can wait for some days.

**[NOTE]**
- The token must never reach the repository, a chat or a command line. If it leaks, roll it in the Cloudflare dashboard and write the new one to `.env`.
- Cloudflare's documentation says its DDoS rulesets are always on for every plan and cannot be turned off. On 2026-12-21 the zone `food-bank.example` was on the Free plan and active, the record for `shifts.food-bank.example` was proxied, and live responses came from Cloudflare. No attack has been staged, so a real mitigation has not been seen.
- The sign-in limit (10 a minute) counts attempts per address, or per /64 network for IPv6. Behind the tunnel every request reaches the app from Caddy, so `.env` sets `CLIENT_IP_HEADER=cf-connecting-ip` and the app counts by the address Cloudflare reports. Set it only behind the tunnel, where nothing else can reach the app: on a server open to the internet a client could write that header and dodge the limit. Without it, ten wrong passwords a minute from anyone would lock everyone out. The grouping of IPv6 addresses is covered by unit tests but has not been confirmed on the live site.
- Cloudflare's own tunnel health alert was set up on 2026-12-20 in the Cloudflare dashboard. It emails when the `mc-fd-dist` tunnel is down, degraded or healthy again.

**[BUG] Every station says "Connection lost" for a moment, about every two minutes**
Symptom: While a shift is quiet, the banner shows for two or three seconds and goes away, again and again.
Cause: Cloudflare closes a live connection that carries no data. On 2026-12-23 it cut a silent one after 125 seconds, twice in a row, while one that sent a few bytes every 20 seconds stayed open.
Fix: The server pings every live connection every 30 seconds (`KEEP_ALIVE_INTERVAL_MS` in `server/app.ts`). If it comes back, check that the site runs a release with the ping, then measure how long a quiet connection lasts.

**[SPEC]**
Protection against bots, set by hand in the Cloudflare dashboard on 2026-12-21 (ADR 0052). It exists only there, so a new domain needs it added again.
1. **Security > Security rules > Custom rules**, two rules with the action **Block** (403):
   - `Outside the US`: `(http.host eq "shifts.food-bank.example" and ip.src.country ne "US" and http.request.uri.path ne "/api/health" and http.request.uri.path ne "/.well-known/security.txt" and not http.cookie contains "session=")`
   - `Bots and script tools`: the same host, health, `security.txt` and cookie conditions, and any of: `cf.client.bot`, an empty browser name, or a browser name containing `bot`, `crawler`, `spider`, `curl/`, `wget/`, `python`, `scrapy`, `go-http-client` or `headlesschrome`.
2. **Security > Security rules > Rate limiting rules**, one rule (the Free plan allows one), `Request limit`: more than 300 requests in 10 seconds from one address blocks it for 10 seconds (429). The number allows for 15 devices behind one address reloading at once.
3. **Security > Settings > AI Crawler and Agent access policies**: Search, Training and Agents set to **Block**.
4. **Bot fight mode** stays off. It allows no exceptions, so it could challenge Google's health checks.

**[NOTE]**
- Keep all three exceptions. Without the `/api/health` one, Google's checks from Belgium, Brazil and Singapore are refused and a false outage alert goes out. Without the `session=` one, a mistaken block answers a signed-in tablet with 403, and the app drops the card it was sending. Without the `security.txt` one, a security researcher abroad or using a script tool cannot read how to report a problem.
- If a new device is refused at the login page, look in **Security > Analytics** for the rule that did it, and switch that rule off from the three dots beside it. A signed-out device outside the US is refused on purpose.
- Checked on the live site on 2026-12-21: requests posing as AI crawlers and script tools got 403; browser names, a request with a `session` cookie and Google's checks from abroad got 200. A fast burst from one address got 429 after about 340 requests, on every address including `/api/health`, and normal service about 10 seconds later. A visitor from outside the US has not been tried.
- To check the site from a script, use `/api/health`. Every other address except `/.well-known/security.txt` refuses `curl` with 403.

**[SPEC]**
Other settings for `food-bank.example`, set by hand in the Cloudflare dashboard on 2026-12-22. They exist only there too.
1. **Security > Settings > Security.txt** publishes `https://shifts.food-bank.example/.well-known/security.txt`, which tells security researchers how to report a problem. **Renew it before 2027-12-01**: it expires then, so set a new Expires date.
   - Contact: `https://github.com/arkanwolfshade/mc-fd-dist/security/advisories/new`
   - Policy: `https://github.com/arkanwolfshade/mc-fd-dist/blob/main/SECURITY.md`
   - Preferred languages: `en`. No email address, because the file is public.
2. **DNS > Records**, the TXT record `_dmarc`: `v=DMARC1; p=quarantine; pct=100; rua=mailto:<Cloudflare's report address>`. It asks mail providers to put mail that falsely claims to come from `food-bank.example` into spam. **Email > DMARC Management** added the report address and shows who sends mail as the domain.
   - Proton is the only service allowed to send mail as the domain. Before adding another, set up its SPF and DKIM records, or its mail goes to spam.
   - If real mail goes to spam, set `p=none` again while you look for the cause.
   - About 2027-01-19, if the reports show no real sender but Proton, change `p=quarantine` to `p=reject`, so that false mail is refused.
3. `food-bank.example` itself has no address record on purpose: the app is at `shifts.food-bank.example`. The finding about it in **Security insights** is archived.
4. **SSL/TLS > Edge Certificates**: **Always Use HTTPS** is on, so `http://` addresses redirect to `https://`, and **Minimum TLS Version** is 1.2, so only very old devices are refused.

**[SPEC]**
Alerts, made by the Deploy from `deploy/gcp/stack/monitoring.tf`, to the address in the `ALERT_EMAIL` secret:
- The health route, `https://shifts.food-bank.example/api/health`, failing from two or more places for a short while (the check runs every 5 minutes).
- No successful upload to the backup bucket for 25 hours. A backup that runs more than an hour late on a quiet weekend would alert.
- No report of working updates from the server for a day: updates stopped, a restart did not happen, or the server cannot report.
If the Deploy fails with a permission error on these, run `deploy/gcp/prepare-project.sh <id>` again: it grants the monitoring roles. Alerting charges for the backup and update conditions start no sooner than 2027-09-01 (ADR 0052).

**[SPEC]**
Muting the outage alerts while the site is meant to be down (ADR 0057). The **Mute alerts** workflow mutes Google's health alert and Cloudflare's tunnel alert from 3:25am to 3:45am each night, and for 15 minutes when a deploy starts. The other alerts always sound. Before other planned work, run it by hand from the Actions tab: it mutes them for the next 15 minutes.

Setting it up, once:
1. From the repository's root: `deploy/gcp/prepare-project.sh <id>`. It makes the sign-in and prints the values for step 2.
2. In GitHub, create the environment `alert-mute`, with no reviewer and only the branch `main` allowed. Add the variables `GCP_PROJECT_ID`, `GCP_MUTE_IDENTITY_PROVIDER` and `GCP_MUTE_SERVICE_ACCOUNT` from step 1, and `CLOUDFLARE_ACCOUNT_ID` from the address bar of the Cloudflare dashboard.
3. In the Cloudflare dashboard, open **Manage account > Settings > Access management > Account API tokens** and select **Create token**. Start from scratch, with the scope **Entire Account** and one permission: **Notifications**, at the level that can write (**Edit** or **Write**).
4. Save the token straight into GitHub, as the secret `CLOUDFLARE_NOTIFICATIONS_TOKEN` of `alert-mute`. It must never reach the repository, a chat or a command line.
5. Run **Mute alerts** from the Actions tab. When it passes, look for the mute in Google's **Monitoring > Alerting > Snoozes** and in Cloudflare's **Alerts > Silences**.

**[NOTE]**
- GitHub starts scheduled jobs hours late, so the nightly mute is booked almost a day ahead. If a night was not muted, compare the job's start time with 3:25am.
- If the workflow fails, its log names the service and the reason. Nothing else breaks: the alerts sound as usual.
- If the site is still down when a mute ends, Google's alert is sent then. Cloudflare's may not be.
- If the Cloudflare token leaks, delete it in the dashboard. It can change and delete the account's alerts, but it cannot reach the site or its data.

**[SPEC]**
Rebuilding after the server or its disk is lost:
1. If the group still exists, it should make a new instance by itself, but that has not been tried with a lost disk. If the whole stack is gone, follow steps 1 and 2 of "Making the first server".
2. `TUNNEL_TOKEN=<token> ACME_EMAIL=<address> BACKUP_SIGNING_KEY=<key> deploy/gcp/rebuild.sh <id> us-west1-b prepare`. It waits for the one server and its setup, and writes the settings. The key comes from the password manager. If it is lost, make a new one with `openssl rand -hex 32`; the older backups then need `--unsigned` in step 4.
3. Run **Deploy** within an hour, and approve it. During a shift, tick **force**, or it waits for the shift to end.
4. `deploy/gcp/rebuild.sh <id> us-west1-b restore <file name>`, with the newest name from `gcloud storage ls gs://<id>-backups/intraday/` or `gcloud storage ls gs://<id>-backups/nightly/`. The time in the name is UTC, 7 hours ahead of Phoenix. It restores that backup and checks that the app answers. If it refuses the backup, see section 6 before adding `--unsigned` after the file name. Then follow "After any restore" in section 6.
5. Paper (ADR 0014) covers the gap. Make the logins again if the restore predates them.

**[SPEC]**
Limits of the rebuild:
- **It works only in zone `us-west1-b`.** `rebuild.sh` uses its zone argument only to find the server, and does not create one there. The zone is fixed in `GCP_ZONE` in `.github/workflows/deploy.yml` and in the `zone` defaults of `deploy/gcp/stack/variables.tf` and `deploy/gcp/bootstrap/variables.tf`. If the zone is down, stay on paper until it returns. Moving to another zone means changing all three, merging, cutting a release and running `deploy/gcp/prepare-project.sh` again. Another region also means changing `region` in the stack and in `update-stack.sh`. None of this has been tried.
- **In another project**, do "Before the first run" there first, and copy the backup file into the new project's `<id>-backups` bucket, because `rebuild.sh` points the server at that bucket only.
- **It restores a backup file, never a disk snapshot.**

**[NOTE]**
- `rebuild.sh` has been tested only against a stand-in `gcloud`. Rehearse it once against Google, and then every quarter: time it, and record the date and the result here.
- The group restarted the same instance after a stop, with the same disk and address. A repair from a destroyed instance, and a rebuild in another zone or project, have not been tried.

**[SPEC]**
Taking the server down: `gcloud infra-manager deployments delete projects/<id>/locations/us-west1/deployments/mc-fd-dist-stack --project <id>`, then the same for `mc-fd-dist-bootstrap`. The first removes the server, its address and network, and the alerts. The second removes the deploy accounts, but the backup bucket is in it too, and Terraform refuses to delete a bucket that holds files, so expect that step to fail while there are backups. Do not empty the bucket to get past it unless the backups are safe elsewhere. The server's disk (its delete rule is `NEVER`) and its snapshots may be left behind, and a disk costs money: check for them. None of this has been tried. The project, its enabled APIs and `im-bootstrap` stay; delete them by hand if you no longer want them. Remove the `gcp-trial` environment in GitHub too.

**[BUG] A Google deploy fails at "Release on the server" with "has not published its host keys yet"**
Symptom: The deploy stops before connecting.
Cause: The server was just created and has not finished starting, so its host keys are not yet in its guest attributes.
Fix: Wait a few minutes and run **Deploy** again.

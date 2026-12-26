# 0057. Mute the outage alerts while the site is meant to be down

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

The server restarts at 3:30am in Phoenix when an update needs it (ADR 0055), and each deploy restarts the app. On 2026-12-24 the restart took about two minutes, and both Google and Cloudflare emailed an outage alert. Alerts that are usually false teach people to ignore them.

Google and Cloudflare can each mute an alert for one stretch of time. Neither was found to offer a mute that repeats.

## Decision

A workflow, **Mute alerts**, books a mute with both services. It covers only the two outage alerts. The backup and update alerts always sound.

- **Each day** at 3:50am in Phoenix it books the next night, 3:25am to 3:45am. That is almost a day ahead, because GitHub starts schedules late: the seven weekly CodeQL runs up to 2026-12-21 began 9.5 to 21 hours after their time. The first version ran four hours ahead, and missed its first night.
- **Deploy** starts it once any running shift has ended. That mutes the next 15 minutes; a deploy takes about three.
- **If it fails,** the deploy goes on. The failed run shows in GitHub, and an alert may come as before.

It runs in its own GitHub environment, `alert-mute`, which only `main` can use and which has no reviewer. It signs in to Google through a pool of its own, as an account that can only find alerts and mute them. The Cloudflare key is a secret of that environment.

## Alternatives considered

- **Mute from the server.** It knows when it restarts, but it would hold a Cloudflare key, and a stolen server could silence its own alarm.
- **Mute inside the deploy job.** The deploy account would need more rights, the Cloudflare key would sit beside the packages that job installs, and an old release would not have the script.
- **Share the deploy's Google pool.** `github-deploy` trusts every token that pool lets in, so a job with no reviewer could deploy.
- **Make the alerts slower.** This hides short planned outages, and delays every real one.

## Consequences

- A real outage that starts during a mute is reported late. Google raises its alert after the mute if the site is still down. Cloudflare probably does not, because it reports changes; this has not been tested.
- Every night has 20 minutes without outage alerts, even when no restart is due.
- The updates at 2:30am can restart the app too. That time is not muted, because a failed update is worth hearing about.
- Cloudflare's narrowest permission for this, Notifications Write, can also change and delete alerts. Whoever has the key could silence them.
- Anyone who can run workflows on `main` can mute the outage alerts for 15 minutes.
- If GitHub starts the job more than about 23 hours late, or skips it, that night is not muted.
- GitHub pauses a schedule after 60 days without activity in the repository. The restart alerts would then come back.

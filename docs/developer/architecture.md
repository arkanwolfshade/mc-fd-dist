# Architecture
**Version 1.22.0** · mc-fd-dist · 2026-12-30 · For developers

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for authoritative facts about how the system is built.
Read `[NOTE]` only if the reasoning behind a design is needed; the ADRs in `docs/adr/` hold the full reasoning.
`[?]` blocks are unverified or untested. Check them before relying on them.

---

## 1. Overview

**[SPEC]**
- One server, one SQLite database, and an installable web app used by every station.
- Stations write over HTTP and listen for changes on one WebSocket per station. The server gives each new card its number, one above the highest in the shift, inside the insert (ADR 0049). A station types a number only while it is offline.
- No personal data about Families is stored. A card number is an anonymous same-day ticket (ADR 0002). The only personal data is the intake volunteer's initials on walk-in cards (ADR 0024).

| Part | Technology | Where |
|---|---|---|
| Server | Node.js 26, TypeScript 7, Fastify 5 | `server/` |
| Database | SQLite through better-sqlite3, WAL mode | `server/db.ts` |
| Client | Preact, built with Vite | `client/` |
| Offline support | Service worker and a write queue in `localStorage` | `client/public/sw.js`, `client/src/outbox.ts` |
| Container image | Chainguard's node images, pinned by digest (ADR 0027) | `Dockerfile` |
| Hosting | Docker Compose behind Caddy, on a Google Compute Engine server behind a Cloudflare Tunnel (ADRs 0037 and 0052); the AWS Lightsail target is torn down and its templates kept (ADR 0048) | `deploy/`, `deploy/aws/`, `deploy/gcp/` |

**[NOTE]**
The app replaces two paper sheets, MC-FD and MC-Dist. The design favors one small server that a single maintainer can understand completely over anything distributed. See ADRs 0004 to 0006.

---

## 2. Server modules

**[SPEC]**
Each server module and what it is responsible for:

| Module | Responsibility |
|---|---|
| `main.ts`, `config.ts` | Start the server. `config.ts` reads the settings from environment variables, which the README lists |
| `app.ts` | Builds the Fastify app: security headers, the live socket, the health check (which also names the release and commit, ADR 0029), serving the built client, route registration |
| `accounts.ts`, `sessions.ts` | Accounts with Argon2 password hashes; session tokens stored as hashes |
| `auth-routes.ts` | Signing in and out, and who is signed in |
| `cards.ts`, `card-routes.ts` | Cards, their status path, revisions and live broadcasts |
| `batches.ts`, `batch-routes.ts` | Returned items. Door Dash and Helping Hands Families are cards (ADR 0023) |
| `admin-routes.ts` | Shift reports, CSV exports, accounts, activity log |
| `display.ts` | The wall display's read-only role (ADR 0033): its trimmed copy of the queue, the routes it may use, and the trimmed messages on the live socket |
| `rules.ts` | TEFAP bags, cart count, which sizes get extras, intake initials pattern, arrival and partner methods, which station entered a partner card (ADR 0060), allowed status changes by role |
| `summary.ts` | `shiftSummary`, the one calculation of shift totals (ADR 0012) |
| `shift-closing.ts` | Closing shifts by hand and automatically overnight (ADR 0013) |
| `audit.ts`, `csv.ts`, `recap.ts` | Activity log, spreadsheet-safe CSV, and the Daily Numbers Recap export |
| `backup.ts`, `cli/` | Verified backup and restore, and account creation |
| `db.ts` | Opens the database and applies migrations in order |

---

## 3. Client, tools and tests

**[SPEC]**
Decision logic lives in plain `.ts` files with unit tests, and the `.tsx` screens are covered only by the browser tests in `e2e/`. A station's hooks (`use*.ts`) are unit-tested in a simulated DOM: their test files start with `// @vitest-environment happy-dom` and run them through `renderHook` in `test-support.ts` (ADR 0051). The client files and what each is responsible for:

| File in `client/src/` | Responsibility |
|---|---|
| `main.tsx`, `Station.tsx` | Start the app. `main.tsx` also sets two rules for every screen: scrolling does not change a number, and a double click on a button counts once. A station sets up its outbox, live connection and timers once per sign-in |
| `useShiftState.ts` | The shift as a station knows it, every change made or heard, and putting those changes back on top of a reload's answer |
| `useOutbox.ts` | A station's outbox: built once per sign-in, the writes waiting and refused, and the cards made on this device |
| `useShiftSync.ts` | Keeping the shift up to date: loading it, catching up on a timer and when the connection returns, the live connection, the copy kept on the device, and moving to the next day |
| `useNewVersion.ts` | Loading the server's version of the app once nobody is using the screen (ADR 0061) |
| `StationChrome.tsx` | The bar across the top of a station, and its connection, waiting, refusal and out-of-date notices |
| `api.ts` | HTTP calls, and what to tell a volunteer about a failure |
| `state.ts`, `pending.ts` | The shift as a station sees it: merging cards by revision, and the server's state plus writes still waiting to send |
| `outbox.ts` | The write queue that survives dropouts (section 6) |
| `forms.ts`, `types.ts` | Card entry rules and shared types |
| `Display.tsx`, `display-state.ts` | The wall display's screen (ADR 0034) and its logic: merging live messages, the two groups, how many rows fit, when the queue can no longer be trusted, and which screen to show |
| `FrontDesk.tsx`, `NewCard.tsx`, `FrontDeskCards.tsx` | The front desk's screen: the New card form beside the list of cards |
| `useCardForm.ts` | What the New card form does: what is typed, saving it, and bringing the details back if a save fails |
| `Distribution.tsx`, `Batches.tsx`, `CardActions.tsx` | Distribution's screen, partner Families and returned items, and the parts and buttons the stations share |
| `Summary.tsx`, `Admin.tsx`, `Login.tsx`, `Help.tsx`, `HelpPopout.tsx` | Shift totals, the admin screen, sign-in, the guides in the Help tab, and the help popouts |
| `Controls.tsx`, `scheme.ts`, `help-topics.ts` | Shared accessible controls, the light or dark and color-blind friendly choices, and the list of help popouts |
| `About.tsx`, `version.ts` | About at the foot of Help: the release and build, when a screen is older than the server, and the links. The wall display shows the same version in a corner |

**[SPEC]**
The tools in `tools/` run in CI, in the Deploy workflow or at build time:

| File | Responsibility |
|---|---|
| `deploy-checks.ts`, `deploy-window.ts` | The Deploy workflow's wait for a window outside shift hours (ADR 0022), and the shift times it uses |
| `release-checks.ts`, `release-version.ts` | The Release and Deploy workflows' checks of a version and an image's name (ADR 0029) |
| `check-change-set.ts` | AWS only: refuses a release whose stack change replaces or removes a resource |
| `check-docs.ts`, `hads.ts`, `links.ts` | `npm run docs:check`: HADS format, links and pictures |
| `guides.ts`, `vite-guides.ts`, `guides-pdf.ts` | Turn the volunteer guides into the Help tab's HTML, the help popouts and the printable PDFs |
| `check-licenses.ts`, `licenses.ts`, `vite-notices.ts` | The license allowlist and `third-party-notices.txt` (ADR 0026) |

---

## 4. Data model

**[SPEC]**
The tables and what each holds:

| Table | Holds |
|---|---|
| `account` | Username, Argon2 hash, role (`front_desk`, `distribution`, `admin`, `display`), whether it is turned off |
| `session` | Hash of the session token, account, expiry |
| `shift` | Date (unique), status (`open`, `closed`; at most one open, and closed only with no card waiting, ADR 0040), whether it was reopened |
| `card` | Shift, number (unique per shift), family size, arrival method (including `DD` and `HH` for partner Families, and `Other`, described in other, ADR 0046), senior box, cheese, other, TEFAP bags and override, status, up to three cart weights (`load_1` to `load_3`, one per cart the Family's size gives, ADR 0045), extras added and note (unused since extras stopped being recorded, ADR 0023), intake initials, call order (`called_order`, ADR 0032), revision, client ID. `entered_by` is the account that saved the card, shown in its color at the front desk (ADR 0062) |
| `returned_batch` | Shift, weight, client ID |
| `audit_log` | Time, actor (station or admin username), action, detail |

**[SPEC]**
- Migrations live in `MIGRATIONS` in `server/db.ts`. Each entry's position is its schema version, stored in `user_version`.
- Never edit or reorder a released migration. Add a new one.
- SQLite cannot change a CHECK constraint, so changing one means rebuilding the table, as migrations 5, 6, 9 and 11 do for `card`.
- Migration 6 drops `partner_batch`, and refuses to run while it holds any rows (ADR 0023).

---

## 5. How a change moves between stations

**[SPEC]**
1. A station sends a write over HTTP, for example `PATCH /api/cards/:id` with the card's current `revision`.
2. The server checks the role and the status path, applies the change, increments the revision and records it in the activity log.
3. The server broadcasts the new card to every open socket whose session is still valid.
4. Each station merges the card, keeping the higher revision.

**[SPEC]**
- A write with an old revision gets `409` and the current card. The station shows it and asks the volunteer to review.
- A change to a card can carry a `writeId`. If it was the last change made to that card, repeating it returns the card and changes nothing, so a change sent again after a lost reply is not refused as old. The server keeps these IDs in memory only (ADR 0014).
- Records are created with a client-generated `clientId`. Repeating a create returns the existing record, so retries never duplicate.
- Status moves one step at a time: entered, called, confirmed, distributed (ADR 0010).
- Off that path, distribution or an admin can record "left", left without food, on any card not yet distributed. Admins can delete a card while its shift is open (ADR 0019).
- A deleted card is kept with the status `deleted`, and the delete route answers with that card, which is broadcast as an ordinary card message. It is final: every change is refused with `409` and the card, and `canChangeStatus` allows no move to or from it. Its number is never given again. The totals leave it out and count it as `families.deleted` (ADR 0050).
- The wall display is sent a deleted card as gone, like any card that leaves the queue.

---

## 6. Offline behavior

**[SPEC]**
- The service worker keeps the app's own files for offline use, and stores a new page only after its files. It never handles `/api`.
- Writes go through the outbox (`client/src/outbox.ts`). It sends in order and keeps writes in `localStorage` per login while the connection is down.
- A button pressed again before the answer saves once. The outbox gives the same change the same answer, and the returned weight and partner Family forms, which keep what was typed until the answer, ignore the second press.
- A write is stored before it is first sent, so a reload before the answer does not lose it. A request with no answer in 10 seconds counts as a network error.
- Later queued changes to a card are rebased on the revision returned by the earlier one.
- Two windows of one login share the stored queue. Each save replaces only that window's own writes, and a window removes a finished write that the other put back (`dropFinished`, run on the browser's `storage` event).
- Network errors, 5xx, 408 and 429 retry later. 401 keeps the queue and signs out. Other 4xx drop the write and report it on screen.
- Loading the shift follows the same rule: a failure the outbox would retry, including an error page that is not JSON, puts the station in offline mode with the shift saved on the device.
- A station shows that it is offline, and asks for typed card numbers, only when the loss has lasted five seconds (`client/src/useShiftSync.ts`). Its return shows at once. A dropped socket reconnects at once if it had been working, and otherwise every two seconds.
- Stations resync when the socket opens, when the browser comes back online, and every 30 seconds.
- When the socket opens, a screen also asks for the server's build. An older screen reloads itself once nobody has used it for a minute and nothing is typed in it (`client/src/useNewVersion.ts`).
- An answer for a day that has already ended is discarded, so a late resync near midnight cannot bring back yesterday's shift.

**[NOTE]**
ADR 0014 records the reasoning and the trade-offs, including what is lost if a device is wiped during an outage.

---

## 7. Security

**[SPEC]**
- Passwords: Argon2. Session tokens are stored only as hashes.
- Cookies: `HttpOnly`, `SameSite=Strict`, `Secure` in production.
- Sessions: shared role logins, including the wall display's, last 90 days; named admin logins last 12 hours (ADR 0007).
- The wall display may use only the routes in `DISPLAY_ROUTES` (`server/display.ts`); every other `/api` route answers it 403 before it runs, including routes added later. It is sent the queue with each front desk note, and without initials or weights (ADR 0033). An admin can open the same screen at `/?view=wall`, and it is sent the same trimmed queue and live messages.
- Sign-in is rate-limited to 10 attempts a minute per address (per /64 network for IPv6). Behind the Cloudflare Tunnel the address comes from the header named by `CLIENT_IP_HEADER` (ADR 0052).
- Changing a password ends that account's sessions and closes its sockets with code 4401.
- Every response carries a content security policy, `nosniff`, `no-referrer`, frame denial, a permissions policy and cross-origin isolation. HSTS is added when running behind HTTPS.
- API responses are `Cache-Control: no-store`.
- CSV exports escape values that a spreadsheet would treat as formulas.

**[NOTE]**
`SECURITY.md` explains how to report a vulnerability. ADR 0016 lists the scans CI runs on every change.

---

## 8. Known limits

**[?]**
- Chromebook and phone layouts, tap-target and text sizes, and offline reloads are checked in emulated profiles (ADR 0031). Between phone and laptop width, only the layout is checked. Nothing is tested on Safari, so iPhones and iPads are unchecked.
- Guide pictures are saved on a device only once seen. Offline before that, a station shows each picture's description instead.
- Memory use has been measured only in CI, not on the Google server (an e2-micro): the app used about 45 MB and Caddy about 11 MB. Docker and Ubuntu were not measured, and nothing has been load-tested.
- If a window is closed while its entries wait, a second window of the same login does not show or send them. They stay on the device until a window of that login is opened or reloaded.

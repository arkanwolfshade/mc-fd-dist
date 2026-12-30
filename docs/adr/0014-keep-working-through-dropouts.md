# 0014. Queue writes on the device during connection dropouts

- **Status:** Accepted
- **Date:** 2026-11-06

## Context

Both stations are expected to have solid Wi-Fi, but brief dropouts will happen during a shift. Families are still waiting at that moment, so a station cannot stop and wait for the connection. Entries must not be lost or duplicated, and a volunteer must be able to tell what has not reached the server yet.

The app must also be installable on Windows, macOS, iOS and Android (ADR 0004), and a device might be reloaded or restarted during an outage.

## Decision

**Install.** The client ships a web app manifest and a service worker. The service worker keeps only the app's own files available offline. It never handles `/api`, so data is never served from a stale cache.

**Queue.** Card entries, card changes, returned items and partner batches go through an outbox on the device (`client/src/outbox.ts`):

- A write is sent immediately if nothing is waiting. Otherwise it joins the queue, so that writes always reach the server in the order they were made.
- The queue is saved in `localStorage` under a key per login, so it survives a reload or restart.
- Network failures, 5xx, 408 and 429 keep the write for a later retry.
- A 401 keeps the queue and returns to the sign-in screen. The queue is sent after that login signs in again.
- Any other refusal removes the write and reports it on screen with its details until someone dismisses it. A refused entry cannot succeed on retry, and blocking the queue behind it would stop every later entry.
- Records are created with a client-generated ID, so a repeat after a lost response does not create a duplicate.
- After each card change is sent, later queued changes to that card take the new revision number, so a station's own queue does not trip the stale-write check. Changes made elsewhere in the meantime are still detected.

**Display.** Screens show the server's state plus the queue (`client/src/pending.ts`). New cards appear marked "waiting to send", and a count of waiting entries stays on screen. A waiting card cannot be called forward, because it has no server ID until it arrives.

**Resync.** A station sends its queue and reloads the shift when the socket opens, when the browser reports the connection has returned, and every 30 seconds. The timer covers a socket that stops delivering without closing.

**Reload during an outage.** The signed-in username and role and the last shift seen are also saved in `localStorage`. The saved shift is only used for the same date. Opening or closing a shift, signing out and removing a batch need a connection, and say so if tried without one.

## Alternatives considered

- **Block entry until the connection returns.** The simplest option, but it stops the line for a brief dropout, or sends volunteers to paper and then double entry.
- **Paper for every dropout.** Remains the procedure for a long outage, but is too costly to use for a dropout of a few seconds.
- **IndexedDB and Background Sync.** IndexedDB suits much larger data than a short queue. Background Sync would send entries after the app is closed, but its browser support would need checking on all four platforms. Stations are open and in use while they are queuing, so sending from the page is enough.
- **Merge conflicting changes automatically.** A stale change to a real family's card should be seen by a person (see ADR 0003), so it is reported instead.

## Consequences

- A station can keep working through a dropout, and other stations show only what has arrived. The two can differ until the queue is sent, and the banner says so. Totals on the disconnected station include its own waiting card changes but not its waiting new cards or batches.
- Unlike the shared server record, a waiting entry exists on one device only. If that device is lost or its browser data is cleared during an outage, the entry is gone.
- Queued data and the saved shift sit unencrypted in `localStorage`. This is acceptable because cards hold no personal data (ADR 0002). The session itself stays in its protected cookie. Any future personal data would need this decision revisited.
- Signing out while entries are waiting leaves them on the device until the same login signs in again.
- The list of refused entries is not saved, so a reload clears it. A person may therefore miss a refusal if a device reloads unattended.
- Two tabs of one login on a device would each hold their own copy of the queue and overwrite each other's saved copy. Stations are dedicated devices running one window, so this is not handled. Revisit if personal devices become common.
- `localStorage` and service worker behavior on iOS still needs testing on real devices, particularly for an installed app.

## Amendment, 2026-12-24

A station now waits five seconds before it shows **Connection lost** or asks for a typed card number (ADR 0049). It used to do both at the first failed request or closed socket, so a drop of a second made the banner flash and the **Card #** field come and go while a volunteer was filling in a card. The return still shows at once, and a socket that had been working now reconnects at once.

- **What this costs:** for up to five seconds a station looks connected but cannot see other stations' entries. A card saved then has no number until it is sent, as ADR 0049 describes for a save with no reply. Waiting entries still show as waiting at once.
- **Alternatives:** the wall display's 20 seconds, which is long enough for a front desk to finish a card without knowing it is offline; or only steadying the connection, which cannot prevent every drop.

## Amendment, 2026-12-28: saves on a connection that stalls or loses a reply

An audit found three ways to lose work that this decision meant to keep. A save on a connection that stalled, rather than failed, was held only in memory: the form cleared, nothing on screen said so, and a reload lost the card. A change that the server saved but whose reply was lost was sent again and refused as "changed at another station", and so was every later change to that card in the queue. And a page from a new release replaced the stored one before its own files had arrived, so a device could be left with a page that does not start offline.

- **Time limit:** A request with no answer in 10 seconds is given up and handled as a lost connection, so the entry joins the queue and shows as waiting.
- **Kept while sending:** A write is stored on the device before it is first sent, and removed once it is answered. After a reload it is sent again. It is not shown as waiting in the meantime, because nothing is wrong yet.
- **A change carries its own ID:** Every change to a card is sent with `writeId`, which stays the same when it is sent again. If it is the last change the server made to that card, the server answers with the card as it is, without making the change or logging it twice. A change from another station has another ID, so two volunteers who confirm the same Family are still told.
- **Stored page:** The service worker stores a new page only after its script, styles and fonts.

**Alternatives:** Accepting any change that the card already shows needs no ID, but would hide that another volunteer is serving the same Family. Storing the ID in the database would survive a restart, but needs a schema change, after which an earlier release can't run.

**What this costs:** The server remembers the last ID for each card in memory only, so a change sent again after a restart is still refused, as before. The limit on two tabs of one login now also applies while they are online, because every save touches the stored queue.

## Amendment, 2026-12-30: two windows of one login

This decision left two windows of one login unhandled, because stations were expected to run one window. The front desks use Chromebooks (ADR 0031), where a second window is easy to open. Each window wrote its own copy of the stored queue over the other's, so if both had cards waiting and one was closed, its cards were lost. A browser test showed it.

- **Own writes only:** Before it saves, a window reads the stored queue again and replaces only the writes that it made or found there when it opened. The other window's stay.
- **Finished writes stay gone:** The browser passes a stored change to other windows a moment late. Two windows that reconnected together therefore put back each other's sent writes, in 20 of 24 trial runs. A reload would send them again, which could add back a returned weight that someone had removed. So when another window changes the stored queue, a window removes any write of its own that is finished. It never adds one in answer, because two windows could then undo each other without end.

**Alternatives:** Storing each write under its own key would remove the shared list and the late changes with it. But a station that went back to an earlier release, or came from one, would not find its waiting entries without code to convert them. Allowing only one window at a time would stop a volunteer who opens a second one in the middle of a shift.

**What this costs:**

- A window does not show or send what another window is waiting to send. If that window is closed, its entries stay on the device until a window of that login is opened or reloaded.
- A window opened during an outage also takes on the entries already waiting, so both windows may send them. The server recognizes the repeats by `clientId` and `writeId`. In 40 trial runs nothing was doubled or refused.
- A window closed in the same moment that the other one saves can still leave a sent write behind, or lose one that the other had not seen yet.

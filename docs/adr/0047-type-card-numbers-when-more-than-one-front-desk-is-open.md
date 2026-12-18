# 0047. Type card numbers when more than one front desk is open

- **Status:** Superseded by 0049
- **Date:** 2026-12-13

## Context

The front desk suggests the next card number: one above the highest it can see, counting cards still being saved or waiting to send. With one front desk open that is always right. With two, both can suggest the same number before either save reaches the other, and the second save is refused ("That card number is already in use"). The volunteer then has to find out why and type another number.

## Decision

- **Count open front desks.** The server counts the live connections (`/api/live`) of accounts with the `front_desk` role. A connection is one open device, so two tablets signed in to one shared account count as two.
- **Tell every station.** The server sends `{ type: "front-desks", count }` to every station when any station connects and when any connection closes, so a station learns the count as soon as it connects. The wall display is never sent it (`displayMessage`, ADR 0033).
- **One desk suggests, more than one types.** While the count is 1 or less, the front desk behaves as before. While it is 2 or more, the screen stops suggesting a number: **Card #** is required, the ticket shows the typed number only, and saving without one is refused with "Type the card number: another front desk is open."
- **Admins do not count**, even on the front desk screen, because the server cannot tell which screen an admin has open. An admin entering cards beside one front desk can still clash, and the server refuses the duplicate as before.
- **Offline keeps the last count.** A station that loses its connection keeps the count it last heard. A lone desk on a poor connection keeps suggesting numbers. A second desk that opened while it was offline is caught when the queued card is sent, by the same refusal.

## Alternatives considered

- **Count sessions or accounts.** Station sessions last ninety days, so a signed-in account says nothing about who is at the desk, and stations share role logins (ADR 0007), so two devices on one account would count as one.
- **Let the server give out numbers.** Removes the clash for good, but a card can be written while the station is offline and sent later, so a number cannot wait for the server.
- **Require typing while offline.** Safer against clashes, but a lone desk on a poor connection would have to type every number.

## Consequences

- A tablet that sleeps without closing its connection can keep the count at 2 until the connection closes or its session ends, so the other desk must type numbers. This errs toward typing, the safe side.
- Partner cards at Batches keep suggesting a number, as before (ADR 0023).
- The count is a new live message type. Clients older than this release ignore a message type they do not know, and so keep suggesting numbers.

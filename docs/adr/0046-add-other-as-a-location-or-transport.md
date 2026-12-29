# 0046. Add Other as a location or transport

- **Status:** Accepted
- **Date:** 2026-12-07

## Context

Testers asked for an **Other** choice under **Location or transport** on the front desk (issue #104), for a Family that fits none of East, West, Around corner, Bus or Walk. A card already has a free-text **Other** box (`other`, up to 500 characters), which Distribution sees as "Note from the front desk" (ADR 0020).

The `arrival_method` column has a CHECK constraint listing the allowed codes. SQLite cannot change a CHECK constraint, so a new code means rebuilding the `card` table.

## Decision

- **The choice:** `Other` joins the front desk's methods (`ARRIVAL_METHODS` in `server/rules.ts`), stored as `Other` and shown as "Other". It is a walk-in method, entered at the front desk, not a partner method (ADR 0023).
- **The description:** When Other is chosen, the card's existing **Other** box must hold text, not only spaces. The rule (`missesOtherText`, message "Describe the Family's location or transport in Other") is checked:
  - by the server when a card is created, answering 400;
  - by the server on every change, judged on the card as it would be after the change, so switching to Other with the box empty, or clearing the box of an Other card later, also answers 400;
  - by the front desk before it sends the card, with the same message.
- **The screen:** While Other is chosen, the front desk's box is labelled "Other (describe location or transport)" and marked `aria-required`. It is not marked `required`, which would show the browser's own message instead of the form's.
- **The migration:** Migration 9 rebuilds `card` with `'Other'` added to the CHECK. The new table has the same columns in the same order, with the same defaults and other constraints, so every row is copied as it is. The table has no indexes of its own; SQLite rebuilds the ones its UNIQUE constraints need.

## Alternatives considered

- **A separate column for the description:** Keeps the description of the location or transport apart from any other note, but it needs its own field on both stations, the API and the cards CSV, and a migration either way. Testers asked only for the choice and the existing box. It can still be added later if Distribution needs the two apart.
- **No new choice, only the Other box:** What volunteers had before. A card still needed one of the five methods, so the method on record could be wrong.
- **Drop the CHECK constraint:** Future methods would need no rebuild, but the database would no longer refuse a code the app does not know.

## Consequences

- One box holds both the description of the location or transport and any other note for Distribution. A volunteer who has both writes them together, and Distribution sees them as one "Note from the front desk". The cards CSV shows "Other" as the method and the text in its `other` column.
- The migration is permanent once released. An earlier release refuses to start on schema 9, so going back means restoring the backup taken before the release. Removing Other would take another rebuild, after every Other card had changed method.
- The text in **Other** can't be cleared while Other is the card's method.
- Distribution's correction form also offers Other, but it has no **Other** box yet (issue #105 adds it). Until then, a correction to Other is accepted only when the card already has text in **Other**, and is refused with the message otherwise.

## Amendment, 2026-12-23

The card's box labelled **Other** is now labelled **Note for distribution**, or **Note for distribution (describe location or transport)** when Other is the location (issue 177). The field is still `other` in the database, the API and the CSV. The old label was the same word as the location choice, and did not say who reads the box. Both forms now carry a hint: the wall in distribution shows it, most important first, and never a name. The server's message reads "Describe the Family's location or transport in Note for distribution".

## Amendment, 2026-12-29: the note in the front desk's list

Each card in the front desk's list now shows its note, for example "Note: Has a cart", under the intake initials. It is there in every state of the card, for the whole shift. The front desk already receives the note with each card, so this records nothing new and sends nothing to a new place.

- **Cut at one line:** Rows stay easy to scan in a list that holds every card of the day. The end of a long note can be read in **Correct details** while the card is **Waiting**, and at distribution after the call back. The form already asks for the most important first. Rejected: the whole note, which makes rows uneven, and a tap to open the rest, which is one more control to learn.
- **Who sees it:** The note is free text, so a detail about a Family can be in it. The maintainer says only staff can read the front desk's screens. If a screen moves to where Families can read it, take the note off the list first, as for the wall (ADR 0033).
- **Not on a card waiting to send:** Like the initials, the note appears once the card is saved.

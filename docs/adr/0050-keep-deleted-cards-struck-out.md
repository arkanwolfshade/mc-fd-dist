# 0050. Keep deleted cards, struck out

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

ADR 0019 let an admin delete a card entered by mistake. The card's row was removed, every station dropped it from its list, and only the activity log remembered it. With several front desks entering cards at once (ADR 0049), a card that vanishes from every list leaves the other desks guessing where its number went. ADR 0049 also accepted that a deleted newest number could be given to a second Family. And the totals could not say how many mistakes had been corrected.

## Decision

- **Deleting keeps the card.** The card gets the status `deleted`, its revision goes up, and its row and number stay. The card table is rebuilt in migration 11, because SQLite cannot change a CHECK constraint.
- **A deleted card is final.** No role changes it, and nothing moves a card to deleted except the delete route. A change to a deleted card is refused with 409 and the card, so a desk that was not told yet sees it as deleted. There is no restore: a card deleted by mistake is entered again, under a new number.
- **Its number is never given again.** The row stays, so "highest plus one" (ADR 0049) counts it. A number typed offline that matches a deleted card is refused as taken, like any other.
- **Who and when are unchanged.** Admins only, with a confirmation, while the shift is open, and never queued during an outage (ADR 0019).
- **The screens show it struck out.**
  - Front desk: the card stays in its place, struck out and labeled "Deleted", with nothing to press.
  - Distribution: the card leaves the queue and is listed with the distributed and left-without-food cards, struck out, with no Undo.
  - Door Dash and Helping Hands list: in place, struck out.
  - A deleted card is not counted in "Cards (N)" or "Queue (N)".
  - The wall display never shows it. It only ever receives the queue, and a deleted card is told to it as gone. The volunteers who load and run the carts read that screen, not Families, and a deleted card is no one's to serve.
- **The totals leave it out.** A deleted card counts toward no figure: families, weight, TEFAP bags, senior boxes or cheese. It has its own "Deleted cards" line on the totals and a `cards_deleted` column, last, in the shift CSV report. The cards CSV lists it with the status `deleted`.
- **It does not hold up closing.** A shift closes, by hand or overnight, when no card is waiting, and a deleted card is not waiting (ADR 0040).
- **The live update is a card.** Every station is sent the changed card, in place of the `card-deleted` message, which is removed.

## Alternatives considered

- **Let an admin restore it.** Fixes a wrong delete in one tap, but adds a button, a route and a rule for what status the card comes back with. Not chosen: entering the Family again is rare and costs one new card.
- **A separate "deleted" flag beside the status.** Keeps the card's last status, but allows a card to be both called and deleted, and every list and total would have to check two fields.
- **Hard delete, with a counter that never goes backward.** Needs a migration as well and still loses the record. Not chosen.
- **Show it on the wall display.** Rejected: the cart volunteers have no use for it.
- **Count deleted cards in the families total.** Rejected: they are mistakes, not Families.

## Consequences

- Every front desk sees what became of a card, and its number cannot reach a second Family.
- This reverses ADR 0049's accepted reuse of a deleted newest number.
- The report can say how many cards were corrected. Anyone adding up `family_size` in the cards CSV must skip the rows with the status `deleted`.
- A card deleted before this release is gone from the record. Only the activity log shows it.
- A mistyped number typed offline that matches a deleted card is refused as taken, and the volunteer chooses **Get a new number**.
- Stations from before this release do not know the status. Until they reload, they show a deleted card with no status label and list it as still waiting at closing. The server still refuses any change to it.

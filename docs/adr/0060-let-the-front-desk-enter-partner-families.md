# 0060. Let the front desk enter partner Families

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Only Distribution could enter a Door Dash or Helping Hands Family, at the end of a shift and already served (ADR 0023). The food bank asked that the front desk be able to say a card is one of these, with Distribution still entering the weights. The maintainer chose on 2026-12-28 that such a card goes through the queue like any other.

## Decision

- **Two more choices at the front desk:** Door Dash and Helping Hands are under **Location or transport**. The card needs the intake operator's initials and starts as Waiting. It is called back, confirmed, weighed and marked distributed like any other.
- **Distribution's form stays:** a partner Family entered there still has no initials and is saved as distributed.
- **The initials tell the two apart:** a partner card without initials was entered at Distribution (`enteredServed` in `server/rules.ts`). It stays in the end-of-shift panel and off the front desk's list. An admin, who uses both forms, is told apart in the same way.
- **No Family entered twice:** the end-of-shift panel lists the partner cards from the front desk above the form, each with its status, and counts them in its heading.
- **Changing a card:** a card can change to or from Door Dash or Helping Hands until the Family is served. After that the server refuses, and **Correct details** offers only the choices that are allowed. A partner card entered at Distribution never changes to another kind, because it has no initials.
- **The wall display** names the partner at the start of the note line. A long note is cut at its end, so the name always shows.
- **Unchanged:** a Door Dash Family gets no Senior Box. The totals count partner Families on their own line, now from when the card is entered.

## Alternatives considered

- **Mark the card and skip the queue:** Distribution would weigh it at the end of the shift. Fewer taps, but two paths for a card that the front desk entered, and nothing on the wall for the volunteers who fill the carts.
- **A new column for the station that entered the card:** says it outright, but needs a migration to record what the initials already show.
- **Remove Distribution's form:** one way to enter a Family, but the food bank still gets partner Families who never pass the front desk.
- **A badge for the partner on the wall:** easier to spot, but three badges already fill a row on a television.

## Consequences

- **A Distribution device still on the version before this one does not show these cards in its queue.** Every station must reload after the release, before the front desk enters the first one.
- A partner card still waiting now stops the shift from closing, as any other does (ADR 0040).
- The `intake_initials` column of the cards CSV is filled for partner Families from the front desk.
- A partner Family from the front desk makes its row on the wall a three-line one, with slightly smaller text.

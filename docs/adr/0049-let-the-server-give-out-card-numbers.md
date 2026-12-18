# 0049. Let the server give out card numbers

- **Status:** Accepted; amended by [0050](0050-keep-deleted-cards-struck-out.md), under which a deleted card keeps its number
- **Date:** 2026-12-17

## Context

The food bank is moving data entry from the front-desk radio operator to the computer volunteers who already take the Families' details. Several of them will enter cards at the same time, all day. ADR 0047 handled two front desks by making each volunteer type the number once a second desk was open. With several desks that is the normal case, and it relies on typing the number from the Family's card correctly every time.

ADR 0047 rejected server-given numbers because a card can be written while a station is offline, and a number cannot wait for the server.

## Decision

- **The server gives the number.** A new card sent without a number gets one above the highest number in the shift, worked out inside the same statement that saves it, so cards saved at the same moment cannot receive the same number. Partner cards (ADR 0023) draw from the same count. A number typed in is still accepted, and the unique number per shift (ADR 0011) still refuses a repeat.
- **Handed out after Save.** The front desk no longer shows the next number. The volunteer saves the card, the screen shows the number the server returned, and the volunteer gives the Family the card with that number, or writes it on a blank one. The card the desk saved last is highlighted in the list.
- **Offline, the volunteer types the number.** While a station is offline, **Card #** appears and is required, and the number comes from the card stack, as under ADR 0047. Online, the field is hidden.
- **A save with no reply waits for its number.** A card sent while connected keeps its client ID. If the reply is lost, it stays as "no number yet" until the station sends it again and the server returns its number. The volunteer does not switch it to a typed number, because the server may already hold it.
- **A taken number is kept.** If an offline card's typed number is taken by the time it is sent, the server answers 409 with `reason: "number-taken"`. The station keeps the card with its details, marked as taken, and **Get a new number** sends it again without a number. The Family's card must then be swapped for the new number.
- **A card number is at most 9999.** A typed number above that is refused, so one slip cannot push every later number out of reach. ADR 0011 left numbers uncapped; this is far above any card stack.
- **Everyone sees every card.** Every front desk lists every waiting card, and any of them may call one back. A second call on the same card is refused by the revision check (ADR 0010).
- **The open-desk count goes.** The server no longer counts front-desk connections or sends `front-desks`, and stations no longer track it. ADR 0047 is superseded.

## Alternatives considered

- **Keep the typed-number rule from ADR 0047.** No new code, but every card depends on a number copied by hand, and the first slip is a refusal in the middle of a line.
- **Reserve a block of numbers for each desk.** No repeats even offline, but Families would receive numbers out of order, and the card stack would have to cover every block.
- **Block saving while offline.** Simplest, but the line stops when the connection drops.
- **Fill the lowest unused number.** Resists a stray high typed number, but hands out numbers below the top of the stack, which breaks the order cards are handed out.
- **A counter that never goes backward.** Would never give a deleted number to a second Family. Not chosen: plain highest plus one needs no counter, and ADR 0050 keeps a deleted card's number.

## Consequences

- Two or more front desks can enter cards at once without choosing or typing numbers while online.
- The card stack is handed out at the computers after Save, not in advance at the door.
- A deleted card keeps its number (ADR 0050), so a number is never given to a second Family.
- A mistyped high number while offline moves every later number above it until an admin corrects that card.
- A card typed offline can still clash with a number the server gave out meanwhile. It is kept and renumbered, and the Family's card is swapped.
- Clients from before this release still suggest numbers and no longer hear the desk count. Their saves can be refused as taken, as before, until they reload.
- With shared logins, the activity log cannot tell front desks apart. The intake initials still name the person.

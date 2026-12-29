# 0024. Record the intake volunteer's initials on each walk-in card

- **Status:** Accepted
- **Date:** 2026-11-11

## Context

Up to three volunteers at the intake computers take each Family's details. The front desk's radio person collects those details from one of them, then enters the card. The food bank asked for each card to record which intake volunteer the details came from.

An earlier reading of the request took it as a per-shift record of who worked intake, entered once at close. That was a misunderstanding: the food bank wants the source of each card's details.

The project's standing rule is that no personal data is added without a decision record (`CONTRIBUTING.md`). Families stay anonymous (ADR 0002). Initials identify volunteers, not Families, but they are still personal data.

## Decision

- **What is stored:** The initials of the intake volunteer whose details the radio person took for the card. Initials are 2 to 4 letters and are stored in capitals. No names are stored.
- **Where it is entered:** In an **Info from** field on the Front Desk's new-card form, as each card is entered. Initials already used on this shift's cards appear as quick buttons, and a text box takes new ones.
- **Required for walk-in cards:** The server refuses a front-desk card without valid initials. The error reads "Choose who the Family's details came from."
- **Not for partner cards:** Door Dash and Helping Hands cards carry none (ADR 0023). Cards entered before this change have none either.
- **Where it shows:** On Distribution's queue card ("Info from AB"), and in the cards CSV as `intake_initials`.

## Alternatives considered

- **Record intake volunteers once per shift, on Admin at close:** Rejected. The information belongs to each card, not to the shift, and this design came from misreading the request.
- **Keep the last initials for the next card:** Faster to enter, but a card could silently get the wrong volunteer's initials when the radio person switches between them.
- **Make the field optional:** Fewer blocked saves, but the record would have gaps the food bank could not tell apart from mistakes.
- **Full names:** Clearer to read, but more personal data than the food bank needs. Initials are enough among three volunteers on a shift.

## Consequences

- Each walk-in card can be traced to the intake volunteer who gave its details, without recording who the Family is.
- The app now holds a small amount of personal data about volunteers. It is kept as long as the cards are, and appears in backups and CSV exports.
- Queued cards keep the initials unencrypted in `localStorage` during a dropout. ADR 0014 accepted that because cards held no personal data. *Assumed:* initials alone are low enough risk to keep that arrangement. Revisit it if more personal data is added.
- Two volunteers with the same initials on one shift cannot be told apart. They can add a letter, since up to four are allowed.
- Any further personal data, such as names, still needs a new decision record.

## Amendment, 2026-11-26

The field is now called **Intake operator** on the front desk, Distribution's queue card shows "Intake: AB", and the errors ask for "the intake operator's initials". The earlier label, **Info from**, could be read as asking for the Family's initials. The data is the same: one set of initials per walk-in card, for the volunteer who typed the Family's details in at an intake computer.

## Amendment, 2026-12-07

The front desk can now correct a card it entered, while the card is still **Waiting** (issues #102 and #105). **Correct details** on a card in its list opens the form Distribution uses, with the card number and the intake operator's initials added. Once the Family is called back, the card is Distribution's to correct: the button goes, and the server refuses the front desk's changes to anything but the card's status.

- **Who can change the initials:** The front desk, on a waiting card. An admin, on any card; the server accepts it, though no screen offers it after the call back. Distribution can't: its form leaves them out, and the server refuses them from a Distribution account.
- **Checked as when entered:** 2 to 4 letters, stored in capitals. Partner cards still carry none, so initials sent for one are refused.
- **Recorded:** The activity log keeps each change, as it does for every card change.

Correcting the initials does not add personal data: it replaces one set of initials with another.

## Amendment, 2026-12-07: initials kept for the next card

Testers asked for the intake operator's initials to stay chosen from one card to the next (issue #103). The alternative rejected above, **Keep the last initials for the next card**, is now taken.

- **What changes:** After **Save card** the form clears for the next Family but keeps the initials, and says so beside the quick buttons, for example "AB chosen. Tap other initials to switch."
- **How long:** For this station and this shift only. Nothing is saved on the device, so a reload, another station or a new shift starts with none chosen. A visit to another tab, such as Totals or Help, keeps them.
- **Why now:** The radio person usually takes several Families in a row from one intake operator, and choosing the same initials for every card slowed entry. Since the amendment above, a wrong choice can be corrected on the card while it is waiting.
- **The risk remains:** A radio person who forgets to switch still records the wrong operator, and nothing flags it. The correction catches it only if someone notices before the call back; after that it takes **Undo call back**, or an admin.

## Amendment, 2026-12-28: initials in the front desk's list

Each card in the front desk's list now shows "Intake: AB" as well (issue #217). The front desk already receives the initials with each card and can correct them, so this records nothing new and sends nothing to a new place. The wall display still never receives them (ADR 0033).

*Amended 2026-12-28:* partner cards entered at the front desk carry initials. Those entered at Distribution still carry none ([ADR 0060](0060-let-the-front-desk-enter-partner-families.md)).

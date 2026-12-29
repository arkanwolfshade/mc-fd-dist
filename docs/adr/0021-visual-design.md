# 0021. Give the screens a quiet design with the card number as a ticket

- **Status:** Accepted
- **Date:** 2026-11-08

## Context

A usability review found that almost everything on the screens had the same visual weight. The family's card number, the one thing that ties a person in line to their row, was the least visible text. Distribution had to dig through a dense line to find what to hand over. Text was small for a tablet at arm's length, and the volunteers are of mixed ages. The developer reviewed a mock-up of a new direction, published as a private claude.ai page, and asked for it to be built into the app.

## Decision

- **One bold element:** The card number is drawn as a canary-yellow claim-check ticket, the one strong color on every screen. Rows, queue cards, the closing warning and the save confirmation all lead with it.
- **Everything else quiet:** Sage-grey paper, white work surfaces, deep green-black ink, and green for actions and good states. Red is kept for problems and corrections.
- **Type:** Atkinson Hyperlegible Next for text and Atkinson Hyperlegible Mono for numbers, both designed by the Braille Institute for readers with low vision. They are bundled from the Fontsource packages, under the SIL Open Font License, so they work offline and within the content security policy. Text starts at 18px.
- **Screens:**
  - The header names the station and the day in words and shows whether it is connected. Sign out is a small link.
  - The front desk shows the next card number as a ticket, names it on the Save button, and confirms each saved card.
  - Card rows put the ticket, the family, a status word with a mark, and actions in fixed columns.
  - Distribution's cards list what to give on their own line.
  - Totals read like the tally on the paper sheet, each figure written on its line.
- **Words:** Statuses read Waiting, Called back, Confirmed, Distributed and Left without food. "Distributed" stays, because it is the paper sheet's word.

## Alternatives considered

- **Keep the generic look and fix only the worst problems:** Less work, but it would leave every element at the same weight, which was the review's main finding.
- **Load the fonts from Google Fonts:** Simpler, but blocked by the app's content security policy, and unavailable offline.
- **System fonts only:** No extra download, but legibility would vary from device to device.

## Consequences

- Card numbers can be matched to people in line at a glance, and distribution sees what to hand over first.
- The bundled fonts are eight WOFF2 files totalling 88 KB on disk. A browser fetches only the character sets a page uses, about 56 KB for English text, and caches them.
- Tests now find cards by their ticket number, not by "#1" text.
- The admin, sign-in and help screens use the same tokens but were not redesigned. Phone and tablet layouts are checked by the browser tests (ADR 0031); real devices are still to be tried.

## Amendment, 2026-11-27

A person can now turn on color-blind friendly colors on the Help screen. They swap the green for blue and the red for orange, in light or dark, and leave the ticket yellow ([ADR 0041](0041-offer-color-blind-friendly-colors.md)). The usual colors are unchanged.

## Amendment, 2026-12-16

A design review found the screens true to this decision, with small slips. These changes follow from it:

- **Five text sizes:** 16, 18, 22, 28 and 38 px, kept as CSS variables in `client/src/styles.css`, where there had been eleven sizes. Labels and hints are 16 px, text is 18 px, headings 22 px, page titles 28 px, and the big ticket 38 px. The wall display keeps sizing its text by the screen's height.
- **Field names line up:** in a row of fields, each name gets a line as tall as a help button, so a name with a ? sits level with the names beside it.
- **A disabled button says why:** under Senior Box and Cheese, a line gives the rule that keeps a button off, in the server's own words.
- **TEFAP bags look the same at both stations:** the front desk shows the count in the style of distribution's Give list.
- **Call back is the front desk's main button** on a waiting card, as Confirm is on distribution's.
- **End of shift: Door Dash and Helping Hands starts closed** and opens with a tap on its heading, so it does not fill the side column during the busy hours. The empty Distributed list says what it will hold.
- **The browser bar** uses the app's green in light mode and the dark surface in dark mode, and the installed app's splash screen uses the sage paper.

*Amended 2026-12-17:* the front desk no longer shows the next card number on a ticket. The server gives the number when the card is saved, and the screen shows it afterward ([ADR 0049](0049-let-the-server-give-out-card-numbers.md)).

*Amended 2026-12-28:* each status is now a colored label with an icon, not a word with a mark ([ADR 0059](0059-show-each-card-state-as-a-colored-label-with-an-icon.md)).

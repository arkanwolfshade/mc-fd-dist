# 0034. Show the queue on a wall display

- **Status:** Accepted
- **Date:** 2026-11-22

## Context

Distribution volunteers have to walk to the tablet to see who is waiting. A large display in the distribution room can show the queue across the room. ADR 0033 added a read-only `display` role and a feed that leaves out everything the screen does not show. This decision is about the screen itself. The room also holds Families, so what the screen shows has to be safe for them to see.

## Decision

- **For volunteers, the queue only:** The screen shows the families in the queue in two groups, **Confirmed** (being packed) and **Called** (on their way), each in the order they were called (ADR 0032). It shows no totals and nothing about the shift beyond the day.
- **A row:** a very large ticket number, then the family's size and cart count, and a **Senior Box** or **Cheese** badge when the card has one. Never initials, notes or weights. Family size and the badges are visible to anyone in the room, and are already on the tickets Families hold.
- **Always readable from across the room:** a row is 11% of the screen's height, and all sizes follow the height, so any landscape display looks the same. Colors come from the app's tokens, in light and dark, so the screen follows the device's color setting.
- **A long queue ends in a count:** how many rows fit is measured from the screen. When a group is longer, the last place says "+N more waiting" and the rest of the places show the families who have waited longest. At 1920×1080 five families show in each group before the count. Nothing scrolls or rotates by itself.
- **A stale queue is hidden, not marked:** the screen reloads every 30 seconds and listens on the live socket. If the connection has been down for 20 seconds, or nothing has loaded for 70 seconds (two missed reloads, which also catches a socket that has stopped delivering without closing), the queue is replaced by a full-screen **Not connected** notice with the time it last updated. The queue returns by itself. Nobody stands at the wall to notice a small warning, and volunteers would act on a list that looks current.
- **The other states** are each a plain message: loading, no shift open today, shift closed, and no families waiting. Today moves on at midnight without a reload.
- **No controls:** nothing to tap and no sign out. It is signed in once with a borrowed keyboard, and signed in again every 90 days (ADR 0033).

## Alternatives considered

- **Show every family's details:** more help at the wall, but initials and notes are the app's only personal data, and a screen in a shared room is the wrong place for them.
- **Number only:** the safest to show Families, but it adds little over calling a number aloud, because a volunteer still needs the tablet to see the cart count and extras.
- **Dim the queue and show a banner when stale:** volunteers keep a rough picture during a short outage, but a stale list stays on screen and grey is easy to miss from across a room.
- **Shrink rows to fit everyone, or rotate pages:** shrinking makes a long queue unreadable, and rotating makes a volunteer wait for the right page and relies on a timer that can fail quietly.

## Consequences

- At a very long queue, the families furthest back are not on the wall until those ahead are served. The tablet still lists everyone.
- The 20 and 70 second limits are a guess, in `client/src/display-state.ts`. Tune them after trying the wall on the real network.
- The wall has been tried only in an emulated browser at 1920×1080 and 1100×900. A real television, its browser and its Wi-Fi are untried, so the runbook has a first-run checklist.
- The screen is for a landscape display. A portrait display stacks the two groups, which works but has not been tried.

## Amendment, 2026-12-21

**No controls** above no longer holds in full: the wall has one control, a small **Sign out** in the bottom left corner (issue 159). Without it, the only ways to sign the screen out were to call the API by hand, or to turn the account off or change its password, which signs out every screen that uses it.

- **It asks first:** "Sign this display out?", with **Cancel** already chosen. A question nobody answers goes away after 10 seconds, so a stray tap does not leave the wall one tap from signed out.
- **It covers no family:** the button and its question sit in the empty space below the lists.
- **When it fails:** the wall says so beside the button and stays signed in, and the message goes at the next successful reload.

Signing the wall back in still needs a keyboard and the display's password.

## Amendment, 2026-12-22

The group headed **Called**, with the hint "On their way", is now headed **Called back**, with the hint "Not yet confirmed" (issue 179). It uses the same words as the front desk's card status, and says what is still to happen at the distribution tablet.

## Amendment, 2026-12-23

A row now shows the front desk's note on one line, in smaller text than a row without one, so a row keeps its height (issue 177). A note that does not fit is cut and marked **See tablet**. **Never initials, notes or weights** above now reads: never initials or weights. See the amendment to ADR 0033 for who sees the screen.

A row also shows the card's TEFAP bags, ahead of any Senior Box or Cheese badge, even when the number is 0 (issue 178). Every row now has that line, so volunteers can stage the bags without the tablet.

## Amendment, 2026-12-24

An admin has a **Wall** button beside the other screens, which opens this screen in a browser tab of its own, at `/?view=wall`. **Close** takes the place of **Sign out**, because signing out there would end the admin's own session.

- **A new tab, not a panel in the page:** the screen's sizes follow the window's height, so a panel would need them reworked, at some risk to the real wall. A frame would also mean allowing the app to be framed, which its security headers forbid.
- **Not tried:** how an installed app on a real tablet opens the tab.

## Amendment, 2026-12-26

A note that is cut is now marked **See device**, not **See tablet**, and the notice shown without a connection says "Check the devices." The food bank can change what kind of device a station uses at any time.

## Amendment, 2026-12-30

The note line now starts with the Family's location or transport, as it already did with Door Dash and Helping Hands (issue 240, ADR 0060), so volunteers know where to take the carts without going to the device. The display was already sent it (ADR 0033).

- **Other is not named:** the front desk must then describe the place in the note, so the note alone says more.
- **What this costs:** nearly every row now has that third line, and with it the slightly smaller text that only rows with a note had. A row keeps its height, so as many Families fit as before.

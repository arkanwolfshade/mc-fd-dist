# 0061. Let a screen load the new version by itself

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Stations and the wall display stay open and signed in for weeks. A release reaches a screen only when someone reloads it, and only About, at the foot of Help, said that a screen was out of date. On 2026-12-29 one front desk ran an old version for a whole shift, because nobody knew that it had to be reloaded. The wall display showed "reload to update" in a corner, but nobody stands at it to do so.

## Decision

- **When a screen looks:** each time its live connection opens, it asks `/api/health` which commit the server was built from. A deployment restarts the server, so every open screen connects again after one. A device that wakes up connects again too.
- **When it reloads:** by itself, once nobody has pressed, typed or scrolled for a minute, nothing is typed in any box, and no message about an entry that **could not be saved** is waiting to be dismissed. Until then a yellow notice says that the screen is out of date, with a **Reload** button.
- **Once for each version:** the browser tab remembers the commit it last reloaded for. A screen that comes back still old shows the notice, and does not reload again.
- **The wall display** follows the same rule. Nobody touches it, so it reloads at once.

## Alternatives considered

- **Only the notice:** simpler, but the screens that most need it are the ones nobody is looking at.
- **Reload at once, always:** a card being typed would be lost, and so would the number of a card just saved, before it is written on the ticket.
- **Let the service worker announce the update:** its file is the same in every build, so a browser would not see a new one. It would need a new build step for the same result.
- **Ask on a timer:** more requests all day, to learn what the connection already tells.

## Consequences

- **The release that brings this still needs one reload by hand at every screen.** Later ones do not.
- A reload returns to the station's first screen, and the intake operator's initials must be chosen again. A form with nothing typed loses choices made with buttons, such as **Walk**.
- Someone who reads for more than a minute without pressing, typing or scrolling can see the page start again, at most once for each release.
- A screen left on **Admin** with report dates filled in shows only the notice. A screen left at the sign-in page looks for a new version once someone signs in.

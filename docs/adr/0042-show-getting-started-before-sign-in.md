# 0042. Show the getting started guide before sign-in

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

The guides were reachable only from the Help tab, which a person sees after signing in (ADR 0018, ADR 0038). The maintainer asked for Help to be available when no one is signed in and when no shift has started. The Help tab already worked with no shift. The sign-in screen had no way to it.

The guides are built into the app's files, which the server sends to any visitor, so their text is not secret.

## Decision

- **A Help button on the sign-in screen** opens the Help screen with the **Getting started** guide only, and the color settings. **Back to sign in** returns to the form, with what was typed still in it.
- **The station and Admin guides stay behind sign-in.** The maintainer chose this.
- **The wall display is unchanged.**

## Alternatives considered

- **Getting started, Front desk and Distribution:** lets a new volunteer read their station's steps before getting a password, but shows more to anyone with the web address.
- **All four guides:** simplest to explain, but puts the admin steps in front of anyone with the web address.

## Consequences

- Anyone with the web address can read Getting started and its pictures with a tap. Keep passwords, names and anything private out of it.
- A change to Getting started is now seen before sign-in too.
- The sign-in screen has a Help button as well as the stations' Help tab, so a browser test that opens the tab must choose it inside the **Screens** navigation.

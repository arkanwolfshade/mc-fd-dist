# 0062. Show which login saved each card, in that login's color

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

Several front desk computers save cards into one list, each with its own login. Volunteers asked to see at a glance which computer saved a card, by the color of the initials (issue 242). A card did not say who saved it: only the activity log did. The maintainer chose on 2026-12-30 that the color stands for the login.

## Decision

- **What is stored:** a new column, `card.entered_by`, holds the account that saved the card. It never changes, whoever corrects the card later. Cards from before this have none, and look as they did.
- **What is shown:** in the front desk's list, the initials are in a colored label with the login's name, such as "Intake: AB · desk-1". The name is always there, so nobody depends on color alone.
- **Six colors:** a login's color follows from how many front desk and admin accounts are older than it, so it is the same on every device and in every shift. The seventh login has the first one's color again.
- **The colors:** solid labels with square corners, to look unlike a card's state (ADR 0059). Dark and light ones take turns, so the first logins differ even to someone who can't tell the hues apart. Text on each has a contrast of at least 7 to 1. They are the same in light, dark and color-blind colors.
- **Not on the wall:** the display is not sent the login (ADR 0033). The CSV export is unchanged, because the activity export already says who saved each card.

## Alternatives considered

- **A color for each set of initials:** nothing new to store, but it says who did the intake, not which computer saved the card.
- **Reading the login from the activity log:** no new column, but it ties what a card shows to the wording of log entries.
- **Choosing each account's color on the Admin screen:** nobody asked for it, and six fixed colors need no setting up.

## Consequences

- It tells computers apart only while each has its own login.
- Every station can now read which login saved a card. A login names a station, not a person (ADR 0007), so this adds no personal data, unless an account is named after someone.
- **The database changes with this release.** An earlier release refuses to open it, so going back means restoring the backup taken before the release.
- Two desks can share a color once there are more than six front desk and admin accounts. Accounts that are turned off count too.

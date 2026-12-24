# 0007. Use shared role logins and named admin accounts

- **Status:** Accepted
- **Date:** 2026-11-06

## Context

Access controls are required on a hosted system. Volunteers rotate, the data holds no names (see 0002), and login delays would slow a busy shift. Dedicated food bank devices will stay at each station.

## Decision

Use one shared login per station role (front desk, distribution), kept signed in on station devices. Staff who see reports and manage settings have individual admin accounts with shorter sessions. Permissions are enforced on the server. An audit log records the station or admin behind each change.

## Alternatives considered

- **Individual accounts for all volunteers:** Full accountability, but account setup for each person, and login delays.
- **Shift PIN or code:** Quick, with access that lapses automatically, but a custom security design.
- **Google sign-in:** No passwords to manage, but every volunteer needs a Google account on a maintained list.

## Consequences

Fast to use and easy for rotating volunteers. Entries are attributed to a station, not a person, and a leaked role password must be changed for everyone. Changing it must end that role's existing sessions. Personal devices are backup only and must sign out afterward.

## Amendment, 2026-12-17

On a new installation only the first admin is made on the server. That admin makes the other accounts on the Admin screen: **Add account** takes a username, a password and one of four roles (front desk, distribution, wall display, admin), with no role chosen to start.

- **More than one login for a station role is allowed.** A station can still share one login, which stays the default. A food bank can instead give each tablet its own, such as `front-desk-1` and `front-desk-2`, so that a lost tablet is dealt with alone. Entries are then attributed to the tablet's login, which is finer than the station. Two front desk logins are counted by their open devices, as before (ADR 0047).
- **An account can be turned off.** **Turn off** signs out every device that is signed in to it and refuses a new sign-in, until an admin taps **Turn on**. The password is kept, and **Change password** still works while the account is off. A person who gives the right password is told the account is turned off; a wrong password gets the usual answer, so the message does not confirm that a name exists.
- **An account can be removed only if it has never acted.** The activity log names accounts by username, so removing one that appears there would free its name for someone else and make old entries ambiguous. An account the log names can be turned off, not removed.
- **Nobody can turn off or remove their own account,** so one admin can always sign in.

A removed account never appears in the log, so its name can be used again without any entry changing meaning.


## Amendment, 2026-12-22

A restore from a backup now ends every session, so each station device and the wall display must be signed in again. The backup may hold sessions that a sign-out or a changed password has ended since. A restore still brings back the passwords of its time, so one changed after the backup must be changed again (`docs/developer/operations.md`, section 6).

## Amendment, 2026-12-23

The Admin screen shows how many devices are connected to each account now. The server counts the sign-ins that have a live connection (`/api/live`) open, so tabs in one browser count as one device. Nothing is stored.

- **Counting sign-ins instead was not chosen.** A station's sign-in lasts 90 days, so a tablet that is off or lost would still count.
- **A history of sign-ins was not chosen.** It would store new data about staff. In the activity log it would also mark every account as used, so none could be removed.
- **A device that vanishes can still count for a while.** The server does not test for silent connections. Doing so could drop a working station during a shift, so it waits until the delay proves to be a problem.

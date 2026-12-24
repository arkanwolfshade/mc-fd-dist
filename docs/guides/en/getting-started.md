# Getting started
**Version 1.8.1** · Food bank shift tracker · 2026-12-24 · For volunteers and staff

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps a volunteer follows and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. What the app does

**[SPEC]**
- The app replaces the two paper sheets: the front desk sheet and the distribution sheet.
- Each station uses its own device. The front desk can use several at once.
- A Family's details are entered once, at the front desk. Distribution sees them straight away.
- Door Dash and Helping Hands Families are entered by distribution at the end of the shift.
- Totals for the shift are worked out for you. Nobody adds up pages by hand.

**[NOTE]**
Card numbers are tickets for the day only. The app never records a Family's name or address. For each Family entered at the front desk, it records only the initials of the intake operator, the volunteer who typed the details in.

---

## 2. Opening the app

**[SPEC]**
- Open the app from its icon on the station's home screen or desktop.
- If there is no icon, open the web address the staff gave you, then use the browser's **Install** or **Add to Home Screen** option to add one.

**[NOTE]**
Station devices are set up once by staff. You will not usually need to do this.

---

## 3. Signing in

**[SPEC]**
- Each station has its own sign-in: one for the front desk and one for distribution.
- Type the station's username and password, then tap **Sign in**.
- Station devices stay signed in for weeks. You will rarely see this screen.
- Staff have their own sign-in, which lasts 12 hours.

![The sign-in screen](../images/sign-in.png)

**[NOTE]**
Keep the station passwords to yourselves. If a password is shared outside the food bank, ask staff to change it. Changing it signs that station out everywhere.

**[BUG] The sign-in screen appears in the middle of a shift**
Symptom: The station shows the sign-in screen instead of the cards.
Cause: Staff changed that station's password or turned its sign-in off, someone tapped **Sign out**, or the sign-in expired.
Fix: Ask staff for the current password and sign in again with the same username. Saved entries still **waiting to send** are kept on the device and sent once you do. A card you were still typing is not kept, so type it again.

---

## 4. Starting the shift

**[SPEC]**
- The first station to start opens today's shift. Tap **Open today's shift**.
- There is one shift per day, and only one can be open at a time. The other station sees it open by itself.
- If yesterday's shift is still open, because a card was still waiting, the stations show it in red instead. Distribution finishes and closes it, then **Open today's shift** appears.

![Opening today's shift](../images/open-shift.png)

---

## 5. Finding your way around

**[SPEC]**
- The date is at the top left.
- The buttons at the top switch between your station's screen, **Totals** and **Help**.
- **Sign out** is at the top right. Only sign out on a personal device. Leave station devices signed in.

---

## 6. If the Wi-Fi drops

**[SPEC]**
- After about five seconds, a yellow message says **Connection lost**. A shorter drop is not mentioned.
- Keep working. Entries are kept on the device and marked **waiting to send**.
- When the connection returns, waiting entries are sent by themselves, in order.
- While disconnected, a station cannot see new entries from the other station.

![The front desk during a Wi-Fi dropout](../images/front-desk-offline.png)

**[NOTE]**
Opening or closing a shift, removing a returned weight, and signing out need a connection. The app tells you if you try one of them during a dropout.

**[BUG] The connection is down for a long time**
Symptom: **Connection lost** stays on screen for more than a few minutes.
Cause: The Wi-Fi or the server is down.
Fix: Tell staff. If they say so, switch to the paper sheets for the rest of the shift. Staff will enter them later.

---

## 7. Getting help

**[SPEC]**
- Before you sign in, tap **Help** on the sign-in screen to read this guide. **Back to sign in** returns you.
- Once signed in, tap **Help** at the top of the screen to read the guide for your station.
- Tap a round **?** button on a screen for a short note about what is beside it. Tap **Close** to go back. Nothing you have typed is lost.
- The guides work without a connection. A picture this device has not shown before may be replaced by its description.
- **Help** is also where you choose light or dark colors, under **Colors on this device**. **Same as this device** follows the device's own setting. Turn on **Color-blind friendly colors** to see blue instead of green and orange instead of red. Both choices are kept on that device only.
- At the bottom of **Help**, **About** shows which release is running and links to the project's pages. If it says **This screen is older than the server**, reload the page.
- **Report a problem** in **About** opens a public page. Never write anything about a Family there.
- For anything the guides don't cover, ask the staff member on duty.

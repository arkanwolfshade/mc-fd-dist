# Getting started
**Version 2.1.1** · Food bank shift tracker · 2026-12-30 · For volunteers and staff

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps a volunteer follows and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. What the app does

**[SPEC]**
- The app replaces the two paper sheets: the front desk sheet and the distribution sheet.
- The front desk enters each Family's details one time. Distribution sees them immediately.
- The front desk can also enter Door Dash and Helping Hands Families. At the end of the shift, distribution enters the others.
- The app calculates the totals. You do not add up pages.

**[SPEC]**
These words have one meaning in all the guides:

| Word | Meaning |
|---|---|
| Card | The app's record of one Family for one day. Its number matches the card the Family holds |
| Station | A device signed in for the front desk or for distribution |
| Shift | One day of service. Each day has one shift |
| Admin | A staff member with an admin sign-in |
| Intake operator | The volunteer who types a Family's details at the intake device |

**[NOTE]**
A card number is good for one day only. The app never records a Family's name or address. For each Family entered at the front desk, it records the initials of the intake operator.

---

## 2. Open the app

**[SPEC]**
1. Tap the app's icon on the home screen or desktop.
2. If there is no icon, open the web address that an admin gave you.
3. To add an icon, use the browser's **Install** or **Add to Home Screen** option.

---

## 3. Sign in

**[SPEC]**
1. Type the username for your station.
2. Type the password.
3. Tap **Sign in**.

![The sign-in screen](../images/sign-in.png)

**[SPEC]**
- A station stays signed in for weeks, so you will not see this screen often.
- An admin sign-in lasts 12 hours.
- Do not share a station password outside the food bank. If someone does, tell an admin.

**[BUG] The app does not accept the username and password**
Symptom: A message says **Incorrect username or password**.
Cause: The username or the password has a typing error, or an admin changed the password.
Fix: Type both again. Capital letters matter in the password. If it fails again, ask an admin for the current password.

**[BUG] The app says the account is turned off**
Symptom: A message says **This account is turned off. Ask an admin.**
Cause: An admin turned off this sign-in.
Fix: Ask an admin to turn it on, or to give you a different sign-in.

**[BUG] The app says Too Many Requests**
Symptom: A message says **Too Many Requests** when you tap **Sign in**.
Cause: There were more than 10 tries to sign in within one minute. Tries from other devices on the same internet connection can count too.
Fix: Wait one minute. Then try again.

**[BUG] The sign-in screen appears during a shift**
Symptom: The station shows the sign-in screen, not the cards.
Cause: Someone tapped **Sign out**, an admin changed the password or turned off the account, or the sign-in expired.
Fix: Ask an admin for the current password. Sign in with the same username. The device keeps entries that were **waiting to send** and sends them after you sign in. It does not keep a card that you did not save, so type that card again.

---

## 4. Start the shift

**[SPEC]**
1. Tap **Open today's shift**. Only one station needs to do this.
2. Look at the other stations. The shift opens on them without a tap.

![Opening today's shift](../images/open-shift.png)

**[SPEC]**
- Each day has one shift, and only one shift can be open at a time.
- If an earlier shift is still open, the stations show a red message. Distribution must close that shift first. Then **Open today's shift** appears.

---

## 5. Find your way around

**[SPEC]**
- The station's name and the date are at the top left. **Connected** or **Offline** is beside them.
- The buttons at the top change the screen. Each station has its own screen, **Totals** and **Help**.
- **Sign out** is at the top right. Leave station devices signed in. Sign out only on a personal device.
- After an update, a screen that nobody is using loads the new version by itself. If a yellow message says **This screen is out of date**, finish what you are typing, then tap **Reload**.

---

## 6. If the connection stops

**[SPEC]**
- After about five seconds, a yellow message says **Connection lost**.
- Continue to work. The device keeps your entries and marks them **waiting to send**.
- When the connection returns, the device sends the entries in order. You do not need to do anything.
- Keep the window open while entries are waiting. If you close it, open the app again. The device kept the entries and sends them then.
- While the station is offline, it cannot show new entries from other stations.

![The front desk without a connection](../images/front-desk-offline.png)

**[SPEC]**
You need a connection to do these tasks:

- sign in or sign out
- open or close a shift
- remove a returned weight

**[BUG] The connection does not come back**
Symptom: **Connection lost** stays on the screen for more than a few minutes.
Cause: The Wi-Fi or the server is down.
Fix: Tell an admin. If the admin tells you to, use the paper sheets for the rest of the shift.

**[BUG] A message says an entry could not be saved**
Symptom: A red message names a card and says **could not be saved**, with a **Dismiss** button.
Cause: The server refused an entry that was waiting to send. For example, someone closed the shift first.
Fix: Write down what the message says. Check the card in the list, and enter it again if it is missing. Then tap **Dismiss**. If the shift is closed, tell an admin.

---

## 7. Get help

**[SPEC]**
- Before you sign in, tap **Help** on the sign-in screen to read this guide. Tap **Back to sign in** to return.
- After you sign in, tap **Help** at the top to read the guide for your station.
- Tap a round **?** button to read a short note about that part of the screen. Tap **Close** to return. The app keeps what you typed.
- You can read the guides without a connection. If a picture cannot load, you see its description.
- If the guides do not answer your question, ask an admin.

**[SPEC]**
**Help** also has these settings and links:

- **Colors on this device**: choose **Light**, **Dark** or **Same as this device**.
- **Color-blind friendly colors**: tap **On** to see blue in place of green, and orange in place of red.
- **About**, at the bottom: shows the release number. If it says **This screen is older than the server**, reload the page.
- **Report a problem**, in **About**: opens a public web page. Never write anything about a Family there.

**[NOTE]**
Each device keeps its own color choices.

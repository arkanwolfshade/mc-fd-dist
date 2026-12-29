# Admin guide
**Version 2.2.0** · Food bank shift tracker · 2026-12-28 · For food bank staff

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps staff follow and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. Your sign-in

**[SPEC]**
- Use your own admin sign-in. Do not share it. It lasts 12 hours.
- You can use all the screens: **Front desk**, **Distribution**, **Wall**, **Totals**, **Admin** and **Help**.
- One browser can hold one sign-in at a time. To use an admin and a station sign-in together, use two devices or two browsers.

**[NOTE]**
Volunteers share the station sign-ins, so the app records changes by station. It records your changes with your username.

---

## 2. Help staff sign in

**[SPEC]**
1. Check the username. It must match a name in **Accounts**.
2. If the account says **Turned off**, tap **Turn on**.
3. If nobody knows the password, tap **Change password**, type a new one, then tap **Save password**.
4. Sign in again on each device that uses the account. A new password signs out all of them.

**[SPEC]**
What the sign-in messages mean:

| Message | What to do |
|---|---|
| Incorrect username or password | Type both again. If it fails again, change the password |
| This account is turned off. Ask an admin. | Tap **Turn on** beside the account |
| Too Many Requests | Wait one minute. The limit is 10 tries in a minute |
| This needs a connection. Please try again when it returns. | Check the device's Wi-Fi |

---

## 3. Manage accounts

**[SPEC]**
To add an account:

1. Open **Admin** and find **Accounts**.
2. Type a username and a password. The password must have at least 10 characters. <!-- help:accounts -->
3. Choose a role: **Front desk**, **Distribution**, **Wall display** or **Admin**. You cannot change the role later. <!-- help:accounts -->
4. Tap **Add account**.

![Accounts](../images/admin-accounts.png)

**[SPEC]**
To change or stop an account:

- **Change password**: signs the account out on all its devices. <!-- help:accounts -->
- **Turn off**: signs the account out on all its devices and stops new sign-ins. Use it for a lost device. **Turn on** reverses it. <!-- help:accounts -->
- **Remove**: deletes an account that made no changes in the app. After an account makes a change, you see **Turn off** in its place. <!-- help:accounts -->
- You cannot turn off or remove your own account. <!-- help:accounts -->

**[SPEC]**
What the connection line means:

- **Connected: 2 devices** means that two devices have the app open with this account. The number updates about every 15 seconds.
- **Not connected** does not mean signed out. A device that is off can still be signed in when it starts again. <!-- help:accounts -->
- A device that sleeps or loses its Wi-Fi can show as connected for a while.

**[NOTE]**
Give each device its own account, for example **front-desk-1** and **front-desk-2**. Then you can turn off a lost device and leave the others signed in.

**[BUG] Someone outside the food bank knows a station password**
Symptom: A station password was shared, or a written copy is lost.
Cause: Many people use the station sign-ins.
Fix: Tap **Change password** for that account immediately. Then sign in again on the station's devices.

---

## 4. Run reports

**[SPEC]**
1. Open **Admin** and find **Shifts and reports**. It lists this month's shifts. <!-- help:reports -->
2. For a different period, choose the **From** and **To** dates, then tap **Show totals**. <!-- help:reports -->
3. Read the first line for the totals of all the shifts in that period. <!-- help:reports -->
4. To get a spreadsheet file, tap a **Download** button. The file covers the same dates. <!-- help:reports -->

![Shifts and reports](../images/admin-reports.png)

**[SPEC]**
Choose the download that you need:

| Download | What it contains |
|---|---|
| Daily recap | One row for each day, in the layout of the Daily Numbers Recap sheet |
| Shift totals | One row for each shift. The last column, `cards_deleted`, counts the deleted cards |
| Cards | One row for each card |
| Activity | One row for each change that someone made, with its date, time, username, code and details. Read section 7 for the codes |

**[SPEC]**
How to read the daily recap:

- Choose one month at a time. The **Month** at the top comes from the **From** date. The limit is 366 days.
- **Families** counts all the Families, with Door Dash and Helping Hands. It does not count Families who left without food, or deleted cards.
- **Bags** is TEFAP bags. **Senior** is senior boxes.
- **Total Weight** is the weight before returned food. **Returned** is the weight that came back.
- **Avg Weight** is the total weight divided by the number of Families.
- A day with no shift shows `x`. A day with an open shift is empty and is not in the **Total** row.

**[SPEC]**
How to read the cards file:

- To count Families, leave out the rows with the `status` value `deleted` or `left`.
- `cart_1`, `cart_2` and `cart_3` are the cart weights in pounds.
- `intake_initials` is the initials of the intake operator. Door Dash and Helping Hands cards that distribution entered have none.

**[NOTE]**
Spreadsheets made before 2026-11-11 use the old names `load_1` to `load_3` for the carts. The columns `extras_added` and `extras_note` ended on 2026-12-07.

---

## 5. Reopen a shift

**[SPEC]**
To reopen today's shift:

1. Open **Front desk** or **Distribution**.
2. Tap **Reopen shift**, then **Yes, reopen the shift**.
3. Make the correction.
4. Close the reopened shift when the correction is complete. It does not close by itself overnight. <!-- help:reports -->

![Reopening a closed shift](../images/admin-reopen.png)

**[SPEC]**
To reopen the shift of an earlier day:

1. If today's shift is open, wait until distribution closes it. <!-- help:reports -->
2. Open **Admin**. Find the earlier shift in **Shifts and reports** and tap **Reopen**. <!-- help:reports -->
3. Open **Distribution**. It shows that shift under a red message.
4. Make the correction, then tap **Close shift**.
5. The stations go back to today. If today has no shift yet, they can now open it.

**[NOTE]**
Only one shift can be open at a time. While an earlier shift is open, nobody can open or reopen today's shift.

**[NOTE]**
On an earlier shift, **Front desk** shows only a red message, not the cards. You cannot change a card number or intake initials on that shift.

---

## 6. Correct a card

**[SPEC]**
The shift must be open. If it is closed, do section 5 first. Then find the card's status:

- **Waiting**: on **Front desk**, tap **Correct details**. You can also change the card number and the initials.
- **Called back** or **Confirmed**: on **Distribution**, tap **Correct details**.
- **Distributed**: on **Distribution**, tap **Correct details**, or **Undo** if only a weight is wrong. The card goes back to **Confirmed**. Check the weights, then tap **Mark distributed** again.
- **Left without food**: on **Distribution**, tap **Undo**. The card returns to **Waiting**.
- **Door Dash or Helping Hands, entered on Distribution**: delete the card and enter the Family again. If the front desk entered it, correct it like any other card. It can change to or from Door Dash or Helping Hands only before the Family is served.

**[SPEC]**
To delete a card that is a mistake, such as a duplicate:

1. Find the card on **Front desk**. For a partner Family that distribution entered, open **End of shift: Door Dash and Helping Hands** on **Distribution**.
2. Tap **Delete**, then **Yes, delete**. You cannot undo this.

![Deleting a card](../images/admin-delete-card.png)

**[SPEC]**
- You need a connection to delete a card.
- A deleted card stays in the list with a line through it. The app does not count it and does not use its number again.
- If a Family left before distribution served them, do not delete the card. Record **Left without food** from **Close shift** on **Distribution**.

---

## 7. Read Recent activity

**[SPEC]**
**Recent activity** shows the newest 200 changes. To get every change of a day, go to **Shifts and reports**, choose that day in **From** and **To**, then tap **Download activity**. <!-- help:activity -->

Each line has four parts: <!-- help:activity -->

- the date and time <!-- help:activity -->
- the username that made the change. `automatic` means that the app closed the shift overnight <!-- help:activity -->
- a code for the change, such as `card.update` <!-- help:activity -->
- the details, such as the card number <!-- help:activity -->

![Recent activity](../images/admin-activity.png)

| Code | What happened |
|---|---|
| `shift.open`, `shift.close`, `shift.reopen` | Someone opened, closed or reopened a shift |
| `card.create` | Someone saved a new card |
| `card.update` | Someone changed a card or moved it to a new status |
| `card.delete` | An admin deleted a card. The details show what the card held |
| `returned.create`, `returned.delete` | Someone added or removed a returned weight |
| `account.create`, `account.delete` | An admin added or removed an account |
| `account.password` | An admin changed a password. The password is not shown |
| `account.disable`, `account.enable` | An admin turned an account off or on |

**[SPEC]**
In the details of `card.update`, `status` shows the step:

| Value | Status on the screen |
|---|---|
| `entered` | Waiting |
| `called` | Called back |
| `confirmed` | Confirmed |
| `distributed` | Distributed |
| `left` | Left without food |

**[NOTE]**
A station's username does not tell you which person made the change. The list does not show sign-ins or downloads.

---

## 8. Look after the wall display

**[SPEC]**
- To see what the wall shows, tap **Wall** at the top. It opens in a new browser tab. Tap **Close** in the bottom left corner to return.
- The wall display stays signed in for 90 days. Then sign it in again with a keyboard.
- To sign it out, tap **Sign out** in its bottom left corner, then **Yes, sign out**.
- If it says **Could not sign out. Try again.**, it is still signed in.

**[NOTE]**
The wall display never changes a card, so its account shows **Remove**, not **Turn off**. **Remove** also signs the display out.

---

## 9. Fix a problem

**[BUG] The app is down during a shift**
Symptom: The app does not open, or **Connection lost** stays for more than a few minutes.
Cause: The Wi-Fi or the server is down.
Fix: Tell the stations to use the paper sheets. Tell the person who looks after the app. When the app works again, enter the paper records, then close the shift.

**[BUG] A shift is still open**
Symptom: A message says that the shift of a named day **is still open. Close it before reopening another.**
Cause: Only one shift can be open at a time.
Fix: If the open shift is today's, wait until it is finished. Then read section 5. If it is an earlier shift, close it first.

**[BUG] A shift does not close**
Symptom: A message says that a card **is still waiting**.
Cause: Each card must be distributed, left without food or deleted before the shift can close.
Fix: Open **Distribution** and tap **Close shift**. Resolve each card in the red list.

**[BUG] You cannot use a username**
Symptom: A message says **Account already exists**.
Cause: An account has that name. Capital letters do not make a name different.
Fix: Use a different name, or turn on the old account.

**[BUG] The Accounts list disappears**
Symptom: A message says **Another account has signed in on this browser**.
Cause: Someone signed in with a different account in another tab of the same browser.
Fix: Sign out, then sign in as an admin again.

**[BUG] The app does not accept a value**
Symptom: A message says **Check what you entered, then try again**, or names the box and what it accepts.
Cause: A box holds a value that the app cannot use. For example, a date is empty or a Family has 0 people.
Fix: Check each box, then try again.

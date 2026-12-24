# Admin guide
**Version 1.13.0** · Food bank shift tracker · 2026-12-24 · For food bank staff

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps staff follow and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. Staff sign-in

**[SPEC]**
- Each staff member has their own admin sign-in. It lasts 12 hours.
- Admins can use every screen: **Front desk**, **Distribution**, **Totals**, **Admin** and **Help**.

**[NOTE]**
Station sign-ins are shared, so the app records changes by station, not by person. Admin changes are recorded by name.

---

## 2. Shifts and reports

**[SPEC]**
- Open **Admin**. The shifts of this month so far are listed at once. To see another period, choose the **From** and **To** dates, then tap **Show totals**. <!-- help:reports -->
- The first line gives the totals for every shift in that range. <!-- help:reports -->
- Each shift is listed with its families and net weight. <!-- help:reports -->
- **Reopen** a closed shift to correct it, then **Close** it again. Only one shift can be open at a time, so close today's first. A shift with a card still waiting can't close. <!-- help:reports -->
- A closed shift can also be reopened from where it is shown: on **Front desk** or **Distribution**, under **This shift is closed**, tap **Reopen shift** and confirm. <!-- help:reports -->

![Shifts and reports](../images/admin-reports.png)

**[SPEC]**
- **Download daily recap (CSV)**: laid out like the Daily Numbers Recap sheet, one row for each day from **From** to **To**, then a **Total** row. A range can cover up to 366 days.
  - **Families** counts everyone served, including Door Dash and Helping Hands. Families who left without food are not counted, and neither are deleted cards.
  - **Bags** is TEFAP bags. **Senior** is senior boxes.
  - **Total Weight** is before returned food is taken off. **Returned** is the weight sent back. **Avg Weight** is Total Weight per Family.
  - A day with no shift shows `x`. A shift that is still open leaves its day blank, and is not in the Total row.
  - The **Month** at the top is the month of the **From** date, so choose one month at a time.
- **Download shift totals (CSV)**: one row per shift, for a spreadsheet. The last column, `cards_deleted`, counts the cards staff deleted.
- **Download cards (CSV)**: one row per card, including Door Dash and Helping Hands Families and deleted cards, whose `status` is `deleted`. Leave those rows out when adding up Families, and rows whose `status` is `left`, for Families who left without food. Among its columns:
  - `cart_1`, `cart_2`, `cart_3`: the weight of each cart, in pounds;
  - `intake_initials`: the initials of the intake operator who typed in the details. Door Dash and Helping Hands cards have none.

**[NOTE]**
The cart columns were called `load_1` to `load_3` before 2026-11-11. A spreadsheet built on the old names needs updating. The `extras_added` and `extras_note` columns were removed on 2026-12-07, when extras stopped being recorded.

**[NOTE]**
A reopened shift does not close by itself overnight. Remember to close it once the correction is made. <!-- help:reports -->

---

## 3. Correcting cards

**[SPEC]**
- **Delete** a card entered by mistake, such as a duplicate or a typo. It appears on each card in the **Front desk** list, and on **Distribution** in the closing warning and on each Family under **End of shift: Door Dash and Helping Hands**.
- Deleting asks for confirmation, needs a connection, and only works while the shift is open.
- Every station keeps the card, struck out and marked **Deleted**, so no one wonders where its number went. It has no buttons, it is not counted, and its number is not given to another Family. **Recent activity** keeps a record of what it held.
- For a Family who left before being served, record **Left without food** from the closing warning on **Distribution** instead. That keeps the card and counts the Family separately.

**[NOTE]**
Deleting cannot be undone. When in doubt, record the Family as left without food, which can be undone.

---

## 4. Accounts

**[SPEC]**
- **Add account** to make a new sign-in: type a username and a password of at least 10 characters, choose its role (**Front desk**, **Distribution**, **Wall display** or **Admin**), then tap **Add account**. On a new installation, the first admin sets up the station sign-ins and the wall display this way. <!-- help:accounts -->
- **Change password** for any account. This signs it out on every device. <!-- help:accounts -->
- **Turn off** an account that has been used, such as the sign-in of a lost tablet. It is signed out on every device at once, and it can't sign in until you tap **Turn on**. Its name stays in **Recent activity**. <!-- help:accounts -->
- **Remove** an account that was added by mistake and never used. You cannot turn off or remove yourself. <!-- help:accounts -->
- Each account shows how many devices have the app open on it now, such as **Connected: 2 devices**. The dot beside it is filled when a device is connected and hollow when none is. It updates about every 15 seconds.
- **Not connected** does not mean signed out. <!-- help:accounts -->
- A tablet that is off is still signed in when it is turned on again. For a lost tablet, use **Turn off**, even if it shows **Not connected**.
- A tablet that is asleep or has lost Wi-Fi may show as connected for a while.

![Accounts](../images/admin-accounts.png)

**[SPEC]**
- The wall display stays signed in for 90 days, then shows the sign-in screen. Sign it in again with a keyboard and its password.
- To sign it out, for example before the device is used for something else, tap the small **Sign out** in its bottom left corner, then **Yes, sign out**. If it says **Could not sign out. Try again.**, it is still signed in.
- To see what the wall shows, tap **Wall** at the top. It opens in a new browser tab. Tap the small **Close** in its bottom left corner when you are done. This signs nothing out, and it changes nothing on the real wall.
- A wall display's account shows **Remove**, not **Turn off**, because it never changes anything. Removing it signs the display out.

**[NOTE]**
Stations can share one sign-in, or each tablet can have its own, such as **front-desk-1** and **front-desk-2**. With one each, a lost tablet is turned off without signing out the others.

**[BUG] A station password may have been shared outside the food bank**
Symptom: Someone outside the food bank knows a station password.
Cause: The password was written down or passed on.
Fix: Change that station's password at once, then sign the station devices in again with the new password.

---

## 5. Recent activity

**[SPEC]**
- **Recent activity** lists recent changes: which station or admin made them, and when. <!-- help:activity -->

![Recent activity](../images/admin-activity.png)

---

## 6. When things go wrong

**[SPEC]**
- If the app is down for more than a few minutes during a shift, switch to the paper sheets.
- After the shift, enter the paper records in the app, then close the shift.
- Tell the person who looks after the app.

# Front desk guide
**Version 2.5.0** · Food bank shift tracker · 2026-12-30 · For front desk volunteers

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps a volunteer follows and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. Your screen

**[SPEC]**
- The **New card** form is on the left.
- The list of today's cards is on the right. The newest card is at the top.
- On a small screen, the list is below the form.

![The front desk screen](../images/front-desk.png)

---

## 2. Enter a Family

**[SPEC]**
1. **Intake operator**: tap the initials of the volunteer who typed the Family's details at the intake device. If you do not see them, type 2 to 4 letters in **New initials**. <!-- help:info-from -->
2. **# in Family**: type the number of people in the Family.
3. **Location or transport**: tap one. If you tap **Other**, describe it in **Note for distribution**. For a partner Family, tap **Door Dash** or **Helping Hands**. Door Dash Families get no Senior Box, so that button is off.
4. **Senior Box**: tap it if the Family gets one. <!-- help:boxes -->
5. **Cheese**: tap it if the Family gets it. Cheese comes only with a Senior Box, so tap **Senior Box** first. <!-- help:boxes -->
6. **Note for distribution**: type anything else that distribution must know. Never type a name.
7. Tap **Save card**.
8. Read the green message below the button. It shows the card number, for example **Saved: give the Family card 18**.
9. Give the Family the card with that number.

![A card being entered](../images/front-desk-new-card.png)

**[SPEC]**
- Do not enter the Family's initials. The initials stay for the next card, so tap different initials when the operator changes. <!-- help:info-from -->
- To remove a Senior Box or Cheese, tap the button again. <!-- help:boxes -->
- The server gives each card its number when you save it. Two front desks never get the same number. <!-- help:card-number -->
- If the station is offline, take the next card from the stack and type its number in **Card #**. <!-- help:card-number -->
- Give the Family a card only after you save their details.
- The form clears when you tap **Save card**. You can start the next Family immediately.
- The wall display shows one line of the note, so put the most important words first.

**[SPEC]**
The app calculates the TEFAP bags from the size of the Family:

| People in Family | TEFAP bags |
|---|---|
| 1 to 4 | 1 |
| 5 to 8 | 2 |
| 9 or more | 3 |

**[NOTE]**
The app records only the initials of the intake operator, never the name. The front desk and distribution see them on the card after the word **Intake:**.

---

## 3. Call a Family back

**[SPEC]**
1. When it is the Family's turn, find their card in the list.
2. Tap **Call back**. The card goes to the distribution queue immediately.
3. If you tapped the wrong card, tap **Undo call back**.

![Cards called back](../images/front-desk-cards.png)

**[SPEC]**
Each card shows its status as a colored label:

| Status | Meaning |
|---|---|
| Waiting | Red, with a clock. You saved the card. You did not call the Family back yet |
| Called back | Yellow, with a bell. You called the Family back. Distribution did not confirm the card yet |
| Confirmed | Blue, with a box. Distribution checked the card and is packing the food |
| Distributed | Green, with a check mark. The Family has their food |
| Left without food | Gray, with an arrow. The Family left before distribution served them |
| Deleted | Gray, with a trash can. An admin deleted the card because it was a mistake. The app does not count it |

**[SPEC]**
Each card also shows the intake operator's initials and the login that saved the card, for example **Intake: AB · desk-1**. Each login has its own color, which is the same on every computer. With more than six logins, some share a color, so read the name.

**[SPEC]**
If the card has a note, the list shows its first words after the word **Note:**. To read all of a long note, tap **Correct details** while the card is **Waiting**. After you call the Family back, ask distribution.

**[NOTE]**
A solid red label with a warning sign is a problem, such as **Card 14 is taken**. If **Color-blind friendly colors** is on, Waiting is orange, Confirmed is purple and Distributed is blue.

---

## 4. Correct a card

**[SPEC]**
Before you call the Family back:

1. Tap **Correct details** on the card.
2. Change the details. You can also change the card number and the initials.
3. Tap **Save correction**.

**[SPEC]**
After you call the Family back, distribution corrects the card. Distribution cannot change the card number or the initials. To correct those:

1. If the card is **Confirmed**, ask distribution to tap **Undo confirm**.
2. Tap **Undo call back**.
3. Tap **Correct details**, make the change, then tap **Save correction**.
4. Tap **Call back** again.

**[SPEC]**
- If you entered a card by mistake, ask an admin to delete it.
- If distribution corrects a card, your list changes too.

---

## 5. Work without a connection

**[SPEC]**
1. Take the next card from the stack.
2. Type its number in **Card #**. This box appears when the station is offline.
3. Enter the other details, then tap **Save card**.
4. Give the Family that card.

**[SPEC]**
- The card shows **waiting to send** until the connection returns. You cannot call the Family back before then.
- Read section 6 of **Getting started** for more about a lost connection.

---

## 6. See the totals

**[SPEC]**
- Tap **Totals** at the top. The totals change as stations save cards.
- Door Dash and Helping Hands Families are in the totals. Those that distribution enters at the end of the shift are not in your list.

---

## 7. Fix a problem

**[BUG] The app asks for the intake operator's initials**
Symptom: A message says **Choose the intake operator's initials.**
Cause: You chose no initials, or you typed initials that are not 2 to 4 letters.
Fix: Tap or type the initials. Then tap **Save card** again.

**[BUG] The app asks for the location or transport**
Symptom: A message says **Choose the Family's location or transport.**
Cause: You did not tap a location or transport.
Fix: Tap one. Then tap **Save card** again.

**[BUG] The app asks you to describe the location or transport**
Symptom: A message says **Describe the Family's location or transport in Note for distribution**.
Cause: You tapped **Other**, but the note is empty.
Fix: Type where the Family is, or how they came. Then tap **Save card** again.

**[BUG] The app asks for a number from the stack**
Symptom: The form says **Offline: type the number from the card stack below.**
Cause: The station is offline, so the server cannot give the card a number.
Fix: Do the steps in section 5.

**[BUG] The card is saved, but it has no number**
Symptom: The green message says **Saved, but no number yet**.
Cause: The connection stopped before the server answered. The device kept the card and will send it again.
Fix: Wait. Do not give the Family a card yet. The number appears in the list when the card reaches the server. If it does not appear, tell an admin.

**[BUG] A card says its number is taken**
Symptom: A card in the list says **Card 14 is taken** and has a **Get a new number** button.
Cause: You typed this number while the station was offline. Another station used the number first.
Fix: Tap **Get a new number**. The app keeps the Family's details. Take back the old card and give the Family the card with the new number.

**[BUG] The number is already in use**
Symptom: A red message says the card was not saved because the number is already in use. The details return to the form.
Cause: A card with that number is already in today's shift. Door Dash and Helping Hands cards use the same numbers.
Fix: Clear **Card #** and tap **Save card** again. The server gives the next number.

**[BUG] A message says to review a card**
Symptom: A red message says a card **was changed at another station. Please review it.**
Cause: You and another station changed the same card at the same time. The app kept the other change, not yours.
Fix: Look at the card. If it still needs your change, make the change again.

**[BUG] A red message appears in place of the form**
Symptom: The message says that the shift of an earlier day is still open.
Cause: That shift has a Family still waiting, or an admin reopened it. Today's Families must not go into it.
Fix: Ask distribution to finish and close that shift. Then tap **Open today's shift**.

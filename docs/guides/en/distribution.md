# Distribution guide
**Version 2.3.0** · Food bank shift tracker · 2026-12-28 · For distribution volunteers

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps a volunteer follows and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. Your screen

**[SPEC]**
- **Queue**: the Families that the front desk called back. The Family at the top has waited the longest. If the front desk undoes a call and calls again, that Family goes to the bottom.
- **Distributed**: the Families that you served today, with the weight of their food and the first words of the note.
- **Returned items**: the weight of food that comes back.
- **End of shift: Door Dash and Helping Hands**: the form for partner Families. Tap the heading to open it.
- **Finish**: the button that closes the shift.

![The distribution screen](../images/distribution.png)

**[SPEC]**
Each card in the queue shows:

- the card number, in yellow
- a colored label: **Called back** is yellow with a bell, and **Confirmed** is blue with a box
- the size of the Family and their location or transport
- **Intake:** and the initials of the volunteer who typed the details
- **Give**: the TEFAP bags, and any Senior Box, Cheese or **Extra meat, deli or bakery**
- the note from the front desk, if there is one

**[NOTE]**
The front desk enters these Families, and some of them are Door Dash or Helping Hands. You enter only the Door Dash and Helping Hands Families that the front desk did not enter.

---

## 2. Serve a Family

**[SPEC]**
1. Compare the card number and the details with the front desk's call.
2. Tap **Confirm card**. The front desk sees that you confirmed it.
3. Pack what the **Give** line lists. <!-- help:serving -->
4. Weigh each cart that the card shows. <!-- help:serving -->
5. Enter the weight of each cart, for example in **Cart 1 (lb)**. Each weight must be more than 0. <!-- help:serving -->
6. Tap **Mark distributed**. <!-- help:serving -->

![Weights entered for a Family](../images/distribution-weights.png)

**[SPEC]**
The size of the Family sets the number of carts:

| People in Family | Carts |
|---|---|
| 1 to 7 | 1 |
| 8 to 11 | 2 |
| 12 or more | 3 |

**[SPEC]**
- **Extra meat, deli or bakery** is a reminder. Pack it, but do not record it. <!-- help:serving -->
- The app adds the cart weights and moves the Family to **Distributed**.
- To go back one step, tap **Undo confirm** on the card, or **Undo** in the **Distributed** list.

![Families served today](../images/distribution-done.png)

---

## 3. Correct a card

**[SPEC]**
1. Tap **Correct details** on the card.
2. Change the size of the Family, the location or transport, the boxes or the note.
3. Tap **Save correction**. The app calculates the TEFAP bags and carts again.

![Correcting a card](../images/distribution-correct.png)

**[SPEC]**
- If the Family is in the **Distributed** list, tap **Correct details** there. After you save, the card goes back to the **Queue** as **Confirmed**. Check the weights, then tap **Mark distributed** again.
- The app never changes a weight when you correct the size. If the Family now gets fewer carts, the card still shows each weight that you entered. Clear a weight only if it is wrong.
- If only a weight is wrong, tap **Undo**. Correct the weight, then tap **Mark distributed** again.
- If another station moves the card before you save, your correction stays open and a message tells you. Tap **Save correction** to keep your change, or **Close without saving**.
- Only the front desk can correct the card number or the initials. Ask them to do it.
- If the card is a mistake, ask an admin to delete it.

---

## 4. Record returned items

**[SPEC]**
1. Weigh the food that came back.
2. Type the weight in **Returned items**. It must be more than 0.
3. Tap **Add returned weight**.
4. If you made a mistake, tap **Remove** beside the weight. Then enter it again.

![A returned weight](../images/distribution-returned.png)

**[NOTE]**
Returned weight belongs to the shift. It does not belong to a card.

---

## 5. Enter Door Dash and Helping Hands Families

**[SPEC]**
Do these steps at the end of the shift, for one Family at a time:

1. Tap **End of shift: Door Dash and Helping Hands** to open the form.
2. Read **Entered at the front desk**, if you see it. Do not enter those Families again. Serve them from the queue, like any other Family.
3. Tap **Door Dash** or **Helping Hands**.
4. **Card #**: leave it empty. The server gives the next number. If the station is offline, take the next card from the stack and type its number.
5. **# in Family**: type the number of people.
6. Tap **Senior Box** and **Cheese** if the Family gets them. Door Dash Families get neither, so those buttons are off.
7. Enter the weight of each cart that the form shows.
8. Tap **Add partner Family**.

![Door Dash and Helping Hands Families](../images/distribution-last-cards.png)

**[SPEC]**
- The app saves each partner Family that you enter here as distributed. They do not go into the queue.
- You cannot correct a partner Family that you entered here. Ask an admin to delete the card. Then enter the Family again, and change the number on their card to match.

---

## 6. Close the shift

**[SPEC]**
1. Check that you entered all the Door Dash and Helping Hands Families.
2. Tap **Close shift** in **Finish**. <!-- help:closing -->
3. If a red message lists cards, resolve each one. The shift cannot close while a card waits. <!-- help:closing -->
4. When the list is empty, tap **Yes, close the shift**. <!-- help:closing -->

![Closing the shift](../images/close-shift.png)

**[SPEC]**
To resolve a card in the red list:

- **You served the Family**: tap **Keep it open** and finish their card in the queue. <!-- help:closing -->
- **You served the Family, but the card says Waiting**: ask the front desk to tap **Call back**. Then finish the card.
- **The Family left**: tap **Left without food**, then **Yes, left without food**. <!-- help:closing -->
- **The card is a mistake**: ask an admin to delete it. <!-- help:closing -->

**[SPEC]**
- After you close the shift, all the stations show the final totals. Only an admin can reopen it. <!-- help:closing -->
- A shift left open closes by itself overnight, but not if a card still waits. <!-- help:closing -->
- If you recorded **Left without food** by mistake, tap **Undo** on that card in the **Distributed** list. Then ask the front desk to call the Family back again.

![A closed shift](../images/shift-closed.png)

---

## 7. See the totals

**[SPEC]**
Tap **Totals** at the top.

![Shift totals](../images/totals.png)

| Total | What it counts |
|---|---|
| Total # of families | All front desk, Door Dash and Helping Hands cards. A card counts before you serve the Family |
| Left without food | Families who left before you served them. They are not in the total of families |
| Deleted cards | Cards that an admin deleted. They are in no other total |
| Total weight | The weight of all the carts |
| Total return weight | The weight of all the returned items |
| Net weight | Total weight minus total return weight |
| Total # of TEFAP bags, senior boxes and cheese | What the counted Families get |

---

## 8. Use the wall display

**[SPEC]**
- The wall display shows the same queue in large type. **Confirmed** lists the Families you are packing for. **Called back** lists the Families you did not confirm yet.
- Each line shows the card number, people, carts, TEFAP bags and boxes. Under them, one line shows the location or transport, such as **East** or **Around corner**, then the note. For a Door Dash or Helping Hands Family, that line starts with **Door Dash** or **Helping Hands**. If the front desk chose **Other**, only the note shows.
- **See device** means that the note is longer. Read all of it on the distribution device.
- If the queue is longer than the screen, the last line shows how many more Families wait.
- Use the distribution device to make changes and to see weights.
- Leave the wall display signed in.

![The wall display](../images/wall-display.png)

---

## 9. Fix a problem

**[BUG] The app does not mark a Family distributed**
Symptom: A red message names a cart, for example **Weigh cart 2, then mark the Family distributed**.
Cause: That cart has no weight, or its weight is 0.
Fix: Weigh the cart and enter its weight. Then tap **Mark distributed** again.

![The message when a cart has no weight](../images/distribution-no-weight.png)

**[BUG] A partner Family is not saved because the number is in use**
Symptom: A red message says **That card number is already in use**.
Cause: A card with that number is already in today's shift.
Fix: Clear **Card #** and tap **Add partner Family** again. The server gives the next number. Write that number on the Family's card.

**[BUG] A partner Family's card says its number is taken**
Symptom: The list shows, for example, **Card 40 is taken** and a **Get a new number** button.
Cause: You typed this number while the station was offline. Another station used the number first.
Fix: Tap **Get a new number**. Change the number on the Family's card to match.

**[BUG] A message says to review a card**
Symptom: A red message says a card **was changed at another station. Please review it.**
Cause: You and another station changed the same card at the same time. The app kept the other change, not yours.
Fix: Look at the card. If it still needs your change, make the change again.

**[BUG] The shift of an earlier day is still open**
Symptom: A red message names an earlier day, and nobody can open today's shift.
Cause: A card in that shift still waits, or an admin reopened the shift.
Fix: Finish the cards in the queue, then tap **Close shift**. If a card in the red list says **Waiting** and you served the Family, tap **Call back** beside it and finish it in the queue. When the list is empty, tap **Yes, close the shift**. Then tap **Open today's shift**.

**[BUG] The shift is closed, but something is wrong**
Symptom: The screen says **This shift is closed**, and you cannot change anything.
Cause: Someone closed the shift.
Fix: Ask an admin to reopen it. Make the correction, then close the shift again.

**[BUG] The wall display says Not connected**
Symptom: The wall display says **Not connected** and does not show the queue.
Cause: It lost its connection. It hides the queue because the queue can be out of date.
Fix: Use the distribution device. If the queue does not come back, tell an admin.

**[BUG] The wall display shows the wrong screen**
Symptom: It asks **Sign this display out?**, or it shows the sign-in screen.
Cause: Someone tapped **Sign out** in the corner, or the sign-in expired.
Fix: For the question, tap **Cancel**, or wait 10 seconds. For the sign-in screen, tell an admin.

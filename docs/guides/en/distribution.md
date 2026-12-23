# Distribution guide
**Version 1.18.0** · Food bank shift tracker · 2026-12-23 · For distribution volunteers

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps a volunteer follows and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. Your screen

**[SPEC]**
- **Queue**: Families called back by the front desk, with their details and any note from the front desk. They are listed in the order they were called, so the family at the top has been waiting longest. A family whose call is undone and called again goes to the bottom.
- Each card leads with the Family's yellow ticket number, then the Family size and details, **Intake:** with the initials of the intake operator who typed in the details, then a **Give** line listing the TEFAP bags, Senior Box and Cheese to hand over. For a Family of 6, 7, 9 to 11, or 13 or more, it also says **Extra meat, deli or bakery**.
- **Distributed**: Families served today, with the weight they received.
- **Returned items**, **End of shift: Door Dash and Helping Hands** and **Finish** are beside the queue on a wide screen, or below it on a smaller one. **End of shift** starts closed: tap its heading to open it.

![The distribution screen](../images/distribution.png)

**[SPEC]**
- If the distribution room has a wall display, it shows the same queue in large type. **Confirmed** lists the Families being packed and **Called back** lists the Families not yet confirmed, each with the yellow ticket number, the Family size, the carts, the TEFAP bags, any Senior Box or Cheese and the front desk's note, in the order they were called. The note gets one line; **See tablet** means there is more of it.
- It shows no initials or weights. Use the tablet for those, and to change anything.
- When the list is longer than the screen, the last line says how many more are waiting. The Families who have waited longest are always shown.
- If the screen says **Not connected**, the queue is hidden on purpose, because it may be out of date. Use the tablet until the queue comes back, and tell the maintainer if it stays.
- Leave the wall display signed in. It has a small **Sign out** in its bottom left corner, which asks **Sign this display out?** first. If it was tapped by mistake, tap **Cancel**, or leave it: the question goes away after 10 seconds.
- If the wall display shows the sign-in screen, tell staff. Signing it in again needs a keyboard and its password.

**[NOTE]**
You never type a walk-in Family's details. They arrive from the front desk. Only Door Dash and Helping Hands Families are entered here, at the end of the shift.

---

## 2. Serving a Family

**[SPEC]**
1. When the front desk calls a card back, check its number and details against the call, then tap **Confirm card** with its number, for example **Confirm card 16**. The front desk sees the card confirmed.
2. Pack what the **Give** line lists. If it says **Extra meat, deli or bakery**, add those too. There is nothing to tick for them. <!-- help:serving -->
3. Enter the weight of each cart: **Cart 1 (lb)**, and **Cart 2 (lb)** and **Cart 3 (lb)** if shown. Every cart needs a weight above 0 before the Family can be marked distributed. The card shows the carts this Family gets, by its size. They are added up for you. <!-- help:serving -->
4. Tap **Mark distributed**.

A note from the front desk, if there is one, appears in yellow under the card's details.

![Weights entered for a Family](../images/distribution-weights.png)

**[SPEC]**
- The number of carts follows the Family size:

| People in Family | Carts |
|---|---|
| 1 to 7 | 1 |
| 8 to 11 | 2 |
| 12 or more | 3 |

**[SPEC]**
- The Family moves to **Distributed**, with their total weight.
- Tapped by mistake? **Undo confirm** takes a confirmed card back. **Undo** on a distributed card takes it back to confirmed.

![Families served today](../images/distribution-done.png)

**[BUG] A red message appears instead of marking the Family distributed**
Symptom: A red message names the carts to weigh, for example **Weigh cart 2, then mark the Family distributed**.
Cause: A cart shown has no weight, or a weight of 0. Every cart must be weighed before a Family is distributed.
Fix: Weigh the cart, enter its weight, then tap **Mark distributed** again. There is no way past it: red means something must be done first.

![The message when a cart has no weight](../images/distribution-no-weight.png)

---

## 3. Correcting a card

**[SPEC]**
- If the Family size, location or transport, Senior Box, Cheese or the note for distribution is wrong, tap **Correct details**.
- Make the change, then tap **Save correction**.
- The card number and the intake operator's initials can be corrected only at the front desk, before they call the Family back.
- TEFAP bags and carts are worked out again. The front desk sees the change straight away.

![Correcting a card](../images/distribution-correct.png)

---

## 4. A Family who leaves without food

**[SPEC]**
- It is recorded when closing the shift, not during it. Closing lists every card not yet distributed: for a Family who left, tap **Left without food**, then **Yes, left without food**.
- The card leaves the queue and moves to the **Distributed** list, marked **Left without food**.
- The Family is not counted as served. Totals show them on their own line, **Left without food**.
- Recorded by mistake? Tap **Undo** on that card. It goes back to the front desk, which taps **Call back** again when the Family is ready.

**[NOTE]**
Only distribution and staff can record this. A card entered by mistake, such as a duplicate, is different: ask staff to delete it. A deleted card leaves the queue and stays in the **Distributed** list, struck out and marked **Deleted**. It is not counted, its number is not given to another Family, and it can't be changed.

---

## 5. Returned items

**[SPEC]**
- When items come back, enter their weight under **Returned items** and tap **Add returned weight**. The weight must be above 0.
- Each weight is separate. Returned items are not tied to any card.
- Entered by mistake? Tap **Remove** next to it.

![A returned weight](../images/distribution-returned.png)

---

## 6. End of shift: Door Dash and Helping Hands

**[SPEC]**
- At the end of the shift, tap **End of shift: Door Dash and Helping Hands** to open it, then enter each Door Dash and Helping Hands Family there, one at a time.
- For each Family:
  1. Tap **Door Dash** or **Helping Hands**.
  2. **Card #**: leave it blank and the server gives the next card number. Type a number only to use a different one. While the station is offline, a number must be typed. Partner Families use the same card stack as the front desk.
  3. **# in Family**: how many people. TEFAP bags are worked out for you.
  4. Tap **Senior Box**, and **Cheese**, if they apply. A Door Dash Family gets neither, so the **Senior Box** button is off while **Door Dash** is chosen.
  5. Enter the weight of each cart shown.
  6. Tap **Add partner Family**. The Family is listed with the number the server gave it.
- Each Family is saved as distributed and listed below the form. They never go into the queue.
- Saved with a mistake, such as a wrong weight or Family size? Ask staff to delete the card, then enter the Family again. It gets a new number, so change the number on the Family's card to match.

![Door Dash and Helping Hands Families](../images/distribution-last-cards.png)

**[NOTE]**
Door Dash and Helping Hands Families do not pass the intake computers, so their cards have no **Intake** initials.

**[BUG] A partner Family was not saved because its number is already in use**
Symptom: A red message says the number is already in use.
Cause: That card number was already entered today, at the front desk or here.
Fix: Check the number on the Family's card, type the right one in **Card #**, then **Add partner Family** again.

**[BUG] A partner Family's card says its number is taken**
Symptom: The list under **End of shift: Door Dash and Helping Hands** shows **Card 40 is taken** with a **Get a new number** button.
Cause: The card was entered while the station was offline, and its number was given to another card before it was sent.
Fix: Tap **Get a new number**. The Family's details are kept and the card gets the next number. Change the number on the Family's card to match.

---

## 7. Totals

**[SPEC]**
- Tap **Totals** at the top to see the shift totals.

| Total | How it is worked out |
|---|---|
| Total # of families | Cards entered at the front desk, plus Door Dash and Helping Hands Families. Families who left without food are not included |
| Left without food | Cards recorded as leaving without food |
| Deleted cards | Cards staff deleted as mistakes. They are in no other total |
| Total weight | Cart weights of every Family, with Door Dash and Helping Hands shown on their own line |
| Total return weight | All returned weights |
| Net weight | Total weight minus return weight |
| Total # of TEFAP bags, senior boxes and cheese | Counted from the same cards as **Total # of families**, so a card counts even before it is distributed |

![Shift totals](../images/totals.png)

**[NOTE]**
A card entered at the front desk counts as a Family even before it is distributed. By the end of the shift, every card should be either distributed or recorded as left without food.

---

## 8. Closing the shift

**[SPEC]**
- When the last Family is served and every Door Dash and Helping Hands Family is entered, tap **Close shift** under **Finish**. <!-- help:closing -->
- The shift can't close while a card is still waiting. A red message lists each one. Resolve them all first: <!-- help:closing -->
  - the Family was served: go back to the queue and finish their card; <!-- help:closing -->
  - the Family was served, but their card is marked **Waiting**: ask the front desk to tap **Call back**, then finish it in the queue;
  - the Family left: tap **Left without food**; <!-- help:closing -->
  - the card was entered by mistake: staff can **Delete** it. <!-- help:closing -->
- When none is left, tap **Yes, close the shift**. <!-- help:closing -->
- Both stations lock and show the final totals. <!-- help:closing -->
- Only staff can reopen a closed shift. <!-- help:closing -->
- A shift left open closes by itself overnight, unless a card is still waiting. Then the next morning both stations show it in red until it is finished and closed. <!-- help:closing -->

![Closing the shift](../images/close-shift.png)

![A closed shift, as both stations see it](../images/shift-closed.png)

**[BUG] Yesterday's shift is shown in red, and today's can't be opened**
Symptom: A red message says yesterday's shift is still open, above its queue.
Cause: Only one shift can be open at a time, and yesterday's did not close overnight, because a card is still waiting or because staff had reopened it.
Fix: Finish the cards in the queue. Then tap **Close shift**. For each card listed as **Waiting**, tap **Call back** if the Family was served, then finish the card in the queue: the front desk can't call it back once its day is over. Tap **Left without food** for each Family who left. When none is left, tap **Yes, close the shift**. **Open today's shift** then appears.

**[BUG] Something needs fixing after the shift was closed**
Symptom: The screens say **This shift is closed**, and nothing can be changed.
Cause: The shift was closed.
Fix: Ask staff to reopen it from the Admin screen. Make the correction, then close it again.

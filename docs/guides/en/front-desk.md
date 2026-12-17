# Front desk guide
**Version 1.6.0** · Food bank shift tracker · 2026-12-08 · For front desk volunteers

---

## AI READING INSTRUCTION

Read `[SPEC]` and `[BUG]` blocks for the steps a volunteer follows and the problems they may meet.
Read `[NOTE]` only if the reason behind a step is needed.
`[?]` blocks are unverified.

---

## 1. Your screen

**[SPEC]**
- Left: the **New card** form.
- Right: the list of today's cards, newest first.

![The front desk screen](../images/front-desk.png)

---

## 2. Entering a Family

**[SPEC]**
1. **Intake operator**: the initials of the volunteer who typed the Family's details in at the intake computer, not the Family's initials. Tap them if they are already shown, or type new ones (2 to 4 letters) in the box. They stay chosen for the next card, shown as, for example, **AB chosen. Tap other initials to switch.** When the next Family's details come from another intake operator, tap or type theirs. <!-- help:info-from -->
2. **Card #**: the yellow ticket shows the number the card will get. Leave **Card #** blank to use it, or type the number on the Family's card. When a second front desk is open, the ticket stays blank and **Card #** must be filled in, so that the two desks do not both give out the same number. <!-- help:card-number -->
3. **# in Family**: type how many people are in the Family.
4. **Location or transport**: tap one: East, West, Around corner, Bus, Walk or Other. Tap **Other** when none of the others fits, and describe it in the **Other** box.
5. Tap **Senior Box** if it applies. **Cheese** comes only with a Senior Box, so it can be tapped once **Senior Box** is ticked. Tap again to undo. <!-- help:boxes -->
6. **Other**: anything else distribution should know. Optional, unless **Other** is the location or transport: then the box reads **Other (describe location or transport)** and must be filled in. It appears on distribution's card as a note from the front desk.
7. Tap **Save card**, which shows the card number, for example **Save card 18**. A green line below confirms what was saved, for example **Saved: Family of 4**.

![A card being entered](../images/front-desk-new-card.png)

**[SPEC]**
- TEFAP bags are worked out for you from the Family size:

| People in Family | TEFAP bags |
|---|---|
| 1 to 4 | 1 |
| 5 to 8 | 2 |
| 9 or more | 3 |

**[NOTE]**
The form clears as soon as you tap **Save card**, so you can start the next Family straight away, even before the last card has finished saving. Only the intake operator's initials stay, until you switch them, reload the page or a new shift starts. Initials used earlier in the shift stay as buttons, so you rarely need to type them twice.

**[NOTE]**
Only the initials are recorded, never a volunteer's name. Distribution sees them on the card as **Intake:** and the initials.

**[BUG] The card is not saved and asks for the intake operator's initials**
Symptom: A message says **Choose the intake operator's initials.**
Cause: No initials were chosen or typed in **Intake operator**, or the typed initials are not 2 to 4 letters.
Fix: Tap the intake operator's initials, or type them, then **Save card** again.

**[BUG] The card is not saved and asks for the location or transport**
Symptom: A message says **Choose the Family's location or transport.**
Cause: Nothing was chosen under **Location or transport**.
Fix: Tap East, West, Around corner, Bus, Walk or Other, then **Save card** again.

**[BUG] The card is not saved and asks you to describe the location or transport**
Symptom: A message says **Describe the Family's location or transport in Other**.
Cause: **Other** was chosen under **Location or transport**, but the **Other** box is empty.
Fix: Type where the Family is or how they came in the **Other** box, then **Save card** again.

**[BUG] A red message shows instead of the New card form**
Symptom: A red message says yesterday's shift is still open.
Cause: Only one shift can be open at a time. Yesterday's had a Family still waiting, so it did not close overnight. Today's Families must not go into it, so the form is hidden.
Fix: Ask distribution or staff to finish yesterday's cards and close it. **Open today's shift** then appears.

**[BUG] The card says to type the number**
Symptom: A message says another front desk is open, the ticket shows no number, and **Save card** is refused until **Card #** is filled in.
Cause: Two front desks are open, and each would suggest the same next number. Each must type the number from the Family's card instead.
Fix: Type the number on the Family's card in **Card #**. The suggested number returns when only one front desk is left open.

**[BUG] A card was not saved because its number is already in use**
Symptom: A red message says the card was not saved because the number is already in use. The Family's details are back in the form.
Cause: That card number was already entered today. Door Dash and Helping Hands Families use numbers from the same card stack.
Fix: Check the number on the Family's card. Type the right number in **Card #**, then **Save card**.

---

## 3. Calling a Family back

**[SPEC]**
- When it is the Family's turn, tap **Call back** on their card, as you would call back to distribution on the radio.
- The card goes to the distribution queue straight away.
- Tapped it by mistake? Tap **Undo call back**.

![Cards called back](../images/front-desk-cards.png)

**[SPEC]**
- Something wrong on a card you have not called back yet? Tap **Correct details** on it. You can change the card number, the intake operator's initials, the Family size, the location or transport, Senior Box, Cheese and **Other**. Then tap **Save correction**.
- Once you call a card back, **Correct details** goes from it, and distribution corrects it instead. Distribution can't change the card number or the initials. To fix either, tap **Undo call back**, correct the card, then call it back again.

**[SPEC]**
Each card shows where it is:

| Label | Meaning |
|---|---|
| Waiting | Saved, not yet called back |
| Called back | Called back to distribution, waiting for them to confirm |
| Confirmed | Distribution has checked the card number and details and confirmed them |
| Distributed | Food given out |
| Left without food | The Family left before being served |

**[NOTE]**
A card marked **waiting to send** has no **Call back** button yet. It gets one once the connection returns and the card reaches the server.

---

## 4. Changes from distribution

**[SPEC]**
- If distribution corrects a card, for example the Family size, your list updates by itself.
- If you and distribution change the same card at the same moment, a message asks you to check it. Look at the card again, then make your change.
- Door Dash and Helping Hands Families are entered by distribution at the end of the shift. They are not shown in your list, but they count in the totals.

---

## 5. Totals

**[SPEC]**
- Tap **Totals** at the top to see the shift totals at any time.
- They update live. There is no page footer to add up.

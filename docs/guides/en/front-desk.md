# Front desk guide
**Version 1.10.0** · Food bank shift tracker · 2026-12-23 · For front desk volunteers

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
2. **Card #**: while the station is connected, there is nothing to fill in. The server gives each card its number when you save it, so several front desks can enter cards at the same time without giving out the same number. <!-- help:card-number -->
3. **# in Family**: type how many people are in the Family.
4. **Location or transport**: tap one: East, West, Around corner, Bus, Walk or Other. Tap **Other** when none of the others fits, and describe it in the **Note for distribution** box.
5. Tap **Senior Box** if it applies. **Cheese** comes only with a Senior Box, so it can be tapped once **Senior Box** is ticked. Tap again to undo. <!-- help:boxes -->
6. **Note for distribution**: anything else distribution should know. Optional, unless **Other** is the location or transport: then the box reads **Note for distribution (describe location or transport)** and must be filled in. It appears on distribution's card as a note from the front desk, and on the wall display in distribution. Put the most important words first, because the wall shows one line, and never type a name.
7. Tap **Save card**. A green line below shows the number the server gave and what was saved, for example **Saved: give the Family card 18. Family of 4**. Hand the Family the card with that number, or write the number on a blank card. The card you saved last is highlighted in the list on the right.

![A card being entered](../images/front-desk-new-card.png)

**[SPEC]**
- TEFAP bags are worked out for you from the Family size:

| People in Family | TEFAP bags |
|---|---|
| 1 to 4 | 1 |
| 5 to 8 | 2 |
| 9 or more | 3 |

**[SPEC]**
- Each Family is given a card **after** their details are saved, not before.
- While the station is **Offline**, **Card #** appears and must be filled in. Take the next card from the stack and type its number. The card is sent when the connection returns.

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
Symptom: A message says **Describe the Family's location or transport in Note for distribution**.
Cause: **Other** was chosen under **Location or transport**, but the **Note for distribution** box is empty.
Fix: Type where the Family is or how they came in the **Note for distribution** box, then **Save card** again.

**[BUG] A red message shows instead of the New card form**
Symptom: A red message says yesterday's shift is still open.
Cause: Only one shift can be open at a time. Yesterday's had a Family still waiting, so it did not close overnight. Today's Families must not go into it, so the form is hidden.
Fix: Ask distribution or staff to finish yesterday's cards and close it. **Open today's shift** then appears.

**[BUG] The card says to type the number from the stack**
Symptom: The top of the form says **Offline: type the number from the card stack below.** and **Save card** does not save until **Card #** is filled in.
Cause: The station has lost its connection, so the server cannot give the card a number.
Fix: Take the next card from the stack, type its number in **Card #**, then **Save card**. The card is sent when the connection returns.

**[BUG] The card is saved, but there is no number yet**
Symptom: The green line says **Saved, but no number yet**, and the card in the list shows **No number yet** and **waiting to send**.
Cause: The connection dropped before the server's answer arrived. The card is kept on this device and sent again.
Fix: Wait. Do not give the Family a card yet. The number appears in the list once the card reaches the server, and the card is highlighted. If it does not, tell staff.

**[BUG] A card says its number is taken**
Symptom: A card in the list shows **Card 14 is taken** with a **Get a new number** button.
Cause: The card was entered while the station was offline with a number typed from the stack. Another front desk was given that number before the card was sent.
Fix: Tap **Get a new number**. The Family's details are kept and the card gets the next number. Take back the Family's old card and give them the card with the new number.

**[BUG] A card was not saved because its number is already in use**
Symptom: A red message says the card was not saved because the number is already in use. The Family's details are back in the form.
Cause: The number typed in **Card #** was already entered today. Door Dash and Helping Hands Families use numbers from the same card stack.
Fix: Empty **Card #** and **Save card** again, so the server gives the next number. Offline, check the number on the Family's card and type the right one.

---

## 3. Calling a Family back

**[SPEC]**
- When it is the Family's turn, tap **Call back** on their card, as you would call back to distribution on the radio.
- The card goes to the distribution queue straight away.
- Tapped it by mistake? Tap **Undo call back**.

![Cards called back](../images/front-desk-cards.png)

**[SPEC]**
- Something wrong on a card you have not called back yet? Tap **Correct details** on it. You can change the card number, the intake operator's initials, the Family size, the location or transport, Senior Box, Cheese and **Note for distribution**. Then tap **Save correction**.
- Once you call a card back, **Correct details** goes from it, and distribution corrects it instead. Distribution can't change the card number or the initials. To fix either, tap **Undo call back**, correct the card, then call it back again. If distribution has already confirmed the card, ask them to tap **Undo confirm** first.

**[SPEC]**
Each card shows where it is:

| Label | Meaning |
|---|---|
| Waiting | Saved, not yet called back |
| Called back | Called back to distribution, waiting for them to confirm |
| Confirmed | Distribution has checked the card number and details and confirmed them |
| Distributed | Food given out |
| Left without food | The Family left before being served |
| Deleted | Staff removed the card as a mistake. It stays in the list, struck out, with no buttons, and is not counted |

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

import {
  addCard,
  addPartnerFamily,
  callBack,
  cardRow,
  distribute,
  expect,
  openPartnerPanel,
  openShift,
  partnerRow,
  queueCard,
  test,
  totalsRow,
} from "./fixtures.js";

test("the front desk corrects a waiting card, and Distribution gets it corrected", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 5, method: "East", initials: "AB" });

  const row = cardRow(frontDesk, 1);
  await row.getByRole("button", { name: "Correct details" }).click();
  const correct = row.locator(".correct");
  await expect(correct.getByLabel("Card #")).toHaveValue("1");
  await expect(correct.getByRole("button", { name: "AB", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await correct.getByLabel("Card #").fill("12");
  await correct.getByLabel("# in Family").fill("3");
  await correct.getByLabel("New initials").fill("cd");
  await correct.getByRole("button", { name: "Save correction" }).click();

  const corrected = cardRow(frontDesk, 12);
  await expect(corrected.locator(".family")).toHaveText("Family of 3");
  await expect(cardRow(frontDesk, 1)).toHaveCount(0);

  // Once called back the card is Distribution's, so the front desk can no longer change it.
  await callBack(frontDesk);
  await expect(corrected.locator(".status")).toHaveText("Called back");
  await expect(corrected.getByRole("button", { name: "Correct details" })).toHaveCount(0);

  const card = queueCard(distribution, 12);
  await expect(card).toContainText("Family of 3");
  await expect(card).toContainText("1 TEFAP bag");
  await expect(card).toContainText("Intake: CD");
});

test("two desks correcting one card each keep what the other changed", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const other = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Walk" });
  const [row, otherRow] = [cardRow(frontDesk, 1), cardRow(other, 1)];
  await row.getByRole("button", { name: "Correct details" }).click();
  await otherRow.getByRole("button", { name: "Correct details" }).click();

  await otherRow.getByLabel("# in Family").fill("7");
  await otherRow.getByRole("button", { name: "Save correction" }).click();
  await expect(row.locator(".family")).toHaveText("Family of 7");

  await row.getByRole("button", { name: "Senior Box" }).click();
  await row.getByRole("button", { name: "Save correction" }).click();
  await expect(otherRow).toContainText("Senior Box");
  await expect(otherRow.locator(".family")).toHaveText("Family of 7");
});

test("a refused correction stays open with what was typed", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Walk" });
  const row = cardRow(frontDesk, 1);
  await row.getByRole("button", { name: "Correct details" }).click();
  await row.getByLabel("Note for distribution").fill("wheelchair");
  await row.getByLabel("# in Family").fill("");
  await row.getByRole("button", { name: "Save correction" }).click();
  // Said beside the button as well as at the top, which can be out of view.
  for (const message of [frontDesk.locator(".error"), row.locator(".stop")]) {
    await expect(message).toHaveText("# in Family must be a whole number from 1 to 100");
  }
  await expect(row.locator(".stop")).toBeInViewport();
  await expect(row.getByLabel("Note for distribution")).toHaveValue("wheelchair");

  await row.getByLabel("# in Family").fill("4");
  await row.getByRole("button", { name: "Save correction" }).click();
  await expect(row.locator(".correct")).toHaveCount(0);
  await expect(row.locator(".family")).toHaveText("Family of 4");
});

test("distribution corrects the front desk's note, but not the number or initials", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk", other: "Wheelchair" });
  await callBack(frontDesk);

  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Correct details" }).click();
  const correct = card.locator(".correct");
  await expect(correct.getByLabel("Card #")).toHaveCount(0);
  await expect(correct.getByLabel("New initials")).toHaveCount(0);
  await expect(correct.getByLabel("Note for distribution")).toHaveValue("Wheelchair");
  await expect(correct.getByLabel("Note for distribution")).toHaveAccessibleDescription(
    "Shown on the wall in distribution. Most important first, and never a name.",
  );
  await correct.getByLabel("Note for distribution").fill("Walker, not a wheelchair");
  await correct.getByRole("button", { name: "Save correction" }).click();

  await expect(card.locator(".note-from-desk")).toHaveText(
    "Note from the front desk: Walker, not a wheelchair",
  );
});

// One save, so that no other station can mark the card distributed again between an Undo and the
// correction. See issue #214.
test("a distributed card is corrected in one step, and goes back to Confirmed", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 1, method: "West" });
  await callBack(frontDesk);
  await distribute(distribution, 1, { carts: [78] });

  await admin.getByRole("button", { name: "Distribution", exact: true }).click();
  const row = cardRow(admin, 1);
  await row.getByRole("button", { name: "Correct details" }).click();
  await row.getByLabel("# in Family").fill("5");
  // Until the correction is saved, the card stays distributed at the other station.
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
  await row.getByRole("button", { name: "Save correction" }).click();

  for (const station of [admin, distribution]) {
    const card = queueCard(station, 1);
    await expect(card.locator(".status")).toHaveText("Confirmed");
    await expect(card).toContainText("Family of 5");
    await expect(card).toContainText("2 TEFAP bags");
    await expect(card.getByLabel("Cart 1 (lb)")).toHaveValue("78");
  }
});

// A weight records what left the building, so correcting the size never changes it. See the
// amendment to ADR 0045.
test("a distributed Family corrected to fewer carts keeps every weight", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 8, method: "West" });
  await callBack(frontDesk);
  await distribute(distribution, 1, { carts: [68, 94] });

  const row = cardRow(distribution, 1);
  await row.getByRole("button", { name: "Correct details" }).click();
  await row.getByLabel("# in Family").fill("3");
  await row.getByRole("button", { name: "Save correction" }).click();

  // Both weights are on the card to check, and both are still there once it is distributed again.
  const card = queueCard(distribution, 1);
  await expect(card).toContainText("Family of 3");
  await expect(card.getByLabel("Cart 1 (lb)")).toHaveValue("68");
  await expect(card.getByLabel("Cart 2 (lb)")).toHaveValue("94");
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(cardRow(distribution, 1)).toContainText("162 lb");
});

// The form used to vanish with the card, and the old details stayed. See issue #214.
test("a correction stays open when another station distributes the card", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 1, method: "West" });
  await callBack(frontDesk);
  await distribute(distribution, 1, { carts: [78] });
  await admin.getByRole("button", { name: "Distribution", exact: true }).click();
  await cardRow(admin, 1).getByRole("button", { name: "Undo" }).click();
  const card = queueCard(admin, 1);
  await card.getByRole("button", { name: "Correct details" }).click();
  await card.getByLabel("# in Family").fill("5");

  const elsewhere = queueCard(distribution, 1);
  await elsewhere.getByLabel("Cart 1 (lb)").fill("80");
  await elsewhere.getByRole("button", { name: "Mark distributed" }).click();

  await expect(card.getByRole("alert")).toContainText("Card 1 was marked distributed");
  await expect(admin.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
  await expect(card.getByLabel("# in Family")).toHaveValue("5");
  await card.getByRole("button", { name: "Save correction" }).click();
  for (const station of [admin, distribution]) {
    await expect(queueCard(station, 1).locator(".status")).toHaveText("Confirmed");
    await expect(queueCard(station, 1)).toContainText("Family of 5");
    // The weight the other station saved, not the one this station showed before.
    await expect(queueCard(station, 1).getByLabel("Cart 1 (lb)")).toHaveValue("80");
  }
});

test("a correction stays open when another station undoes the distribution", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 1, method: "West" });
  await callBack(frontDesk);
  await distribute(distribution, 1, { carts: [78] });
  const row = distribution.locator(".card-row", { hasText: "Family of 1" });
  await row.getByRole("button", { name: "Correct details" }).click();
  await row.getByLabel("# in Family").fill("5");

  await admin.getByRole("button", { name: "Distribution", exact: true }).click();
  await cardRow(admin, 1).getByRole("button", { name: "Undo" }).click();

  await expect(row.getByRole("alert")).toContainText("your correction is not saved yet");
  await expect(row.getByLabel("# in Family")).toHaveValue("5");
  await row.getByRole("button", { name: "Save correction" }).click();
  await expect(row).toHaveCount(0);
  await expect(queueCard(distribution, 1)).toContainText("Family of 5");
  await expect(queueCard(distribution, 1).locator(".status")).toHaveText("Confirmed");
});

test("an open correction says so when an admin deletes the card", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 1, method: "West" });
  await callBack(frontDesk);
  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Correct details" }).click();

  await cardRow(admin, 1).getByRole("button", { name: "Delete" }).click();
  await cardRow(admin, 1)
    .getByRole("button", { name: /Yes, delete/ })
    .click();

  await expect(card.getByRole("alert")).toContainText("Card 1 was deleted");
  await expect(card.getByRole("button", { name: "Save correction" })).toHaveCount(0);
  await card.getByRole("button", { name: "Close without saving" }).click();
  await expect(card).toHaveCount(0);
});

test("the front desk is told when a call back ends its correction", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const secondDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 1, method: "West" });
  const row = cardRow(frontDesk, 1);
  await row.getByRole("button", { name: "Correct details" }).click();
  await row.getByLabel("# in Family").fill("5");

  await callBack(secondDesk);

  await expect(row.getByRole("alert")).toContainText("Your correction to card 1 was not saved");
  await row.getByRole("button", { name: "OK" }).click();
  await expect(row.getByRole("alert")).toHaveCount(0);
});

test("distribution records a family who left without food, and can undo it", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 5, method: "East" });
  await callBack(frontDesk);

  // Not offered on the card itself: it is an end-of-shift correction.
  const card = queueCard(distribution, 1);
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Left without food" })).toHaveCount(0);

  await distribution.getByRole("button", { name: "Close shift" }).click();
  const confirm = distribution.locator(".confirm");
  await confirm.getByRole("button", { name: "Left without food" }).click();
  await confirm.getByRole("button", { name: "Yes, left without food" }).click();
  await confirm.getByRole("button", { name: "Keep it open" }).click();

  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
  await expect(cardRow(frontDesk, 1).locator(".status")).toHaveText("Left without food");

  await distribution.getByRole("button", { name: "Totals", exact: true }).click();
  await expect(totalsRow(distribution, "Total # of families")).toContainText("0");
  await expect(totalsRow(distribution, "Left without food")).toContainText("1");
  await expect(totalsRow(distribution, "Total # of TEFAP bags")).toContainText("0");

  await distribution.getByRole("button", { name: "Distribution", exact: true }).click();
  await distribution
    .locator(".cards > li", { hasText: "left without food" })
    .getByRole("button", { name: "Undo" })
    .click();
  // The card goes back to the front desk, which calls the family forward again.
  await expect(cardRow(frontDesk, 1).locator(".status")).toHaveText("Waiting");
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
  await callBack(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();
});

test("a family who left can be recorded from the closing warning", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  await distribution.getByRole("button", { name: "Close shift" }).click();
  const confirm = distribution.locator(".confirm");
  await confirm.getByRole("button", { name: "Left without food" }).click();
  await confirm.getByRole("button", { name: "Yes, left without food" }).click();

  await expect(confirm).not.toContainText("still waiting");
  await expect(confirm.getByRole("button", { name: "Delete" })).toHaveCount(0);
});

test("an admin deletes a card entered by mistake, and every station keeps it, struck out", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Bus" });
  await addCard(frontDesk, { familySize: 4, method: "West" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();

  // Only admins can delete.
  await expect(frontDesk.getByRole("button", { name: "Delete" })).toHaveCount(0);

  const row = cardRow(admin, 2);
  await row.getByRole("button", { name: "Delete" }).click();
  await expect(row).toContainText("Delete card #2? This cannot be undone.");
  await row.getByRole("button", { name: "Yes, delete" }).click();

  // Kept for the record, in its place: struck out, named, and with nothing to press. A deleted
  // card is not counted among the cards. See ADR 0050.
  for (const station of [frontDesk, admin]) {
    const kept = cardRow(station, 2);
    await expect(kept).toHaveClass(/deleted/);
    await expect(kept.locator(".status")).toHaveText("Deleted");
    await expect(kept.locator(".who")).toHaveCSS("text-decoration-line", "line-through");
    await expect(kept.getByRole("button")).toHaveCount(0);
    await expect(station.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  }

  await frontDesk.getByRole("button", { name: "Totals", exact: true }).click();
  await expect(totalsRow(frontDesk, "Deleted cards")).toContainText("1");
  await expect(totalsRow(frontDesk, "Total # of families")).toContainText("1");
});

test("a deleted card leaves Distribution's queue and is listed there, struck out", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Bus" });
  await callBack(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();

  await cardRow(admin, 1).getByRole("button", { name: "Delete" }).click();
  await cardRow(admin, 1).getByRole("button", { name: "Yes, delete" }).click();

  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
  const kept = distribution.locator(".cards > li.deleted");
  await expect(kept).toHaveCount(1);
  await expect(kept).toContainText("Deleted");
  await expect(kept.getByRole("button")).toHaveCount(0);
  await expect(cardRow(frontDesk, 1).locator(".status")).toHaveText("Deleted");

  // The shift can close with it there: a deleted card is not waiting.
  await distribution.getByRole("button", { name: "Close shift" }).click();
  await expect(distribution.locator(".confirm")).not.toContainText("still waiting");
});

test("an admin deletes a mistyped partner Family, and distribution enters it again", async ({
  signIn,
}) => {
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(await signIn("front-desk"));
  await admin.getByRole("button", { name: "Distribution", exact: true }).click();
  await openPartnerPanel(distribution);
  await openPartnerPanel(admin);
  const family = { partner: "Door Dash", familySize: 4 } as const;

  await addPartnerFamily(distribution, { ...family, number: 1, carts: ["400"] });
  const row = partnerRow(admin, 1);
  await expect(partnerRow(distribution, 1)).toContainText("400 lb");
  // Only admins can delete.
  await expect(partnerRow(distribution, 1).getByRole("button")).toHaveCount(0);

  await row.getByRole("button", { name: "Delete card 1" }).click();
  await expect(row).toContainText("Delete card #1? This cannot be undone.");
  await row.getByRole("button", { name: "Yes, delete" }).click();
  for (const station of [distribution, admin]) {
    await expect(partnerRow(station, 1).locator(".status")).toHaveText("Deleted");
    await expect(partnerRow(station, 1).getByRole("button")).toHaveCount(0);
  }

  // A deleted card's number is not given again.
  await addPartnerFamily(distribution, { ...family, number: 2, carts: ["40"] });
  await expect(partnerRow(distribution, 2)).toContainText("40 lb");
  await distribution.getByRole("button", { name: "Totals", exact: true }).click();
  await expect(totalsRow(distribution, "Deleted cards")).toContainText("1");
  await expect(totalsRow(distribution, "Total weight")).toContainText("40 lb");
  await expect(totalsRow(distribution, "Total weight")).not.toContainText("440");
});

test("a change to a card an admin deleted meanwhile is refused, and the card shows as deleted", async ({
  signIn,
}) => {
  // This desk's live updates are dropped, so it is not told of the delete.
  const frontDesk = await signIn("front-desk", { muteLive: true });
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Bus" });
  await expect(cardRow(admin, 1)).toBeVisible();

  await cardRow(admin, 1).getByRole("button", { name: "Delete" }).click();
  await cardRow(admin, 1).getByRole("button", { name: "Yes, delete" }).click();
  await expect(cardRow(admin, 1)).toHaveClass(/deleted/);

  await callBack(frontDesk);
  await expect(frontDesk.locator(".error")).toContainText(
    "Card 1 was deleted, so it cannot be changed.",
  );
  await expect(cardRow(frontDesk, 1)).toHaveClass(/deleted/);
});

test("an admin can delete from the closing warning", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Bus" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  await admin.getByRole("button", { name: "Distribution", exact: true }).click();
  await admin.getByRole("button", { name: "Close shift" }).click();
  const confirm = admin.locator(".confirm");
  await confirm.getByRole("button", { name: "Delete" }).click();
  await confirm.getByRole("button", { name: "Yes, delete" }).click();

  await expect(confirm).not.toContainText("still waiting");
  await expect(frontDesk.getByRole("heading", { name: "Cards (0)" })).toBeVisible();
});

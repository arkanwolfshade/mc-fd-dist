import {
  addCard,
  callBack,
  cardRow,
  expect,
  openShift,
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
  await expect(correct.getByLabel("Other")).toHaveValue("Wheelchair");
  await correct.getByLabel("Other").fill("Walker, not a wheelchair");
  await correct.getByRole("button", { name: "Save correction" }).click();

  await expect(card.locator(".note-from-desk")).toHaveText(
    "Note from the front desk: Walker, not a wheelchair",
  );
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

test("an admin deletes a card entered by mistake, and every station loses it", async ({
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

  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await expect(cardRow(frontDesk, 2)).toHaveCount(0);
  await expect(admin.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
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

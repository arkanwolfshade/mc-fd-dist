import {
  addCard,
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

// Door Dash and Helping Hands Families entered at the front desk. See ADR 0060. Those distribution
// enters at the end of a shift are in shift-flow.spec.ts and feedback.spec.ts.

test("a Door Dash Family entered at the front desk goes through the queue", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);

  // Door Dash Families get no Senior Box, so choosing it takes the box away and keeps it off.
  await frontDesk.getByRole("button", { name: "Senior Box" }).click();
  await frontDesk.getByRole("button", { name: "Door Dash", exact: true }).click();
  await expect(frontDesk.getByRole("button", { name: "Senior Box" })).toBeDisabled();
  await addCard(frontDesk, { familySize: 3, method: "Door Dash" });
  await expect(cardRow(frontDesk, 1)).toContainText("Door Dash");
  await expect(cardRow(frontDesk, 1)).toContainText("Waiting");

  // Distribution sees it is coming, so that no one enters the Family again.
  const panel = await openPartnerPanel(distribution);
  await expect(panel).toContainText("Entered at the front desk");
  await expect(partnerRow(distribution, 1)).toContainText("Waiting");
  const family = (await partnerRow(distribution, 1).locator(".family").boundingBox())!;
  expect(family.height, "the size of the Family breaks over two lines").toBeLessThan(30);

  await callBack(frontDesk);
  await expect(queueCard(distribution, 1)).toContainText("Door Dash");
  await distribute(distribution, 1, { carts: [22] });

  await expect(cardRow(frontDesk, 1)).toContainText("Distributed");
  await expect(partnerRow(distribution, 1)).toContainText("Distributed");
  await distribution.getByRole("button", { name: "Totals", exact: true }).click();
  await expect(totalsRow(distribution, "Weight: Door Dash and Helping Hands")).toContainText(
    "22 lb",
  );
});

test("a card changes to Helping Hands until the Family is served", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk" });

  await cardRow(frontDesk, 1).getByRole("button", { name: "Correct details" }).click();
  await cardRow(frontDesk, 1).getByRole("button", { name: "Helping Hands", exact: true }).click();
  await cardRow(frontDesk, 1).getByRole("button", { name: "Save correction" }).click();
  await expect(cardRow(frontDesk, 1).locator(".details").first()).toContainText("Helping Hands");

  await callBack(frontDesk);
  await distribute(distribution, 1, { carts: [10] });
  const served = distribution.locator("li.card-row").filter({ hasText: "Correct details" });
  await served.getByRole("button", { name: "Correct details" }).click();
  await expect(served.getByRole("button", { name: "Door Dash", exact: true })).toBeVisible();
  await expect(served.getByRole("button", { name: "Walk", exact: true })).toHaveCount(0);
});

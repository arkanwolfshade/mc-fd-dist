import {
  addCard,
  addPartnerFamily,
  cardRow,
  cartInputs,
  expect,
  fillCarts,
  infoFrom,
  openPartnerPanel,
  openShift,
  partnerRow,
  queueCard,
  test,
  totalsRow,
} from "./fixtures.js";
import type { Page } from "@playwright/test";

async function callBackCard(frontDesk: Page, number: number): Promise<void> {
  await cardRow(frontDesk, number).getByRole("button", { name: "Call back" }).click();
}

test("The intake operator is required, and initials used this shift become quick buttons", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  const error = frontDesk.locator(".error");
  const quickButtons = infoFrom(frontDesk).getByRole("button");
  await expect(quickButtons).toHaveCount(0);

  await addCard(frontDesk, { familySize: 3, method: "Walk", initials: null });
  await expect(error).toHaveText("Choose the intake operator's initials.");

  await frontDesk.getByLabel("New initials").fill("A1");
  await frontDesk.getByRole("button", { name: "Save card" }).click();
  await expect(error).toHaveText("Choose the intake operator's initials.");

  // Typed in lower case, kept in capitals.
  await frontDesk.getByLabel("New initials").fill("zy");
  await frontDesk.getByRole("button", { name: "Save card" }).click();
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await expect(error).toHaveCount(0);
  await expect(frontDesk.getByLabel("New initials")).toHaveValue("");
  await expect(quickButtons).toHaveText(["ZY"]);

  await addCard(frontDesk, { familySize: 2, method: "East", initials: "AB" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();
  await expect(quickButtons).toHaveText(["AB", "ZY"]);

  // The quick button fills in the initials with one tap.
  await addCard(frontDesk, { familySize: 4, method: "Bus", initials: "ZY" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (3)" })).toBeVisible();
  await expect(quickButtons).toHaveText(["AB", "ZY"]);

  await callBackCard(frontDesk, 3);
  await expect(queueCard(distribution, 3).locator(".queue-head")).toContainText("Intake: ZY");
});

// Carts follow the Family's size, not its TEFAP bags. See ADR 0045.
test("cart weights follow the Family's size", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 7, method: "East" });
  await addCard(frontDesk, { familySize: 8, method: "West" });
  await addCard(frontDesk, { familySize: 12, method: "Walk" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (3)" })).toBeVisible();
  for (const number of [1, 2, 3]) {
    await callBackCard(frontDesk, number);
  }
  // A Family of 7 has two TEFAP bags but still one cart.
  await expect(queueCard(distribution, 1)).toContainText("2 TEFAP bags");

  for (const [number, carts] of [
    [1, ["Cart 1 (lb)"]],
    [2, ["Cart 1 (lb)", "Cart 2 (lb)"]],
    [3, ["Cart 1 (lb)", "Cart 2 (lb)", "Cart 3 (lb)"]],
  ] as const) {
    const card = queueCard(distribution, number);
    await card.getByRole("button", { name: `Confirm card ${number}` }).click();
    await expect(cartInputs(card)).toHaveCount(carts.length);
    for (const label of carts) {
      await expect(card.getByLabel(label)).toBeVisible();
    }
  }

  // A correction to the size changes the carts with the TEFAP bags.
  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Correct details" }).click();
  await card.locator(".correct").getByLabel("# in Family").fill("12");
  await card.getByRole("button", { name: "Save correction" }).click();
  await expect(card).toContainText("3 TEFAP bags");
  await expect(cartInputs(card)).toHaveCount(3);
});

// Extras are a reminder on the Give list, not something Distribution records. See ADR 0023.
test("a Family of 6 is reminded of extras, and a Family of 8 is not", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 6, method: "East" });
  await addCard(frontDesk, { familySize: 8, method: "West" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();
  await callBackCard(frontDesk, 1);
  await callBackCard(frontDesk, 2);

  const six = queueCard(distribution, 1);
  await expect(six.locator(".give")).toContainText("Extra meat, deli or bakery");
  await six.getByRole("button", { name: "Confirm card 1" }).click();
  await expect(cartInputs(six)).toHaveCount(1);
  await expect(six.getByLabel("Extras added")).toHaveCount(0);

  const eight = queueCard(distribution, 2);
  await expect(eight.locator(".give")).toContainText("2 TEFAP bags");
  await expect(eight.locator(".give")).not.toContainText("Extra meat");
});

test("a missing weight stops a Family being distributed", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 8, method: "Bus" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBackCard(frontDesk, 1);

  const card = queueCard(distribution, 1);
  const stop = card.locator(".stop");
  await card.getByRole("button", { name: "Confirm card 1" }).click();
  await fillCarts(card, ["10"]);
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(stop).toHaveText("Weigh cart 2, then mark the Family distributed");
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();

  // Once every cart is weighed there is nothing more to answer.
  await fillCarts(card, ["10", "8"]);
  await expect(stop).toHaveCount(0);
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(distribution.getByRole("heading", { name: "Distributed (1)" })).toBeVisible();
  await expect(cardRow(distribution, 1)).toContainText("18 lb");
});

test("a returned weight must be above 0 lb", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  const returned = distribution.locator("section", { hasText: "Returned items" });
  await returned.getByLabel("Weight (lb)").fill("0");
  await returned.getByRole("button", { name: "Add returned weight" }).click();
  await expect(returned.locator(".error")).toHaveText("Enter a returned weight above 0 lb.");
  await expect(returned.getByRole("heading", { name: "Returned items (0)" })).toBeVisible();
});

test("a Door Dash Family entered at the end of the shift counts in the totals", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  const panel = await openPartnerPanel(distribution);
  await expect(
    distribution.getByRole("heading", { name: "End of shift: Door Dash and Helping Hands (0)" }),
  ).toBeVisible();
  // The browser asks for the family size first, so it is filled in to reach the partner check.
  await panel.getByLabel("# in Family").fill("4");
  await panel.getByRole("button", { name: "Add partner Family" }).click();
  await expect(panel.locator(".error")).toHaveText("Choose a partner.");

  await addPartnerFamily(distribution, {
    partner: "Door Dash",
    number: 2,
    familySize: 4,
    carts: ["40"],
  });
  await expect(
    distribution.getByRole("heading", { name: "End of shift: Door Dash and Helping Hands (1)" }),
  ).toBeVisible();
  const row = partnerRow(distribution, 2);
  await expect(row).toContainText("Family of 4");
  await expect(row).toContainText("Door Dash");
  await expect(row).toContainText("40 lb");

  // A partner Family entered here never passed the front desk, so it stays off its list and the queue.
  await expect(cardRow(frontDesk, 2)).toHaveCount(0);
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await expect(queueCard(distribution, 2)).toHaveCount(0);
  await expect(distribution.getByRole("heading", { name: "Distributed (0)" })).toBeVisible();

  for (const station of [frontDesk, distribution]) {
    await station.getByRole("button", { name: "Totals", exact: true }).click();
    await expect(totalsRow(station, "Families: Door Dash and Helping Hands")).toContainText("1");
    await expect(totalsRow(station, "Weight: Door Dash and Helping Hands")).toContainText("40 lb");
    await expect(totalsRow(station, "Total weight")).toContainText("40 lb");
  }
});

test("a Door Dash Family gets no Senior Box, while Helping Hands can", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  const panel = await openPartnerPanel(distribution);
  const seniorBox = panel.getByRole("button", { name: "Senior Box" });
  const cheese = panel.getByRole("button", { name: "Cheese" });

  await panel.getByRole("button", { name: "Helping Hands", exact: true }).click();
  await seniorBox.click();
  await cheese.click();
  await expect(cheese).toHaveAttribute("aria-pressed", "true");

  // Choosing Door Dash takes the Senior Box and its Cheese away, and keeps them off.
  await panel.getByRole("button", { name: "Door Dash", exact: true }).click();
  await expect(seniorBox).toBeDisabled();
  await expect(seniorBox).toHaveAttribute("aria-pressed", "false");
  await expect(cheese).toBeDisabled();
  await expect(cheese).toHaveAttribute("aria-pressed", "false");

  await panel.getByRole("button", { name: "Helping Hands", exact: true }).click();
  await expect(seniorBox).toBeEnabled();
});

test("a partner Family with no number typed is given the next card number", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  const panel = await openPartnerPanel(distribution);
  await expect(
    panel.getByRole("button", { name: "Add partner Family", exact: true }),
  ).toBeVisible();
  await addPartnerFamily(distribution, { partner: "Helping Hands", familySize: 3, carts: ["25"] });
  await expect(partnerRow(distribution, 2)).toContainText("Helping Hands");
  await addPartnerFamily(distribution, { partner: "Door Dash", familySize: 2, carts: ["12"] });
  await expect(partnerRow(distribution, 3)).toContainText("Door Dash");
});

test("a partner Family cannot reuse a card number from the front desk", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await addPartnerFamily(distribution, {
    partner: "Helping Hands",
    number: 1,
    familySize: 2,
    carts: ["12"],
  });
  const panel = await openPartnerPanel(distribution);
  await expect(panel.locator(".error")).toContainText("already in use");
  await expect(partnerRow(distribution, 1)).toHaveCount(0);
  await expect(
    distribution.getByRole("heading", { name: "End of shift: Door Dash and Helping Hands (0)" }),
  ).toBeVisible();
});

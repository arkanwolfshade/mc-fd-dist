import type { Locator, Page } from "@playwright/test";
import {
  addCard,
  addPartnerFamily,
  callBack,
  cardRow,
  distribute,
  expect,
  fillCarts,
  infoFrom,
  openShift,
  partnerPanel,
  partnerRow,
  PASSWORD,
  queueCard,
  test,
  totalsRow,
} from "./fixtures.js";

test("a card moves between stations live, with no reload", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");

  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 8, method: "East", seniorBox: true });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  // Distribution learns of the shift from the first update, and an uncalled card is not queued.
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await callBack(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();
  const card = queueCard(distribution, 1);
  await expect(card).toContainText("Family of 8");
  await expect(card).toContainText("Senior Box");
  await expect(card).toContainText("2 TEFAP bags");
  await expect(card).toContainText("Intake: AB");
  await expect(cardRow(frontDesk, 1)).toContainText("Intake: AB");

  await card.getByRole("button", { name: "Confirm" }).click();
  await fillCarts(card, ["12.5", "8"]);
  await card.getByRole("button", { name: "Mark distributed" }).click();

  await expect(distribution.getByRole("heading", { name: "Distributed (1)" })).toBeVisible();
  await expect(cardRow(distribution, 1)).toContainText("20.5 lb");
  await expect(frontDesk.locator(".status")).toHaveText("Distributed");
});

test("distribution lists families in the order they were called, not by card number", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  for (const number of [1, 2, 3]) {
    await addCard(frontDesk, { familySize: 2, method: "Walk" });
    await expect(frontDesk.getByRole("heading", { name: `Cards (${number})` })).toBeVisible();
  }

  // Calls 3, then 1, then 2.
  for (const [position, number] of [3, 1, 2].entries()) {
    await frontDesk.getByRole("button", { name: `Call back card ${number}`, exact: true }).click();
    await expect(
      distribution.getByRole("heading", { name: `Queue (${position + 1})` }),
    ).toBeVisible();
  }
  const queue = distribution.locator(".queue-card .ticket");
  await expect(queue).toHaveText(["3", "1", "2"]);

  // Undoing a call and calling again sends that family to the back.
  await frontDesk.getByRole("button", { name: "Undo call back card 3", exact: true }).click();
  await expect(distribution.getByRole("heading", { name: "Queue (2)" })).toBeVisible();
  await frontDesk.getByRole("button", { name: "Call back card 3", exact: true }).click();
  await expect(distribution.getByRole("heading", { name: "Queue (3)" })).toBeVisible();
  await expect(queue).toHaveText(["1", "2", "3"]);
});

// The service worker could hide this request from the route that holds back its answer. The race
// this covers has nothing to do with the worker.
test.describe("a reload answered late", () => {
  test.use({ serviceWorkers: "block" });

  test("does not wipe a change a station heard while it was waiting", async ({ signIn }) => {
    const frontDesk = await signIn("front-desk");
    const distribution = await signIn("distribution");
    await openShift(frontDesk);
    for (const number of [1, 2, 3]) {
      await addCard(frontDesk, { familySize: 2, method: "Walk" });
      await expect(frontDesk.getByRole("heading", { name: `Cards (${number})` })).toBeVisible();
    }
    const queue = distribution.locator(".queue-card .ticket");
    await frontDesk.getByRole("button", { name: "Call back card 1", exact: true }).click();
    await expect(queue).toHaveText(["1"]);

    // The next reload asks the server now, but the station is given the answer only when released.
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let taken!: () => void;
    const snapshotTaken = new Promise<void>((resolve) => {
      taken = resolve;
    });
    let holding = true;
    await distribution.route(
      (url) => url.pathname === "/api/shifts" && url.searchParams.has("date"),
      async (route) => {
        if (!holding) return route.continue();
        holding = false;
        const response = await route.fetch();
        taken();
        await held;
        return route.fulfill({ response });
      },
    );
    await distribution.evaluate(() => window.dispatchEvent(new Event("online")));
    await snapshotTaken;

    // A family is called after the server answered, so the answer does not include them.
    await frontDesk.getByRole("button", { name: "Call back card 2", exact: true }).click();
    await expect(queue).toHaveText(["1", "2"]);

    const answered = distribution.waitForResponse((response) =>
      response.url().includes("/api/shifts?date="),
    );
    release();
    await answered;

    // Another change arrives after the old answer, which shows what the old answer left behind.
    await frontDesk.getByRole("button", { name: "Call back card 3", exact: true }).click();
    await expect(queue).toHaveText(["1", "2", "3"]);
  });
});

test("the front desk previews TEFAP bags and requires a location or transport", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);

  await frontDesk.getByLabel("# in Family").fill("9");
  await expect(frontDesk.locator(".tefap strong")).toHaveText("3");
  await frontDesk.getByLabel("New initials").fill("AB");

  await frontDesk.getByRole("button", { name: "Save card" }).click();
  await expect(frontDesk.locator(".error")).toHaveText(
    "Choose the Family's location or transport.",
  );
  await expect(
    frontDesk.getByRole("group", { name: "Location or transport" }).getByRole("button"),
  ).toHaveText([
    "East",
    "West",
    "Around corner",
    "Bus",
    "Walk",
    "Other",
    "Door Dash",
    "Helping Hands",
  ]);
});

// The radio person usually takes several Families from one intake operator. See ADR 0024.
test("the intake operator's initials stay chosen for the next card", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk", initials: "CD" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  const operator = infoFrom(frontDesk);
  await expect(operator.getByRole("button", { name: "CD", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(operator).toContainText("CD chosen. Tap other initials to switch.");
  await expect(frontDesk.getByLabel("New initials")).toHaveValue("");

  // A look at the totals between Families keeps them chosen too.
  await frontDesk.getByRole("button", { name: "Totals", exact: true }).click();
  await frontDesk.getByRole("button", { name: "Front desk", exact: true }).click();
  await expect(operator.getByRole("button", { name: "CD", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await addCard(frontDesk, { familySize: 3, method: "East", initials: null });
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();
  await callBack(frontDesk);
  await expect(queueCard(distribution, 2)).toContainText("Intake: CD");
});

test("a new shift starts with no initials chosen", async ({ browser, serverUrl, signIn }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.install({ time: new Date(2026, 10, 7, 20, 0) });
  await page.goto(serverUrl);
  await page.getByLabel("Username").fill("front-desk");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await openShift(page);
  await addCard(page, { familySize: 2, method: "Walk", initials: "CD" });
  await expect(infoFrom(page)).toContainText("CD chosen");

  const distribution = await signIn("distribution");
  await distribution.getByRole("button", { name: "Close shift" }).click();
  const confirm = distribution.locator(".confirm");
  await confirm.getByRole("button", { name: "Left without food" }).click();
  await confirm.getByRole("button", { name: "Yes, left without food" }).click();
  await confirm.getByRole("button", { name: "Yes, close the shift" }).click();
  await expect(page.getByText("This shift is closed")).toBeVisible();

  await page.clock.fastForward("03:59:45");
  await page.clock.fastForward("00:01:00");
  await openShift(page);
  await expect(infoFrom(page)).not.toContainText("chosen");
  await page.getByLabel("# in Family").fill("2");
  await page.getByRole("button", { name: "Walk", exact: true }).click();
  await page.getByRole("button", { name: "Save card" }).click();
  await expect(page.locator(".error")).toHaveText("Choose the intake operator's initials.");
  await context.close();
});

// The service worker would hide these requests from the route that stands in for the server.
test.describe("a save the server does not answer as usual", () => {
  test.use({ serviceWorkers: "block" });

  test("a card the server refuses comes back with its details", async ({ signIn }) => {
    const frontDesk = await signIn("front-desk");
    await openShift(frontDesk);
    await frontDesk.route("**/api/shifts/*/cards", (route) =>
      route.fulfill({ status: 409, json: { error: "This shift is closed" } }),
    );

    await addCard(frontDesk, { familySize: 2, method: "West" });
    await expect(frontDesk.locator(".error")).toHaveText(
      /^New card \(Family of 2, West\) was not saved: This shift is closed$/i,
    );
    // The details come back, so that only the number needs changing.
    await expect(frontDesk.getByLabel("# in Family")).toHaveValue("2");
    await expect(frontDesk.getByRole("button", { name: "West", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("a card saved without a reply shows no number until the server's answer arrives", async ({
    signIn,
  }) => {
    const frontDesk = await signIn("front-desk", { muteLive: true });
    await openShift(frontDesk);
    // The server saves the card, but a proxy answers 504 and the station never sees the number.
    await frontDesk.route("**/api/shifts/*/cards", async (route) => {
      await route.fetch();
      await route.fulfill({ status: 504, json: { error: "Gateway timeout" } });
    });

    await addCard(frontDesk, { familySize: 2, method: "Walk" });
    await expect(frontDesk.locator(".saved")).toContainText("no number yet");
    await expect(frontDesk.locator(".pending-card")).toContainText("No number yet");
    await expect(frontDesk.getByLabel("Card #")).toHaveCount(0);

    // The connection returns. Sent again with the same ID, the server returns the card it made.
    await frontDesk.unroute("**/api/shifts/*/cards");
    await frontDesk.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(frontDesk.locator(".saved .ticket")).toHaveText("1");
    await expect(frontDesk.locator("li.made-here .ticket")).toHaveText("1");
    await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  });

  test("a button pressed again before the server answers saves once", async ({ signIn }) => {
    const frontDesk = await signIn("front-desk");
    const distribution = await signIn("distribution");
    await openShift(frontDesk);
    await addCard(frontDesk, { familySize: 2, method: "Walk" });
    await callBack(frontDesk);

    // Holds back every save at Distribution until it is let go, as a poor connection does.
    const saves: string[] = [];
    let letGo = () => {};
    const held = new Promise<void>((resolve) => (letGo = resolve));
    await distribution.route("**/api/**", async (route) => {
      const request = route.request();
      if (request.method() !== "GET") {
        saves.push(`${request.method()} ${new URL(request.url()).pathname}`);
        await held;
      }
      await route.continue();
    });
    const confirm = queueCard(distribution, 1).getByRole("button", { name: "Confirm card 1" });
    await confirm.click();
    await confirm.click();
    const addWeight = distribution.getByRole("button", { name: "Add returned weight" });
    await distribution.getByLabel("Weight (lb)").fill("12");
    await addWeight.click();
    await addWeight.click();
    await addPartnerFamily(distribution, { partner: "Door Dash", familySize: 3, carts: [20] });
    await distribution.getByRole("button", { name: "Add partner Family" }).click();
    letGo();

    await expect(
      queueCard(distribution, 1).getByRole("button", { name: "Mark distributed" }),
    ).toBeVisible();
    await expect(distribution.getByRole("heading", { name: "Returned items (1)" })).toBeVisible();
    await expect(partnerPanel(distribution).getByRole("heading", { name: "(1)" })).toBeVisible();
    expect(saves).toEqual([
      "PATCH /api/cards/1",
      "POST /api/shifts/1/returned-batches",
      "POST /api/shifts/1/cards",
    ]);
  });
});

test("a double tap counts once, whatever the first tap puts under the finger", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  // Taps, waits for the screen to change, and finishes the double tap in the same place.
  async function doubleTap(page: Page, button: Locator, changed: Locator) {
    await button.click();
    await expect(changed).toBeVisible();
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
  }

  // Up to about 1100 px wide, Undo takes the place of Call back.
  for (const number of [1, 2]) {
    await addCard(frontDesk, { familySize: 2, method: "Walk" });
    await expect(frontDesk.getByRole("heading", { name: `Cards (${number})` })).toBeVisible();
    await doubleTap(
      frontDesk,
      frontDesk.getByRole("button", { name: `Call back card ${number}`, exact: true }),
      cardRow(frontDesk, number).getByText("Called back"),
    );
  }

  // This second tap comes before the server answers.
  await distribution.getByRole("button", { name: "Confirm card 1" }).dblclick();
  await distribution.getByRole("button", { name: "Confirm card 2" }).click();
  await fillCarts(queueCard(distribution, 1), [20]);
  await fillCarts(queueCard(distribution, 2), [30]);
  await expect(distribution.getByText("Please review it.")).toHaveCount(0);

  // The next card moves up, which on a wide screen puts its button under the finger.
  await doubleTap(
    distribution,
    queueCard(distribution, 1).getByRole("button", { name: "Mark distributed" }),
    distribution.getByRole("heading", { name: "Distributed (1)" }),
  );
  await queueCard(distribution, 2).getByRole("button", { name: "Undo confirm" }).click();
  await expect(cardRow(frontDesk, 2)).toContainText("Called back");
  await expect(cardRow(frontDesk, 1)).toContainText("Distributed");
});

test("Call back shows at once that it was pressed, before the server answers", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Walk" });
  await addCard(frontDesk, { familySize: 2, method: "East" });
  let answer = () => {};
  let saves = 0;
  await frontDesk.route("**/api/cards/*", async (route) => {
    saves++;
    await new Promise<void>((resolve) => (answer = resolve));
    await route.continue();
  });
  const row = cardRow(frontDesk, 1);

  await row.getByRole("button", { name: "Call back" }).click();
  const calling = row.getByRole("button", { name: "Calling back" });
  await expect(calling).toBeDisabled();
  await calling.click({ force: true });
  // The other card can still be called.
  await expect(cardRow(frontDesk, 2).getByRole("button", { name: "Call back" })).toBeEnabled();
  answer();
  await expect(row).toContainText("Called back");
  expect(saves).toBe(1);

  await row.getByRole("button", { name: "Undo call back" }).click();
  await expect(row.getByRole("button", { name: "Undoing" })).toBeDisabled();
  answer();
  await expect(row.getByRole("button", { name: "Call back" })).toBeEnabled();

  // Refused: the button can be pressed again.
  await frontDesk.unroute("**/api/cards/*");
  await frontDesk.route("**/api/cards/*", (route) =>
    route.fulfill({ status: 400, json: { error: "Refused for this test" } }),
  );
  await row.getByRole("button", { name: "Call back" }).click();
  await expect(frontDesk.getByText("Refused for this test")).toBeVisible();
  await expect(row.getByRole("button", { name: "Call back" })).toBeEnabled();
});

test("the front desk's note stays on a card in Distribution's list on the right", async ({
  signIn,
}) => {
  const long = "Wheelchair, needs help to load, parked behind the blue van by the far gate";
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Walk", other: long });
  await addCard(frontDesk, { familySize: 2, method: "East", other: "No milk" });
  await addCard(frontDesk, { familySize: 1, method: "Bus" });
  for (const number of [1, 2, 3]) {
    await cardRow(frontDesk, number).getByRole("button", { name: "Call back" }).click();
    await expect(queueCard(distribution, number)).toBeVisible();
  }
  await distribute(distribution, 1, { carts: [20] });
  await distribute(distribution, 3, { carts: [20] });
  await cardRow(frontDesk, 2).getByRole("button", { name: "Undo call back" }).click();
  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: /^Left without food/ }).click();
  await distribution.getByRole("button", { name: /^Yes/ }).first().click();

  const list = distribution.locator("section.panel", { hasText: "Distributed (2)" });
  const note = (number: number) =>
    list
      .locator("li")
      .filter({ has: distribution.locator(".ticket", { hasText: String(number) }) })
      .locator(".desk-note");
  await expect(note(1)).toHaveText(`Note: ${long}`);
  await expect(note(2)).toHaveText("Note: No milk");
  await expect(note(3)).toHaveCount(0);
  // A long note is cut at one line, and does not widen the list.
  const [cut, whole] = [await note(1).boundingBox(), await note(2).boundingBox()];
  expect(cut?.height).toBe(whole?.height);
  expect(
    await distribution.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).toBe(true);
});

test("each login's cards have their own color and name in every front desk's list", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Walk", initials: "AB" });
  await expect(cardRow(admin, 1)).toBeVisible();
  await addCard(admin, { familySize: 2, method: "East", initials: "AB" });

  const color = (page: Page, number: number) =>
    cardRow(page, number)
      .locator(".entered-by")
      .evaluate((label) => getComputedStyle(label).backgroundColor);
  for (const page of [frontDesk, admin]) {
    await expect(cardRow(page, 1).locator(".entered-by")).toHaveText("Intake: AB · front-desk");
    await expect(cardRow(page, 2).locator(".entered-by")).toHaveText("Intake: AB · pat");
    expect(await color(page, 1)).not.toBe(await color(page, 2));
  }
  expect(await color(frontDesk, 1)).toBe(await color(admin, 1));
  expect(await color(frontDesk, 2)).toBe(await color(admin, 2));

  // Kept when another login changes the card.
  await cardRow(admin, 1).getByRole("button", { name: "Call back" }).click();
  await expect(cardRow(frontDesk, 1)).toContainText("Called back");
  await expect(cardRow(frontDesk, 1).locator(".entered-by")).toHaveText("Intake: AB · front-desk");
});

test("the next family can be typed while the last card is still saving", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  let delayed = false;
  await frontDesk.route("**/api/shifts/*/cards", async (route) => {
    if (!delayed) {
      delayed = true;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    await route.continue();
  });

  await addCard(frontDesk, { familySize: 5, method: "East" });
  await addCard(frontDesk, { familySize: 9, method: "Walk", seniorBox: true });

  // The server numbers cards as they arrive, and the delayed one arrives second.
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();
  const row = (family: string) => frontDesk.locator("li.card-row").filter({ hasText: family });
  await expect(row("Family of 5").locator(".details")).toHaveText("East");
  await expect(row("Family of 9").locator(".details")).toHaveText("Walk, Senior Box");
});

test("a correction at distribution reaches the front desk live", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 5, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBack(frontDesk);

  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Correct details" }).click();
  await card.locator(".correct").getByLabel("# in Family").fill("2");
  await card.getByRole("button", { name: "Save correction" }).click();

  await expect(card).toContainText("Family of 2");
  await expect(card).toContainText("1 TEFAP bag");
  await expect(cardRow(frontDesk, 1).locator(".family")).toHaveText("Family of 2");
});

test("the correction form uses the volunteers' words", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Walk" });
  await callBack(frontDesk);

  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Correct details" }).click();
  const correct = card.locator(".correct");
  await expect(correct.getByText("Location or transport")).toBeVisible();
  await expect(correct.getByLabel("# in Family")).toHaveValue("3");
  await expect(correct.getByRole("button", { name: "Senior Box" })).toBeVisible();
});

test("a Family can't be distributed until every cart is weighed", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Bus" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBack(frontDesk);

  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Confirm" }).click();
  await card.getByRole("button", { name: "Mark distributed" }).click();
  // A stop, not a question: there is no way past it but to weigh the cart (ADR 0039).
  await expect(card.getByRole("alert")).toHaveText(
    "Weigh cart 1, then mark the Family distributed",
  );
  await expect(card.getByRole("button", { name: "Mark distributed anyway" })).toHaveCount(0);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();

  // A weight of 0 lb is no weight either.
  await fillCarts(card, ["0"]);
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(card.getByRole("alert")).toContainText("Weigh cart 1");

  await fillCarts(card, ["9"]);
  await expect(card.getByRole("alert")).toHaveText("");
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(distribution.getByRole("heading", { name: "Distributed (1)" })).toBeVisible();
  await expect(cardRow(distribution, 1)).toContainText("9 lb");
});

test("totals combine cards, partner Families and returned items at every station", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 12, method: "Walk", seniorBox: true });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBack(frontDesk);

  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Confirm" }).click();
  await fillCarts(card, ["10", "6.5", "4"]);
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(distribution.getByRole("heading", { name: "Distributed (1)" })).toBeVisible();

  const returned = distribution.locator("section", { hasText: "Returned items" });
  await returned.getByLabel("Weight (lb)").fill("3.5");
  await returned.getByRole("button", { name: "Add returned weight" }).click();
  await expect(distribution.getByRole("heading", { name: "Returned items (1)" })).toBeVisible();

  await addPartnerFamily(distribution, {
    partner: "Door Dash",
    number: 2,
    familySize: 4,
    carts: ["40"],
  });
  const doorDash = partnerRow(distribution, 2);
  await expect(doorDash).toContainText("Door Dash");
  await expect(doorDash).toContainText("Family of 4");
  await expect(doorDash).toContainText("40 lb");

  // Weights in hundredths must be accepted: a form once silently refused 9.25.
  await addPartnerFamily(distribution, {
    partner: "Helping Hands",
    number: 3,
    familySize: 2,
    carts: ["9.25"],
  });
  await expect(partnerRow(distribution, 3)).toContainText("Helping Hands");
  await expect(partnerRow(distribution, 3)).toContainText("9.25 lb");
  await expect(
    distribution.getByRole("heading", {
      name: "End of shift: Door Dash and Helping Hands (2)",
    }),
  ).toBeVisible();
  await expect(partnerPanel(distribution).locator(".error")).toHaveCount(0);

  // The front desk received the partner Families live.
  await frontDesk.getByRole("button", { name: "Totals" }).click();
  await expect(totalsRow(frontDesk, "Total # of families")).toContainText("3");
  await expect(totalsRow(frontDesk, "Families: Door Dash and Helping Hands")).toContainText("2");
  await expect(totalsRow(frontDesk, "Weight: Door Dash and Helping Hands")).toContainText(
    "49.25 lb",
  );
  await expect(totalsRow(frontDesk, "Total weight")).toContainText("69.75 lb");
  await expect(totalsRow(frontDesk, "Total return weight")).toContainText("3.5 lb");
  await expect(totalsRow(frontDesk, "Net weight")).toContainText("66.25 lb");
  await expect(totalsRow(frontDesk, "Total # of senior boxes")).toContainText("1");
});

test("a station acting on an outdated card is told to review it", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Around corner" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBack(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();

  // This station's live updates are dropped, so it keeps showing the old revision.
  const outdated = await signIn("distribution", { muteLive: true });
  await expect(outdated.getByRole("heading", { name: "Queue (1)" })).toBeVisible();

  await queueCard(distribution, 1).getByRole("button", { name: "Confirm" }).click();
  await expect(queueCard(distribution, 1).getByLabel("Cart 1 (lb)")).toBeVisible();

  await queueCard(outdated, 1).getByRole("button", { name: "Confirm" }).click();
  await expect(outdated.locator(".error")).toContainText("changed at another station");
  await expect(queueCard(outdated, 1).locator(".status")).toHaveText("Confirmed");
});

test("a station that loses its connection warns, then recovers the missed updates", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await distribution.context().setOffline(true);
  await distribution.evaluate(() => window.dispatchEvent(new Event("offline")));
  await callBack(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await distribution.context().setOffline(false);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible({
    timeout: 15000,
  });
});

test("a station left signed in overnight moves on to the new day", async ({
  browser,
  serverUrl,
  signIn,
}) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.clock.install({ time: new Date(2026, 10, 7, 20, 0) });
  await page.goto(serverUrl);
  await page.getByLabel("Username").fill("front-desk");
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Saturday, November 7")).toBeVisible();
  await openShift(page);
  // Closed, as the overnight close does in service; the test server has none. A shift left open
  // would be shown the next morning instead (ADR 0040, shift-rules.spec.ts).
  const distribution = await signIn("distribution");
  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: "Yes, close the shift" }).click();
  await expect(page.getByText("This shift is closed")).toBeVisible();

  // A resync for the old day that answers late must not bring the old shift back.
  await page.route("**/api/shifts?date=2026-11-07", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.clock.fastForward("03:59:45");
  await page.clock.fastForward("00:01:00");

  await expect(page.getByText("Sunday, November 8")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open today's shift" })).toBeVisible();
  // Still the new day once the late answer for the old day has arrived.
  await new Promise((resolve) => setTimeout(resolve, 1500));
  await expect(page.getByRole("button", { name: "Open today's shift" })).toBeVisible();
  await context.close();
});

test("wrong passwords are refused", async ({ signIn }) => {
  const page = await signIn("front-desk", { password: "not-the-password" });
  await expect(page.locator(".error")).toHaveText("Incorrect username or password");
});

test("signing out returns to the sign-in screen and stays signed out", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await frontDesk.getByRole("button", { name: "Sign out" }).click();
  await expect(frontDesk.getByLabel("Username")).toBeVisible();
  await frontDesk.reload();
  await expect(frontDesk.getByLabel("Username")).toBeVisible();
});

test("front desks saving at the same moment are given different numbers", async ({ signIn }) => {
  const first = await signIn("front-desk");
  const second = await signIn("front-desk");
  await openShift(first);
  await expect(second.getByRole("heading", { name: "New card" })).toBeVisible();
  for (const desk of [first, second]) {
    await expect(desk.getByLabel("Card #")).toHaveCount(0);
    await expect(desk.getByText("The card's number is given when you save it.")).toBeVisible();
  }

  await Promise.all([
    addCard(first, { familySize: 3, method: "Walk" }),
    addCard(second, { familySize: 4, method: "Bus" }),
  ]);

  // Each desk is told its own number, and the two are different.
  const given = async (desk: Page) => Number(await desk.locator(".saved .ticket").textContent());
  await expect(first.locator(".saved .ticket")).toBeVisible();
  await expect(second.locator(".saved .ticket")).toBeVisible();
  expect([await given(first), await given(second)].sort((a, b) => a - b)).toEqual([1, 2]);

  // Both desks list both cards, and each highlights only the one it saved last.
  for (const desk of [first, second]) {
    await expect(desk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();
    await expect(desk.locator("li.made-here")).toHaveCount(1);
  }
  await expect(first.locator("li.made-here .family")).toHaveText("Family of 3");
  await expect(second.locator("li.made-here .family")).toHaveText("Family of 4");
});

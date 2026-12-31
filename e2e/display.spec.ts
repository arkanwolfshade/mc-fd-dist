import type { Locator, Page } from "@playwright/test";
import { addCard, callBack, cardRow, expect, openShift, queueCard, test } from "./fixtures.js";

// The wall display in the distribution room. See ADR 0033.
test.use({ withDisplay: true });

function group(wall: Page, name: "Confirmed" | "Called back"): Locator {
  // By the start of the heading: the hint of one group holds the name of the other.
  const heading = wall.getByRole("heading", { level: 2, name: new RegExp(`^${name} `) });
  return wall.locator("section.wall-group").filter({ has: heading });
}

function numbers(wall: Page, name: "Confirmed" | "Called back"): Locator {
  return group(wall, name).locator(".ticket");
}

test("the wall lists the queue in the order families were called, confirmed apart from called", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const wall = await signIn("wall");

  await expect(wall.getByRole("heading", { level: 1, name: "Distribution queue" })).toBeVisible();
  await expect(wall.getByText("No shift is open today")).toBeVisible();

  await openShift(frontDesk);
  await expect(wall.getByText("No families are waiting")).toBeVisible();

  for (const number of [1, 2, 3]) {
    await addCard(frontDesk, {
      familySize: 8,
      method: "East",
      seniorBox: number === 1,
      other: "allergic to peanuts",
    });
    await expect(frontDesk.getByRole("heading", { name: `Cards (${number})` })).toBeVisible();
  }
  await expect(wall.getByText("No families are waiting")).toBeVisible();

  for (const number of [3, 1, 2]) {
    await frontDesk.getByRole("button", { name: `Call back card ${number}`, exact: true }).click();
  }
  await expect(numbers(wall, "Called back")).toHaveText(["3", "1", "2"]);
  await expect(numbers(wall, "Confirmed")).toHaveCount(0);
  await expect(group(wall, "Called back")).toContainText("Not yet confirmed");

  await queueCard(distribution, 3).getByRole("button", { name: "Confirm card 3" }).click();
  await expect(numbers(wall, "Confirmed")).toHaveText(["3"]);
  await expect(numbers(wall, "Called back")).toHaveText(["1", "2"]);

  // What a volunteer needs to stage the carts, and nothing that says who the Family is.
  const first = wall
    .locator(".wall-row")
    .filter({ has: wall.locator(".ticket", { hasText: /^1$/ }) });
  await expect(first).toContainText("8 people");
  await expect(first).toContainText("2 carts");
  await expect(first.locator(".wall-badge")).toHaveText(["2 TEFAP bags", "Senior Box"]);
  await expect(first.locator(".wall-note-text")).toHaveText("East · allergic to peanuts");
  await expect(wall.getByRole("main")).not.toContainText("Intake");

  // A family served leaves the wall.
  await expect(group(wall, "Confirmed")).toContainText("Confirmed (1)");
});

// Creates and calls cards through the API, so a test can set up many quickly.
async function calledCards(
  page: Page,
  serverUrl: string,
  cards: { familySize: number; boxes: boolean; other: string }[],
): Promise<void> {
  const today = await page.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
  });
  const shift = await (await page.request.get(`${serverUrl}api/shifts?date=${today}`)).json();
  for (const [index, fields] of cards.entries()) {
    const number = index + 1;
    const created = await page.request.post(`${serverUrl}api/shifts/${shift.id}/cards`, {
      data: {
        clientId: crypto.randomUUID(),
        number,
        familySize: fields.familySize,
        arrivalMethod: "Walk",
        seniorBox: fields.boxes,
        cheese: fields.boxes,
        other: fields.other,
        intakeInitials: "AB",
      },
    });
    expect(created.ok(), `creating card ${number}`).toBe(true);
    const card = await created.json();
    const called = await page.request.patch(`${serverUrl}api/cards/${card.id}`, {
      data: { revision: card.revision, status: "called" },
    });
    expect(called.ok(), `calling card ${number}`).toBe(true);
  }
}

const LONG_NOTE = "Needs help carrying to the car, uses a walker, and is parked on the far side";

test("the wall shows a note on one line, and says to see the device when it is cut", async ({
  signIn,
  serverUrl,
}) => {
  const frontDesk = await signIn("front-desk");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  await calledCards(frontDesk, serverUrl, [
    { familySize: 2, boxes: false, other: "Walker" },
    { familySize: 2, boxes: false, other: LONG_NOTE },
    { familySize: 2, boxes: false, other: "  " },
  ]);
  const rows = wall.locator(".wall-row");
  await expect(rows).toHaveCount(3);

  // One bag is said in the singular, and a card with no boxes still shows its bags.
  await expect(rows.nth(0).locator(".wall-badge")).toHaveText(["1 TEFAP bag"]);
  await expect(rows.nth(0).locator(".wall-note")).toHaveText("Walk · Walker");
  await expect(rows.nth(1).locator(".wall-note-text")).toHaveText(`Walk · ${LONG_NOTE}`);
  await expect(rows.nth(1).locator(".wall-note")).toContainText("See device");
  await expect(rows.nth(2).locator(".wall-note")).toHaveText("Walk");
});

test("a note corrected at distribution changes on the wall", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk", other: "Wheelchair" });
  await callBack(frontDesk);
  await expect(wall.locator(".wall-note")).toHaveText("Walk · Wheelchair");

  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Correct details" }).click();
  await card.getByLabel("Note for distribution").fill("Walker");
  await card.getByRole("button", { name: "Save correction" }).click();

  await expect(wall.locator(".wall-note")).toHaveText("Walk · Walker");
});

test("five of the fullest rows fit, each inside its own space", async ({ signIn, serverUrl }) => {
  const frontDesk = await signIn("front-desk");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  await calledCards(
    frontDesk,
    serverUrl,
    // With and without a note after the place.
    Array.from({ length: 5 }, (_, i) => ({
      familySize: 13,
      boxes: true,
      other: i % 2 === 0 ? LONG_NOTE : "",
    })),
  );
  await expect(group(wall, "Called back")).toContainText("Called back (5)");

  await expect(wall.locator(".wall-row")).toHaveCount(5);
  await expect(wall.locator(".wall-row").first().locator(".wall-badge")).toHaveText([
    "3 TEFAP bags",
    "Senior Box",
    "Cheese",
  ]);
  await expect(wall.locator(".wall-more")).toHaveCount(0);
  const spills = await wall.locator(".wall-row").evaluateAll(
    (rows) =>
      rows.filter((row) => {
        const box = row.getBoundingClientRect();
        return [...row.querySelectorAll("*")].some((part) => {
          const inner = part.getBoundingClientRect();
          // The note's text is allowed to run on: it is clipped to its line.
          if (part.classList.contains("wall-note-text")) return false;
          return inner.bottom > box.bottom + 1 || inner.right > box.right + 1;
        });
      }).length,
  );
  expect(spills).toBe(0);
  // A long note must not widen its column and push the other off the screen.
  const widths = await wall
    .locator("section.wall-group")
    .evaluateAll((groups) => groups.map((part) => part.getBoundingClientRect().width));
  expect(widths).toHaveLength(2);
  const [left = 0, right = Infinity] = widths;
  expect(Math.abs(left - right)).toBeLessThan(2);
});

test("the wall drops a card an admin deletes", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 4, method: "East" });
  await callBack(frontDesk);
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);

  await cardRow(admin, 1).getByRole("button", { name: "Delete" }).click();
  await cardRow(admin, 1).getByRole("button", { name: "Yes, delete" }).click();

  await expect(wall.getByText("No families are waiting")).toBeVisible();
  await expect(wall.getByRole("main")).not.toContainText("Deleted");
});

test("the wall gives its last place to a count of those further back", async ({
  signIn,
  serverUrl,
}) => {
  const frontDesk = await signIn("front-desk");
  const wall = await signIn("wall");
  await openShift(frontDesk);

  const today = await frontDesk.evaluate(() => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
  });
  const shift = await (await frontDesk.request.get(`${serverUrl}api/shifts?date=${today}`)).json();
  const CALLED = 30;
  for (let number = 1; number <= CALLED; number++) {
    const created = await frontDesk.request.post(`${serverUrl}api/shifts/${shift.id}/cards`, {
      data: {
        clientId: crypto.randomUUID(),
        number,
        familySize: 3,
        arrivalMethod: "Walk",
        seniorBox: false,
        cheese: false,
        other: "",
        intakeInitials: "AB",
      },
    });
    expect(created.ok(), `creating card ${number}`).toBe(true);
    const card = await created.json();
    const called = await frontDesk.request.patch(`${serverUrl}api/cards/${card.id}`, {
      data: { revision: card.revision, status: "called" },
    });
    expect(called.ok(), `calling card ${number}`).toBe(true);
  }

  // Read the list only once the wall has heard of every family, so a slow update is not
  // mistaken for a missing one.
  await expect(group(wall, "Called back")).toContainText(`Called back (${CALLED})`);

  const more = wall.locator(".wall-more");
  await expect(more).toHaveText(/^\+\d+ more waiting$/);
  const hidden = Number((await more.innerText()).match(/\d+/)?.[0]);
  const shown = await numbers(wall, "Called back").allInnerTexts();

  // The front of the queue is what shows, in order, with nobody lost.
  expect(shown.length).toBeGreaterThan(3);
  expect(shown).toEqual(shown.map((_, index) => String(index + 1)));
  expect(shown.length + hidden).toBe(CALLED);
  await expect(group(wall, "Called back")).toContainText(`Called back (${CALLED})`);
});

test("the wall hides the queue when it cannot be trusted, and shows it again when the connection returns", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const wall = await signIn("wall", { installClock: true });
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await frontDesk.getByRole("button", { name: "Call back card 1", exact: true }).click();
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);

  // The wall reloads every 30 seconds. With that failing, it is forgiven for 20 seconds more.
  await wall.route("**/api/display*", (route) => route.abort());
  await wall.clock.fastForward(31_000);
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);
  await wall.clock.fastForward(21_000);

  await expect(wall.getByRole("alert")).toContainText("Not connected");
  await expect(wall.getByRole("alert")).toContainText("Last updated");
  await expect(wall.getByRole("alert")).toContainText("Check the devices.");
  await expect(wall.locator(".ticket")).toHaveCount(0);

  await wall.unroute("**/api/display*");
  await wall.clock.fastForward(31_000);
  await expect(wall.getByRole("alert")).toHaveCount(0);
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);
});

test("a reload answered late does not wipe a change the wall heard while it was waiting", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  for (const number of [1, 2, 3]) {
    await addCard(frontDesk, { familySize: 2, method: "Walk" });
    await expect(frontDesk.getByRole("heading", { name: `Cards (${number})` })).toBeVisible();
  }
  await frontDesk.getByRole("button", { name: "Call back card 1", exact: true }).click();
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);

  // The next reload asks the server now, but the wall is told the answer only when released.
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let taken!: () => void;
  const snapshotTaken = new Promise<void>((resolve) => {
    taken = resolve;
  });
  await wall.route("**/api/display*", async (route) => {
    const response = await route.fetch();
    taken();
    await held;
    await route.fulfill({ response });
  });
  await wall.evaluate(() => window.dispatchEvent(new Event("online")));
  await snapshotTaken;

  // A family is called after the server answered, so the answer does not include them.
  await frontDesk.getByRole("button", { name: "Call back card 2", exact: true }).click();
  await expect(numbers(wall, "Called back")).toHaveText(["1", "2"]);

  const answered = wall.waitForResponse((response) => response.url().includes("/api/display"));
  release();
  await answered;

  // Another change arrives after the old answer, which shows what the old answer left behind.
  await frontDesk.getByRole("button", { name: "Call back card 3", exact: true }).click();
  await expect(numbers(wall, "Called back")).toHaveText(["1", "2", "3"]);
});

test("the wall signs out only after a second answer, and covers no family while it asks", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await callBack(frontDesk);
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);

  const signOut = wall.getByRole("button", { name: "Sign out", exact: true });
  await signOut.click();
  const question = await wall.locator(".wall-signout").boundingBox();
  const list = await wall.locator(".wall-list").last().boundingBox();
  expect(question!.y).toBeGreaterThanOrEqual(list!.y + list!.height - 1);

  await wall.getByRole("button", { name: "Cancel" }).click();
  await expect(signOut).toBeFocused();
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);

  await signOut.click();
  await wall.getByRole("button", { name: "Yes, sign out" }).click();
  await expect(wall.getByLabel("Username")).toBeVisible();
  await wall.reload();
  await expect(wall.getByLabel("Username")).toBeVisible();
});

test("a sign-out question nobody answers goes away", async ({ signIn }) => {
  const wall = await signIn("wall", { installClock: true });
  await wall.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(wall.getByRole("button", { name: "Cancel" })).toBeFocused();

  await wall.clock.fastForward(11_000);
  await expect(wall.getByRole("button", { name: "Yes, sign out" })).toHaveCount(0);
  await expect(wall.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
});

test("a sign-out that fails says so and leaves the wall signed in", async ({ signIn }) => {
  const wall = await signIn("wall", { installClock: true });
  await expect(wall.getByText("No shift is open today")).toBeVisible();
  await wall.route("**/api/logout", (route) => route.abort());
  await wall.getByRole("button", { name: "Sign out", exact: true }).click();
  await wall.getByRole("button", { name: "Yes, sign out" }).click();
  await expect(wall.getByRole("status")).toHaveText("Could not sign out. Try again.");
  await expect(wall.getByText("No shift is open today")).toBeVisible();

  // The next reload clears it, so it does not stay on the wall.
  await wall.clock.fastForward(31_000);
  await expect(wall.getByRole("status")).toHaveText("");
});

test.describe("on a released server", () => {
  test.use({ release: "v9.9.9" });

  test("the wall names the release it is running in a corner", async ({ signIn }) => {
    const wall = await signIn("wall");
    await expect(wall.locator(".wall-version")).toHaveText("v9.9.9 · development");
  });
});

test("an admin opens the wall in a tab of its own, sees the live queue, and closes it", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk", other: "Walker" });

  await expect(admin.getByRole("navigation", { name: "Screens" }).getByRole("button")).toHaveText([
    "Front desk",
    "Distribution",
    "Wall (opens in a new tab)",
    "Totals",
    "Admin",
    "Help",
  ]);

  const opened = admin.waitForEvent("popup");
  await admin.getByRole("button", { name: "Wall (opens in a new tab)" }).click();
  const wall = await opened;
  await expect(wall.getByText("No families are waiting")).toBeVisible();

  await callBack(frontDesk);
  await expect(numbers(wall, "Called back")).toHaveText(["1"]);
  await expect(wall.locator(".wall-note")).toHaveText("Walk · Walker");

  // Signing out here would sign the admin out of the other tab too.
  await expect(wall.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  const closed = wall.waitForEvent("close");
  await wall.getByRole("button", { name: "Close" }).click();
  await closed;
  await expect(admin.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("a wall opened by its address closes to the admin's screens, and a station gets its own", async ({
  signIn,
  serverUrl,
}) => {
  const admin = await signIn("pat");
  await admin.goto(`${serverUrl}?view=wall`);
  await admin.getByRole("button", { name: "Close" }).click();
  await expect(admin.locator(".station-name")).toHaveText("Admin");

  const frontDesk = await signIn("front-desk");
  await expect(frontDesk.getByRole("button", { name: /^Wall/ })).toHaveCount(0);
  await frontDesk.goto(`${serverUrl}?view=wall`);
  await expect(frontDesk.locator(".station-name")).toHaveText("Front desk");
});

test("the wall marks its two groups with the same icons and colors as the stations", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  for (const familySize of [2, 3]) {
    await addCard(frontDesk, { familySize, method: "Walk" });
    await callBack(frontDesk);
  }
  await queueCard(distribution, 1).getByRole("button", { name: "Confirm card 1" }).click();

  for (const [name, number] of [
    ["Confirmed", 1],
    ["Called back", 2],
  ] as const) {
    const onWall = group(wall, name).locator("h2 .state");
    const atStation = queueCard(distribution, number).locator(".state");
    await expect(onWall).toContainText(name);
    expect(await onWall.locator("svg").innerHTML()).toBe(
      await atStation.locator("svg").innerHTML(),
    );
    const color = await atStation.evaluate((node) => getComputedStyle(node).backgroundColor);
    await expect(onWall).toHaveCSS("background-color", color);
  }
});

// See ADR 0060.
test("the wall names where each Family is, Door Dash and Helping Hands", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const wall = await signIn("wall");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Helping Hands" });
  await callBack(frontDesk);
  await expect(wall.locator(".wall-row")).toContainText("Helping Hands");
  await addCard(frontDesk, { familySize: 2, method: "Around corner" });
  await callBack(frontDesk);
  await expect(wall.locator(".wall-row").nth(1).locator(".wall-note")).toHaveText("Around corner");
});

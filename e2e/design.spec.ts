import type { Page } from "@playwright/test";
import {
  addCard,
  callBack,
  cardRow,
  distribute,
  expect,
  LOST,
  openPartnerPanel,
  openShift,
  partnerPanel,
  queueCard,
  test,
} from "./fixtures.js";

function today(): string {
  return new Date().toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

test("the header names the station and the day in words", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const bar = frontDesk.locator(".bar");
  await expect(bar.locator(".station-name")).toHaveText("Front desk");
  await expect(bar.locator(".station-date")).toHaveText(today());
  await expect(bar.locator(".connection")).toHaveText("Connected");

  const distribution = await signIn("distribution");
  await expect(distribution.locator(".station-name")).toHaveText("Distribution");

  await frontDesk.context().setOffline(true);
  await expect(bar.locator(".connection")).toHaveText("Offline", LOST);
});

test("no card number is shown before saving, but a number typed offline is", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk", { muteLive: true });
  await openShift(frontDesk);
  await expect(frontDesk.locator(".next-card .ticket")).toHaveCount(0);
  await expect(frontDesk.getByLabel("Card #")).toHaveCount(0);
  await expect(frontDesk.getByText("The card's number is given when you save it.")).toBeVisible();

  await frontDesk.context().setOffline(true);
  const next = frontDesk.locator(".next-card .ticket");
  await frontDesk.getByLabel("Card #").fill("7");
  await expect(next).toHaveText("7");
  await expect(frontDesk.getByRole("button", { name: "Save card 7" })).toBeVisible();
});

test("a saved card is confirmed with its number and details", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 5, method: "East", seniorBox: true });
  await expect(frontDesk.locator(".saved")).toHaveText(
    "1 Saved: give the Family card 1. Family of 5, East, Senior Box",
  );
});

test("each card in the line shows its ticket, family and status", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 9, method: "Walk", seniorBox: true, cheese: true });
  const row = cardRow(frontDesk, 1);
  await expect(row.locator(".family")).toHaveText("Family of 9");
  await expect(row.locator(".details")).toHaveText("Walk, Senior Box and Cheese");
  await expect(row.locator(".status")).toHaveText("Waiting");
});

test("distribution sees what to give on its own line", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 6, method: "Bus", seniorBox: true, cheese: true });
  await callBack(frontDesk);

  const card = queueCard(distribution, 1);
  await expect(card.locator(".give li")).toHaveText([
    "2 TEFAP bags",
    "Senior Box",
    "Cheese",
    "Extra meat, deli or bakery",
  ]);
  await expect(card.getByRole("button", { name: "Confirm card 1" })).toBeVisible();
  await expect(card.locator(".queue-head")).toContainText("Intake: AB");
});

test("signing out is a quiet link, not a tab", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await expect(frontDesk.locator(".tabs").getByRole("button", { name: "Sign out" })).toHaveCount(0);
  await expect(frontDesk.locator(".bar .signout")).toHaveText("Sign out");
});

test("on a wide screen the family size and TEFAP bags share a row", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  const size = await frontDesk.getByLabel("# in Family").boundingBox();
  const bags = await frontDesk.locator(".tefap").boundingBox();
  expect(bags?.y).toBeLessThan((size?.y ?? 0) + (size?.height ?? 0));
});

test("the intake operator is asked first, above the family size", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  const operator = await frontDesk.getByRole("group", { name: "Intake operator" }).boundingBox();
  const size = await frontDesk.getByLabel("# in Family").boundingBox();
  expect(operator?.y).toBeLessThan(size?.y ?? 0);
});

// The ? is on the field's name line, right after the name, not across the row (ADR 0038).
test("each help button sits right after the name of what it explains", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  for (const [name, title] of [
    ["Intake operator", "Whose initials to enter"],
    ["For seniors", "Boxes for seniors"],
  ]) {
    // The name is the line's first child; the popout's own text also mentions it.
    const nameText = frontDesk.locator(".name-line > :first-child", { hasText: name });
    const words = await nameText.boundingBox();
    const label = await nameText.locator("..").boundingBox();
    const help = await frontDesk
      .getByRole("button", { name: `Help: ${title}`, exact: true })
      .boundingBox();
    // Within a few pixels of the name's end, and on its line.
    expect(help?.x ?? 0, name).toBeLessThan((words?.x ?? 0) + (words?.width ?? 0) + 12);
    expect(help?.y ?? 0, name).toBeGreaterThanOrEqual((label?.y ?? 0) - 0.5);
    expect((help?.y ?? 0) + (help?.height ?? 0), name).toBeLessThanOrEqual(
      (label?.y ?? 0) + (label?.height ?? 0) + 0.5,
    );
  }
});

// The vertical middle of a piece of text in the page, wherever it sits in the markup.
async function textMiddle(page: Page, text: string): Promise<number> {
  return page.evaluate((wanted) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.textContent?.trim() === wanted) {
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        return box.top + box.height / 2;
      }
    }
    throw new Error(`no text "${wanted}"`);
  }, text);
}

test("field names in a row sit level, whether or not they have a help button", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  const size = await textMiddle(frontDesk, "# in Family");
  expect(Math.abs((await textMiddle(frontDesk, "TEFAP bags")) - size)).toBeLessThan(2);
});

test("the TEFAP bags are shown like distribution's Give line, level with the fields", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await frontDesk.getByLabel("# in Family").fill("6");
  const bags = frontDesk.locator(".tefap .count");
  await expect(bags).toHaveText("2");
  const count = await bags.boundingBox();
  const size = await frontDesk.getByLabel("# in Family").boundingBox();
  expect(count?.y).toBe(size?.y);
  expect(count?.height).toBe(size?.height);
});

test("a box button that cannot be tapped says why", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  const boxes = frontDesk.getByRole("group", { name: "For seniors" });
  await expect(boxes).toContainText("Cheese comes only with a senior box.");
  await boxes.getByRole("button", { name: "Senior Box" }).click();
  await expect(boxes.locator(".hint")).toHaveCount(0);

  const panel = await openPartnerPanel(distribution);
  await panel.getByRole("button", { name: "Door Dash", exact: true }).click();
  await expect(panel).toContainText("Door Dash Families don't get a Senior Box.");
});

test("Call back is the front desk's main button on a waiting card", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "Bus" });
  const row = cardRow(frontDesk, 1);
  await expect(row.getByRole("button", { name: "Call back card 1" })).toHaveClass("primary");
  await expect(row.getByRole("button", { name: /^Correct details/ })).not.toHaveClass("primary");
});

test("distribution's Distributed list says what it will hold while empty", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  const done = distribution.locator("section.panel", { hasText: "Distributed (" });
  await expect(done.locator(".notice")).toHaveText(
    "Families marked distributed or left without food are listed here.",
  );
});

test("Door Dash and Helping Hands start closed, and open with a tap", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  const panel = partnerPanel(distribution);
  const heading = panel.getByRole("heading", {
    name: "End of shift: Door Dash and Helping Hands (0)",
  });
  await expect(heading).toBeVisible();
  await expect(panel.getByRole("button", { name: "Door Dash", exact: true })).toBeHidden();
  await heading.click();
  await expect(panel.getByRole("button", { name: "Door Dash", exact: true })).toBeVisible();
});

test("an admin's list of shifts names each day in words, with its status apart", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  const row = admin
    .locator("section.panel")
    .filter({ has: admin.getByRole("heading", { name: "Shifts and reports" }) })
    .locator("li");
  await expect(row.locator(".who strong")).toHaveText(`${today()}, ${new Date().getFullYear()}`);
  await expect(row.locator(".who .details")).toHaveText("0 families · 0 lb net");
  await expect(row.locator(".status")).toHaveText("Open");
});

test("the browser's own bar uses the app's green, and its paper while loading", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const go = await frontDesk.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--go").trim(),
  );
  await expect(
    frontDesk.locator('meta[name="theme-color"][media="(prefers-color-scheme: light)"]'),
  ).toHaveAttribute("content", go);
  await expect(
    frontDesk.locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]'),
  ).toHaveAttribute("content", "#1e2823");
  const manifest = (await (
    await frontDesk.request.get(new URL("/manifest.webmanifest", frontDesk.url()).href)
  ).json()) as { theme_color: string; background_color: string };
  expect(manifest.theme_color).toBe(go);
  expect(manifest.background_color).toBe("#eaefea");
});

test("on a wide screen distribution's queue gets the wide column", async ({ signIn }) => {
  const distribution = await signIn("distribution");
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  const queue = await distribution.locator("section.panel", { hasText: "Queue (" }).boundingBox();
  const done = await distribution
    .locator("section.panel", { hasText: "Distributed (" })
    .boundingBox();
  const finish = await distribution.locator("section.panel", { hasText: "Finish" }).boundingBox();
  expect(queue?.width ?? 0).toBeGreaterThan((done?.width ?? 0) * 1.5);
  // Everything else shares the narrow column beside it.
  expect(finish?.x).toBe(done?.x);
  expect(done?.x ?? 0).toBeGreaterThan(queue?.x ?? 0);
});

// The browser shows them only under the pointer, so nobody knew they were there. See issue #215.
test("a number field shows its arrows before the pointer reaches it", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  test.skip(
    await frontDesk.evaluate(() => matchMedia("(pointer: coarse)").matches),
    "A touch screen has a number pad instead of arrows",
  );
  await openShift(frontDesk);
  const size = frontDesk.getByLabel("# in Family");
  const box = (await size.boundingBox())!;
  const slice = (x: number) =>
    frontDesk.screenshot({ clip: { x, y: box.y + 8, width: 24, height: box.height - 16 } });

  // An empty field is blank in the middle, so its end differs only if the arrows are drawn.
  expect(await slice(box.x + box.width - 30)).not.toEqual(await slice(box.x + box.width / 2));

  await frontDesk.mouse.click(box.x + box.width - 18, box.y + box.height * 0.35);
  await expect(size).toHaveValue("1");
});

// The browser takes it as a press of the arrows, so a Family of 4 was saved as a Family of 1.
test("scrolling over a number field moves the page, not the number", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  const size = frontDesk.getByLabel("# in Family");
  await size.fill("4");
  await size.hover();
  await frontDesk.mouse.wheel(0, 100);
  await expect
    .poll(async () => [await size.inputValue(), await frontDesk.evaluate(() => scrollY > 0)])
    .toEqual(["4", true]);
});

test("the arrow keys change a number field, but a number pad's digits do not", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  const size = frontDesk.getByLabel("# in Family");
  // The 2 of a number pad is a down arrow while Num Lock is off, and used to enter a 1.
  await size.press("Numpad2");
  await expect(size).toHaveValue("");
  await size.fill("4");
  await size.press("ArrowUp");
  await expect(size).toHaveValue("5");
  await size.press("ArrowDown");
  await expect(size).toHaveValue("4");
});

// The states used to share one dot, and two of them one green. See ADR 0059.
test("each state of a card has its own icon and a label in its own color", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  for (const familySize of [1, 2, 3, 4, 5, 6]) {
    await addCard(frontDesk, { familySize, method: "Walk" });
  }
  for (const number of [2, 3, 4]) {
    await cardRow(frontDesk, number)
      .getByRole("button", { name: /^Call back/ })
      .click();
  }
  await queueCard(distribution, 3).getByRole("button", { name: "Confirm card 3" }).click();
  await distribute(distribution, 4, { carts: [40] });
  await distribution.getByRole("button", { name: "Close shift" }).click();
  const left = distribution.locator(".unserved > li").filter({ hasText: "Family of 5" });
  await left.getByRole("button", { name: "Left without food" }).click();
  await left.getByRole("button", { name: "Yes, left without food" }).click();
  await admin.getByRole("button", { name: "Front desk", exact: true }).click();
  await cardRow(admin, 6).getByRole("button", { name: "Delete" }).click();
  await cardRow(admin, 6).getByRole("button", { name: "Yes, delete" }).click();

  const states = ["Waiting", "Called back", "Confirmed", "Distributed", "Left without food"];
  const seen = { icons: new Set<string>(), colors: new Set<string>() };
  for (const [index, words] of [...states, "Deleted"].entries()) {
    const label = cardRow(frontDesk, index + 1).locator(".status");
    await expect(label).toHaveText(words);
    // The word says the same, so a screen reader skips the picture.
    await expect(label.locator("svg")).toHaveAttribute("aria-hidden", "true");
    seen.icons.add(await label.locator("svg").innerHTML());
    seen.colors.add(await label.evaluate((node) => getComputedStyle(node).backgroundColor));
  }
  expect(seen.icons.size).toBe(6);
  // The last two are both gray: the card is finished.
  expect(seen.colors.size).toBe(5);
});

import { execFileSync } from "node:child_process";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import {
  addCard,
  addPartnerFamily,
  callBack,
  cardRow,
  expect,
  LOST,
  fillCarts,
  openShift,
  partnerPanel,
  partnerRow,
  queueCard,
  test,
  totalsRow,
} from "./fixtures.js";

// Waits until the service worker controls the page, so that a reload works offline.
async function waitForOfflineReady(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
      });
    }
  });
}

test("a card entered during an outage waits on the device, then reaches distribution once", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 5, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  await frontDesk.context().setOffline(true);
  await expect(frontDesk.getByText("Connection lost")).toBeVisible(LOST);

  // Offline, nothing can give the card a number, so it is typed from the stack. See ADR 0049.
  await expect(frontDesk.getByLabel("Card #")).toHaveAttribute("required", "");
  await addCard(frontDesk, { familySize: 2, method: "Walk", number: 2 });
  await expect(frontDesk.locator(".pending-card .ticket")).toHaveText("2");
  await expect(frontDesk.locator(".pending-card")).toContainText("waiting to send");
  await expect(frontDesk.getByText("1 entry waiting to send")).toBeVisible();

  await frontDesk.context().setOffline(false);
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible({
    timeout: 15000,
  });
  await expect(frontDesk.getByText("waiting to send")).toHaveCount(0);

  await callBack(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();
  await expect(queueCard(distribution, 2)).toContainText("Family of 2");
});

test("a card waiting to send cannot be called forward yet", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);

  await frontDesk.context().setOffline(true);
  await addCard(frontDesk, { familySize: 2, method: "Walk", number: 1 });
  await expect(frontDesk.locator(".pending-card")).toBeVisible();
  await expect(frontDesk.getByRole("button", { name: "Call back" })).toHaveCount(0);
});

test("several changes to one card during an outage all arrive", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  // A Family of 8 has two carts.
  await addCard(frontDesk, { familySize: 8, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBack(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (1)" })).toBeVisible();

  await distribution.context().setOffline(true);
  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Confirm" }).click();
  await expect(card.locator(".status")).toHaveText("Confirmed");
  await fillCarts(card, ["12.5", "8"]);
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(distribution.getByRole("heading", { name: "Distributed (1)" })).toBeVisible();
  await expect(distribution.getByText("2 entries waiting to send")).toBeVisible();
  await expect(distribution.getByText("20.5 lb")).toBeVisible();

  // Nothing has reached the front desk yet.
  await expect(frontDesk.locator(".status")).toHaveText("Called back");

  await distribution.context().setOffline(false);
  await expect(frontDesk.locator(".status")).toHaveText("Distributed", { timeout: 15000 });
  await expect(distribution.getByText("waiting to send")).toHaveCount(0);
  await expect(distribution.locator(".error")).toHaveCount(0);

  await frontDesk.getByRole("button", { name: "Totals" }).click();
  await expect(totalsRow(frontDesk, "Total weight")).toContainText("20.5 lb");
});

test("returned items and partner Families entered during an outage are sent later", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await distribution.context().setOffline(true);
  const returned = distribution.locator("section", { hasText: "Returned items" });
  await returned.getByLabel("Weight (lb)").fill("3.5");
  await returned.getByRole("button", { name: "Add returned weight" }).click();
  await expect(returned.getByText("3.5 lb · waiting to send")).toBeVisible();

  await addPartnerFamily(distribution, {
    partner: "Door Dash",
    number: 1,
    familySize: 4,
    carts: ["40"],
  });
  const partners = partnerPanel(distribution);
  await expect(partnerRow(distribution, 1)).toContainText("Door Dash");
  await expect(partnerRow(distribution, 1)).toContainText("waiting to send");

  await distribution.context().setOffline(false);
  await expect(returned.getByRole("button", { name: "Remove" })).toBeVisible({ timeout: 15000 });
  await expect(partners).not.toContainText("waiting to send", { timeout: 15000 });
  await expect(partnerRow(distribution, 1)).toContainText("40 lb");

  await frontDesk.getByRole("button", { name: "Totals" }).click();
  await expect(totalsRow(frontDesk, "Total return weight")).toContainText("3.5 lb");
  await expect(totalsRow(frontDesk, "Total weight")).toContainText("40 lb");
});

test("the app reloads during an outage and keeps what is waiting", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await waitForOfflineReady(frontDesk);

  await frontDesk.context().setOffline(true);
  await addCard(frontDesk, { familySize: 2, method: "Walk", number: 1 });
  await expect(frontDesk.locator(".pending-card")).toBeVisible();

  await frontDesk.reload();

  await expect(frontDesk.getByRole("heading", { name: "New card" })).toBeVisible();
  await expect(frontDesk.locator(".pending-card .ticket")).toHaveText("1");
  await expect(frontDesk.getByLabel("Username")).toHaveCount(0);

  await frontDesk.context().setOffline(false);
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible({
    timeout: 15000,
  });
  await expect(frontDesk.getByText("waiting to send")).toHaveCount(0);
});

test("two windows on one station keep each other's waiting cards", async ({
  signIn,
  serverUrl,
}) => {
  const first = await signIn("front-desk");
  await openShift(first);
  await waitForOfflineReady(first);
  const second = await first.context().newPage();
  await second.goto(serverUrl);
  await expect(second.getByRole("heading", { name: "New card" })).toBeVisible();

  await first.context().setOffline(true);
  await addCard(first, { familySize: 2, method: "Walk", number: 1 });
  await expect(first.locator(".pending-card .ticket")).toHaveText("1");
  await addCard(second, { familySize: 3, method: "Walk", number: 2 });
  await expect(second.locator(".pending-card .ticket")).toHaveText("2");

  // Closing a window leaves only what is stored on the device.
  await first.close();
  await second.reload();
  await expect(second.locator(".pending-card .ticket")).toHaveText(["1", "2"]);

  await second.context().setOffline(false);
  await expect(second.getByRole("heading", { name: "Cards (2)" })).toBeVisible({
    timeout: 15000,
  });
  await expect(second.getByText("waiting to send")).toHaveCount(0);
});

test("two windows that reconnect together leave nothing behind to send again", async ({
  signIn,
  serverUrl,
}) => {
  const first = await signIn("front-desk");
  await openShift(first);
  const second = await first.context().newPage();
  await second.goto(serverUrl);
  await expect(second.getByRole("heading", { name: "New card" })).toBeVisible();

  await first.context().setOffline(true);
  await addCard(first, { familySize: 2, method: "Walk", number: 1 });
  await expect(first.locator(".pending-card")).toBeVisible();
  await addCard(second, { familySize: 3, method: "Walk", number: 2 });
  await expect(second.locator(".pending-card")).toBeVisible();

  await first.context().setOffline(false);
  for (const window of [first, second]) {
    await expect(window.getByRole("heading", { name: "Cards (2)" })).toBeVisible({
      timeout: 15000,
    });
    await expect(window.getByText("waiting to send")).toHaveCount(0);
    await expect
      .poll(() => window.evaluate(() => localStorage.getItem("outbox:front-desk")))
      .toBe("[]");
  }
});

test("a reload during an outage explains when no shift has been saved on the device", async ({
  signIn,
}) => {
  const distribution = await signIn("distribution");
  await expect(distribution.getByRole("button", { name: "Open today's shift" })).toBeVisible();
  await waitForOfflineReady(distribution);

  await distribution.context().setOffline(true);
  await distribution.reload();

  await expect(distribution.locator(".notice")).toHaveText(
    "Today's shift can't be loaded until the connection returns.",
    LOST,
  );

  await distribution.context().setOffline(false);
  await expect(distribution.getByRole("button", { name: "Open today's shift" })).toBeVisible({
    timeout: 15000,
  });
});

test("an entry refused after reconnecting is reported with its details", async ({ signIn }) => {
  const first = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(first);
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await first.context().setOffline(true);
  await addCard(first, { familySize: 2, method: "Walk", number: 7 });
  await expect(first.locator(".pending-card")).toBeVisible();

  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: "Yes, close the shift" }).click();
  await expect(distribution.getByText("This shift is closed")).toBeVisible();

  await first.context().setOffline(false);
  const rejected = first.locator(".rejected");
  await expect(rejected).toContainText("Card 7", { timeout: 15000 });
  await expect(rejected).toContainText("family of 2", { ignoreCase: true });
  await expect(rejected).toContainText("This shift is closed");

  await rejected.getByRole("button", { name: "Dismiss" }).click();
  await expect(rejected).toHaveCount(0);
});

// Typed while offline, the number may have been given to another card by the time it is sent.
// The card keeps the Family's details and takes the next number. See ADR 0049.
test("an offline card whose typed number was taken keeps its details and gets a new number", async ({
  signIn,
}) => {
  const first = await signIn("front-desk");
  const second = await signIn("front-desk");
  await openShift(first);
  await expect(second.getByRole("heading", { name: "New card" })).toBeVisible();

  await first.context().setOffline(true);
  await addCard(first, { familySize: 2, method: "Walk", number: 1 });
  await expect(first.locator(".pending-card .ticket")).toHaveText("1");

  // The other desk, still connected, is given card 1.
  await addCard(second, { familySize: 4, method: "Bus" });
  await expect(second.locator(".saved .ticket")).toHaveText("1");

  await first.context().setOffline(false);
  const held = first.locator(".pending-card");
  await expect(held).toContainText("Card 1 is taken", { timeout: 15000 });
  // Waiting is red too, so a problem is a solid red with its own icon. See ADR 0059.
  await expect(held.locator(".status.taken svg")).toBeVisible();
  const family = (await held.locator(".family").boundingBox())!;
  expect(family.height, "the size of the Family breaks over two lines").toBeLessThan(30);
  await expect(held).toContainText("Family of 2");
  await expect(first.getByText("given a number another desk already used")).toBeVisible();
  await expect(first.locator(".rejected")).toHaveCount(0);

  await held.getByRole("button", { name: "Get a new number" }).click();
  await expect(first.getByRole("heading", { name: "Cards (2)" })).toBeVisible({ timeout: 15000 });
  await expect(first.locator(".pending-card")).toHaveCount(0);
  const row = first.locator("li.card-row").filter({ hasText: "Family of 2" });
  await expect(row.locator(".ticket")).toHaveText("2");
  await expect(row).toHaveClass(/made-here/);
});

test("a station whose live connection silently stopped still catches up", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const muted = await signIn("distribution", { muteLive: true, installClock: true });
  await expect(muted.getByRole("button", { name: "Sign out" })).toBeVisible();
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBack(frontDesk);

  await muted.clock.fastForward("00:01:00");

  await expect(muted.getByRole("heading", { name: "Queue (1)" })).toBeVisible();
});

test("actions needing the server explain themselves during an outage", async ({ signIn }) => {
  const distribution = await signIn("distribution");
  await expect(distribution.getByRole("button", { name: "Open today's shift" })).toBeVisible();
  // A station loads the shift twice at first: at sign-in, and when its live connection opens. An
  // outage that cuts off the second one replaces the button with a message.
  await expect
    .poll(() =>
      distribution.evaluate(
        () =>
          performance
            .getEntriesByType("resource")
            .filter((entry) => entry.name.includes("/api/shifts")).length,
      ),
    )
    .toBeGreaterThanOrEqual(2);

  await distribution.context().setOffline(true);
  await distribution.getByRole("button", { name: "Open today's shift" }).click();
  await expect(distribution.locator(".error")).toContainText("needs a connection");

  await distribution.getByRole("button", { name: "Sign out" }).click();
  await expect(distribution.locator(".error")).toContainText("needs a connection");
  await expect(distribution.getByLabel("Username")).toHaveCount(0);
});

test("the app can be installed", async ({ signIn, serverUrl }) => {
  const frontDesk = await signIn("front-desk");
  await expect(frontDesk.getByRole("button", { name: "Sign out" })).toBeVisible();

  const manifestHref = await frontDesk.locator('link[rel="manifest"]').getAttribute("href");
  const manifest = await (
    await frontDesk.request.get(new URL(manifestHref ?? "", serverUrl).href)
  ).json();
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/" });
  expect(manifest.name).toBeTruthy();

  const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
  expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  for (const icon of manifest.icons as { src: string; type: string }[]) {
    const response = await frontDesk.request.get(new URL(icon.src, serverUrl).href);
    expect(response.ok()).toBe(true);
    expect(icon.type).toBe("image/png");
    expect(response.headers()["content-type"]).toContain("image/png");
  }

  await waitForOfflineReady(frontDesk);
  await expect(frontDesk.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);
});

test("a station reloaded while the server is failing shows the shift it saved", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  // A proxy in front of a failing server answers with an HTML page, not the app's JSON.
  await frontDesk.route(/\/api\/shifts\?date=/, (route) =>
    route.fulfill({ status: 502, contentType: "text/html", body: "<html>Bad Gateway</html>" }),
  );
  await frontDesk.reload();

  await expect(frontDesk.locator(".connection")).toHaveText("Offline", LOST);
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await expect(frontDesk.locator(".error")).toHaveCount(0);
});

// Built as the container builds it, so that the screen knows which commit it came from. Vite's lock
// is for builds that share a folder, and here each test has its own.
function buildClient(folder: string, commit: string) {
  const vite = ["node_modules/vite/bin/vite.js", "build", "--bypass-lock", "--emptyOutDir"];
  execFileSync(process.execPath, [...vite, "--outDir", folder], {
    env: { ...process.env, VITE_APP_COMMIT: commit },
  });
}

test.describe("a deployment while a screen is open", () => {
  test.use({
    release: "v9.9.9",
    withDisplay: true,
    // oxlint-disable-next-line no-empty-pattern -- Playwright requires the first argument to be a pattern
    clientDir: async ({}, use, testInfo) => {
      const folder = testInfo.outputPath("client");
      buildClient(folder, "0ld0000");
      await use(folder);
    },
  });

  test("a station loads the new version by itself, but not while a card is being typed", async ({
    signIn,
    server,
    clientDir,
  }) => {
    const frontDesk = await signIn("front-desk", { installClock: true });
    await openShift(frontDesk);
    await frontDesk.getByLabel("# in Family").fill("4");

    buildClient(clientDir, "new0000");
    await server.deploy("new0000");
    const outdated = frontDesk.getByText("This screen is out of date.");
    await expect(outdated).toBeVisible();
    await frontDesk.clock.fastForward("05:00");
    await expect(outdated).toBeVisible();
    await expect(frontDesk.getByLabel("# in Family")).toHaveValue("4");

    // Once the card is saved, the volunteer has a minute to read its number.
    await addCard(frontDesk, { familySize: 4, method: "Walk" });
    await frontDesk.clock.fastForward("00:40");
    await expect(frontDesk.locator(".saved .ticket")).toHaveText("1");
    await frontDesk.clock.fastForward("00:30");
    await expect(outdated).toHaveCount(0);
    await expect(cardRow(frontDesk, 1)).toContainText("Family of 4");
    await frontDesk.getByRole("button", { name: "Help", exact: true }).click();
    await expect(frontDesk.getByText("This screen's build: new0000")).toBeVisible();
  });

  test("the wall display, which nobody touches, loads it at once", async ({
    signIn,
    server,
    clientDir,
  }) => {
    const wall = await signIn("wall");
    await expect(wall.getByText("v9.9.9 · 0ld0000")).toBeVisible();
    buildClient(clientDir, "new0000");
    await server.deploy("new0000");
    await expect(wall.getByText("v9.9.9 · new0000", { exact: true })).toBeVisible();
  });
});

test.describe("an update that only partly arrives", () => {
  test.use({
    // A copy, because the test changes the page the server gives.
    // oxlint-disable-next-line no-empty-pattern -- Playwright requires the first argument to be a pattern
    clientDir: async ({}, use, testInfo) => {
      const copy = testInfo.outputPath("client");
      cpSync("dist/client", copy, { recursive: true });
      await use(copy);
    },
  });

  test("leaves the version already on the device for offline use", async ({
    signIn,
    clientDir,
  }) => {
    const frontDesk = await signIn("front-desk");
    await openShift(frontDesk);
    await waitForOfflineReady(frontDesk);

    // The new version's page arrives, but the connection drops before its script does.
    const index = join(clientDir, "index.html");
    const page = readFileSync(index, "utf8");
    writeFileSync(
      index,
      page.replace(/\/assets\/index-[^"]+\.js/, "/assets/index-never-arrives.js"),
    );
    await frontDesk.reload();
    await expect(frontDesk.getByRole("heading", { name: "New card" })).toHaveCount(0);

    await frontDesk.context().setOffline(true);
    await frontDesk.reload();
    await expect(frontDesk.getByRole("heading", { name: "New card" })).toBeVisible();
  });
});

// The service worker would hide these requests from the route that stands in for the network.
test.describe("a connection that fails partway through a save", () => {
  test.use({ serviceWorkers: "block" });

  test("a change whose reply was lost does not stop the next one", async ({ signIn }) => {
    const frontDesk = await signIn("front-desk");
    const distribution = await signIn("distribution", { muteLive: true });
    await openShift(frontDesk);
    await addCard(frontDesk, { familySize: 3, method: "Walk" });
    await callBack(frontDesk);
    const card = queueCard(distribution, 1);
    await expect(async () => {
      await distribution.reload();
      await expect(card).toBeVisible({ timeout: 1000 });
    }).toPass();

    // The server saves the first change, but neither its reply nor news of it arrives.
    let failing = true;
    await distribution.context().route("**/api/**", async (route) => {
      if (!failing) return route.continue();
      if (route.request().method() === "PATCH") await route.fetch();
      return route.abort();
    });
    await card.getByRole("button", { name: "Confirm card 1" }).click();
    await expect(distribution.getByText("1 entry waiting to send")).toBeVisible();
    await fillCarts(card, ["55"]);
    await card.getByRole("button", { name: "Mark distributed" }).click();
    await expect(distribution.getByText("2 entries waiting to send")).toBeVisible();

    failing = false;
    await distribution.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(frontDesk.locator(".status")).toHaveText("Distributed");
    await expect(distribution.getByText("55 lb")).toBeVisible();
    await expect(distribution.getByText("waiting to send")).toHaveCount(0);
    await expect(distribution.locator(".error")).toHaveCount(0);
  });

  test("a card still being saved when the page reloads is kept", async ({ signIn }) => {
    const frontDesk = await signIn("front-desk");
    await openShift(frontDesk);
    let reached!: () => void;
    const saving = new Promise<void>((resolve) => {
      reached = resolve;
    });
    // Neither answered nor refused, as when Wi-Fi stalls.
    await frontDesk.route("**/api/shifts/*/cards", () => reached(), { times: 1 });
    await addCard(frontDesk, { familySize: 4, method: "Walk" });
    await saving;

    await frontDesk.reload();
    await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
    await expect(cardRow(frontDesk, 1)).toContainText("Family of 4");
  });
});

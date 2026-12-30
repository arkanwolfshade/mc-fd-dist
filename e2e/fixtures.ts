import { resolve } from "node:path";
import { test as base, expect } from "@playwright/test";
import type { Browser, Locator, Page } from "@playwright/test";
import type { AddressInfo } from "node:net";
import { createAccount } from "../server/accounts.js";
import { buildApp } from "../server/app.js";
import { openDatabase } from "../server/db.js";

export const PASSWORD = "local-test-password-1";

// WebKit's offline mode leaves an open WebSocket connected, so a station there never shows the
// Offline banner. Tests that wait for it skip WebKit; the real-device checklist covers iOS.
export const WEBKIT_KEEPS_SOCKET = "WebKit's offline mode does not close an open WebSocket";

// A station waits five seconds before it says that the connection is lost (ADR 0014), which is
// also how long an expectation waits by default.
export const LOST = { timeout: 15000 };

interface Fixtures {
  // Whether the server also has an account for the wall display, named wall. Off for most tests,
  // because every account costs a password hash.
  withDisplay: boolean;
  // The release the server says it is running. Empty, as on a copy that was never released.
  release: string;
  // The folder the server gives the app's own files from.
  clientDir: string;
  // `deploy` puts a newer server in this one's place, as a release does.
  server: { url: string; deploy: (commit: string) => Promise<void> };
  serverUrl: string;
  signIn: (
    username: string,
    options?: { password?: string; muteLive?: boolean; installClock?: boolean },
  ) => Promise<Page>;
  pageErrors: string[];
}

export const test = base.extend<Fixtures>({
  withDisplay: [false, { option: true }],
  release: ["", { option: true }],
  clientDir: [resolve("dist/client"), { option: true }],

  // Own server and database per test, because each date allows only one shift.
  server: async ({ withDisplay, release, clientDir }, use) => {
    const db = openDatabase(":memory:");
    await createAccount(db, { username: "front-desk", password: PASSWORD, role: "front_desk" });
    await createAccount(db, { username: "distribution", password: PASSWORD, role: "distribution" });
    await createAccount(db, { username: "pat", password: PASSWORD, role: "admin" });
    if (withDisplay) {
      await createAccount(db, { username: "wall", password: PASSWORD, role: "display" });
    }
    async function start(port: number, commit: string) {
      const build = { version: release, commit };
      const started = await buildApp({ db, cookieSecure: false, clientDir, build });
      await started.listen({ port, host: "127.0.0.1" });
      return started;
    }
    let app = await start(0, "");
    const { port } = app.server.address() as AddressInfo;
    await use({
      url: `http://127.0.0.1:${port}/`,
      deploy: async (commit) => {
        await app.close();
        app = await start(port, commit);
      },
    });
    await app.close();
    db.close();
  },

  serverUrl: ({ server }, use) => use(server.url),

  pageErrors: async ({}, use) => {
    const errors: string[] = [];
    await use(errors);
    expect(errors, "uncaught errors in the page").toEqual([]);
  },

  // Each station gets its own browser context, as separate devices have separate cookies.
  signIn: async ({ browser, serverUrl, pageErrors }, use) => {
    const contexts: Awaited<ReturnType<Browser["newContext"]>>[] = [];
    await use(async (username, options = {}) => {
      const context = await browser.newContext();
      contexts.push(context);
      const page = await context.newPage();
      page.on("pageerror", (error) => pageErrors.push(error.message));
      if (options.muteLive) {
        await page.routeWebSocket("**/api/live", (socket) => {
          socket.connectToServer().onMessage(() => {});
        });
      }
      // Must happen before the page loads, to control the timers the page sets up.
      if (options.installClock) {
        await page.clock.install();
      }
      await page.goto(serverUrl);
      await page.getByLabel("Username").fill(username);
      await page.getByLabel("Password").fill(options.password ?? PASSWORD);
      // Until the server answers, a reload would cancel the sign-in.
      await Promise.all([
        page.waitForResponse("**/api/login"),
        page.getByRole("button", { name: "Sign in" }).click(),
      ]);
      return page;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
});

export { expect };

export async function openShift(frontDesk: Page): Promise<void> {
  await frontDesk.getByRole("button", { name: "Open today's shift" }).click();
  await expect(frontDesk.getByRole("heading", { name: "New card" })).toBeVisible();
}

export async function addCard(
  frontDesk: Page,
  card: {
    familySize: number;
    method: string;
    seniorBox?: boolean;
    cheese?: boolean;
    number?: number;
    other?: string;
    // Who gave the Family's details. Null leaves the field empty.
    initials?: string | null;
  },
): Promise<void> {
  if (card.number !== undefined) {
    await frontDesk.getByLabel("Card #").fill(String(card.number));
  }
  await frontDesk.getByLabel("# in Family").fill(String(card.familySize));
  await frontDesk.getByRole("button", { name: card.method, exact: true }).click();
  if (card.seniorBox) {
    await frontDesk.getByRole("button", { name: "Senior Box" }).click();
  }
  if (card.cheese) {
    await frontDesk.getByRole("button", { name: "Cheese" }).click();
  }
  if (card.other) {
    await frontDesk.getByLabel("Note for distribution").fill(card.other);
  }
  const initials = card.initials === undefined ? "AB" : card.initials;
  if (initials !== null) {
    await chooseInitials(frontDesk, initials);
  }
  await frontDesk.getByRole("button", { name: "Save card" }).click();
}

export function infoFrom(frontDesk: Page): Locator {
  return frontDesk.getByRole("group", { name: "Intake operator" });
}

// Taps the quick button for initials already used this shift, or types new ones.
export async function chooseInitials(frontDesk: Page, initials: string): Promise<void> {
  const quick = infoFrom(frontDesk).getByRole("button", { name: initials, exact: true });
  if ((await quick.count()) > 0) {
    await quick.click();
  } else {
    await frontDesk.getByLabel("New initials").fill(initials);
  }
}

export async function callBack(frontDesk: Page): Promise<void> {
  // Each one also names its card for screen readers, as in "Call back card 3".
  await frontDesk
    .getByRole("button", { name: /^Call back card \d+$/ })
    .first()
    .click();
}

// Cards are found by the number on their ticket, as a volunteer finds them.
function ticket(page: Page, number: number) {
  return page.locator(".ticket").filter({ hasText: new RegExp(`^${number}$`) });
}

export function queueCard(distribution: Page, number: number) {
  return distribution.locator(".queue-card").filter({ has: ticket(distribution, number) });
}

export function cardRow(page: Page, number: number) {
  return page.locator(".cards > li").filter({ has: ticket(page, number) });
}

// The cart inputs shown on a queue card or the partner form, one per cart the Family gets.
export function cartInputs(scope: Locator): Locator {
  return scope.getByLabel(/^Cart \d \(lb\)$/);
}

export async function fillCarts(scope: Locator, weights: (number | string)[]): Promise<void> {
  for (const [index, weight] of weights.entries()) {
    await scope.getByLabel(`Cart ${index + 1} (lb)`).fill(String(weight));
  }
}

// Confirms a called-back card, then records its carts and marks it distributed.
export async function distribute(
  distribution: Page,
  number: number,
  options: { carts: (number | string)[] },
): Promise<void> {
  const card = queueCard(distribution, number);
  await card.getByRole("button", { name: `Confirm card ${number}` }).click();
  await fillCarts(card, options.carts);
  await card.getByRole("button", { name: "Mark distributed" }).click();
}

export function partnerPanel(distribution: Page): Locator {
  return distribution.locator("section", { hasText: "End of shift" });
}

// The panel starts closed during the shift; this opens it, if it is not open already.
export async function openPartnerPanel(distribution: Page): Promise<Locator> {
  const panel = partnerPanel(distribution);
  if ((await panel.locator("details").getAttribute("open")) === null) {
    await panel.locator("summary").click();
  }
  return panel;
}

export function partnerRow(distribution: Page, number: number): Locator {
  return partnerPanel(distribution)
    .locator("li")
    .filter({ has: ticket(distribution, number) });
}

// A Door Dash or Helping Hands Family, entered by distribution at the end of the shift.
export async function addPartnerFamily(
  distribution: Page,
  family: {
    partner: "Door Dash" | "Helping Hands";
    // Left out, the card takes the next number.
    number?: number;
    familySize: number;
    carts: (number | string)[];
    seniorBox?: boolean;
    cheese?: boolean;
  },
): Promise<void> {
  const panel = await openPartnerPanel(distribution);
  await panel.getByRole("button", { name: family.partner, exact: true }).click();
  if (family.number !== undefined) {
    await panel.getByLabel("Card #").fill(String(family.number));
  }
  await panel.getByLabel("# in Family").fill(String(family.familySize));
  if (family.seniorBox) {
    await panel.getByRole("button", { name: "Senior Box" }).click();
  }
  if (family.cheese) {
    await panel.getByRole("button", { name: "Cheese" }).click();
  }
  await fillCarts(panel, family.carts);
  await panel.getByRole("button", { name: "Add partner Family" }).click();
}

export function totalsRow(page: Page, label: string) {
  return page
    .locator(".totals tr")
    .filter({ has: page.getByRole("rowheader", { name: label, exact: true }) });
}

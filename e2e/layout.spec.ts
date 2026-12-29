import type { Page } from "@playwright/test";
import { addCard, callBack, cardRow, expect, openShift, queueCard, test } from "./fixtures.js";

// The size comes from the project, so this file runs once on each phone, tablet and desktop
// profile (playwright.config.ts). See ADR 0031.

// A control that spills out of its panel can end up underneath the next panel, where
// it cannot be tapped. Fonts differ between devices, so this checks every screen width.
async function controlsOutsidePanels(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const viewportWidth = document.documentElement.clientWidth;
    for (const panel of document.querySelectorAll(".panel")) {
      const panelBox = panel.getBoundingClientRect();
      for (const control of panel.querySelectorAll("button, input, a, select")) {
        const box = control.getBoundingClientRect();
        // Nothing to tap in what is not shown, such as a closed help popout.
        if (box.width === 0 && box.height === 0) continue;
        if (box.right > panelBox.right + 0.5 || box.left < panelBox.left - 0.5) {
          problems.push(
            `${control.textContent || control.outerHTML.slice(0, 60)} leaves its panel`,
          );
        }
        if (box.right > viewportWidth + 0.5) {
          problems.push(
            `${control.textContent || control.outerHTML.slice(0, 60)} leaves the screen`,
          );
        }
      }
    }
    return problems;
  });
}

// The page should never need a sideways scroll to reach something.
async function scrollsSideways(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth > clientWidth
      ? [`the page is ${scrollWidth}px wide on a ${clientWidth}px screen`]
      : [];
  });
}

// The size of the Family is what the station reads first, so its text stays whole and uncovered.
async function coveredFamilies(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll(".card-row")].flatMap((row) => {
      const family = row.querySelector(".family");
      const status = row.querySelector(".status")?.getBoundingClientRect();
      if (!family || !status) return [];
      const text = document.createRange();
      text.selectNodeContents(family);
      const lines = [...text.getClientRects()];
      const covered = lines.some(
        (line) =>
          line.left < status.right &&
          line.right > status.left &&
          line.top < status.bottom - 1 &&
          line.bottom > status.top + 1,
      );
      return [
        ...(lines.length > 1 ? [`"${family.textContent}" breaks over ${lines.length} lines`] : []),
        ...(covered ? [`"${family.textContent}" is under its status`] : []),
      ];
    }),
  );
}

const TAP_TARGET = 44;
const TEXT_INPUT = 16;

// Fingers need room: every control a volunteer taps is at least 44 px each way. A checkbox or
// radio button is tapped through its label, so the label is what is measured.
async function smallTargets(page: Page): Promise<string[]> {
  return page.evaluate((minimum) => {
    // What a person would call it: its label, its text, or its placeholder.
    const nameOf = (element: HTMLElement): string =>
      element.getAttribute("aria-label") ||
      (element as HTMLInputElement).labels?.[0]?.textContent?.trim() ||
      element.textContent?.trim() ||
      element.getAttribute("placeholder") ||
      element.id ||
      "unnamed";
    const problems: string[] = [];
    const selector = "button, a[href], select, input:not([type=hidden])";
    for (const control of document.querySelectorAll<HTMLElement>(selector)) {
      const isChoice =
        control instanceof HTMLInputElement && ["checkbox", "radio"].includes(control.type);
      const target = (isChoice && control.closest("label")) || control;
      const box = target.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.width < minimum - 0.5 || box.height < minimum - 0.5) {
        const name = nameOf(control);
        problems.push(
          `${control.tagName.toLowerCase()} "${name}" is ${Math.round(box.width)}x${Math.round(box.height)}`,
        );
      }
    }
    return problems;
  }, TAP_TARGET);
}

// iOS Safari zooms the whole page in when a field with text under 16 px is tapped.
async function smallTextFields(page: Page): Promise<string[]> {
  return page.evaluate((minimum) => {
    // What a person would call it: its label, its text, or its placeholder.
    const nameOf = (element: HTMLElement): string =>
      element.getAttribute("aria-label") ||
      (element as HTMLInputElement).labels?.[0]?.textContent?.trim() ||
      element.textContent?.trim() ||
      element.getAttribute("placeholder") ||
      element.id ||
      "unnamed";
    const problems: string[] = [];
    const selector =
      "input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select, textarea";
    for (const field of document.querySelectorAll<HTMLElement>(selector)) {
      if (field.getBoundingClientRect().width === 0) continue;
      const size = Number.parseFloat(getComputedStyle(field).fontSize);
      if (size < minimum) {
        problems.push(`${field.tagName.toLowerCase()} "${nameOf(field)}" has ${size}px text`);
      }
    }
    return problems;
  }, TEXT_INPUT);
}

test("every control fits its panel and the page", async ({ signIn }, testInfo) => {
  // Three stations and every screen take about 23 s alone on a phone profile, so the default
  // 30 s ran out when other tests shared the machine.
  test.slow();
  const touch = Boolean(testInfo.project.use.hasTouch);
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");

  // The station screens must also suit a finger. The admin screens are used at a desk.
  async function check(page: Page, station: boolean): Promise<string[]> {
    const problems = [...(await controlsOutsidePanels(page)), ...(await scrollsSideways(page))];
    if (touch && station) {
      problems.push(...(await smallTargets(page)), ...(await smallTextFields(page)));
    }
    return problems;
  }

  await openShift(frontDesk);
  // Initials are two to four letters, so their box must not stretch across the row.
  const initialsBox = await frontDesk.getByLabel("New initials").boundingBox();
  expect(initialsBox?.width).toBeLessThan(160);
  await addCard(frontDesk, { familySize: 5, method: "East", seniorBox: true });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();
  expect(await check(frontDesk, true)).toEqual([]);

  await frontDesk.getByRole("button", { name: "Help", exact: true }).click();
  await expect(frontDesk.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();
  expect(await check(frontDesk, true)).toEqual([]);
  await frontDesk.getByRole("button", { name: "Front desk", exact: true }).click();

  // The list shows the newest card first, and a called card loses this button.
  await callBack(frontDesk);
  await expect(frontDesk.getByRole("button", { name: "Undo call back" })).toHaveCount(1);
  await callBack(frontDesk);
  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Confirm" }).click();
  await card.getByRole("button", { name: "Correct details" }).click();
  expect(await check(distribution, true)).toEqual([]);

  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  await admin.getByRole("button", { name: "Show totals" }).click();
  await admin
    .locator(".account")
    .filter({ hasText: "front-desk" })
    .getByRole("button", { name: "Change password" })
    .click();
  await expect(admin.locator(".report-combined")).toBeVisible();
  expect(await check(admin, false)).toEqual([]);

  await admin.getByRole("button", { name: "Totals", exact: true }).click();
  expect(await check(admin, false)).toEqual([]);

  // The first screen on a station is the sign-in form.
  await frontDesk.getByRole("button", { name: "Sign out" }).click();
  await expect(frontDesk.getByRole("button", { name: "Sign in" })).toBeVisible();
  expect(await check(frontDesk, true)).toEqual([]);
});

// The buttons squeezed the Family until its size broke over two lines or went under the status,
// most of all in an admin's list, which has a third button, Delete. See #202.
test("the size of a Family stays whole and uncovered in the front desk's list", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 12, method: "Around corner", seniorBox: true });

  const problems = async (page: Page) => [
    ...(await coveredFamilies(page)),
    ...(await controlsOutsidePanels(page)),
    ...(await scrollsSideways(page)),
  ];
  for (const page of [frontDesk, admin]) {
    await expect(page.getByRole("button", { name: "Correct details" })).toBeVisible();
    expect(await problems(page)).toEqual([]);
  }

  await callBack(frontDesk);
  for (const page of [frontDesk, admin]) {
    await expect(page.getByRole("button", { name: "Undo call back" })).toBeVisible();
    expect(await problems(page)).toEqual([]);
  }
});

test("the front desk's list shows each note on one line", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  const long = "Waiting by the east door with a walker, and needs help to the car. "
    .repeat(5)
    .trim();
  await addCard(frontDesk, { familySize: 5, method: "Walk" });
  await addCard(frontDesk, { familySize: 3, method: "Bus", other: long });
  await addCard(frontDesk, { familySize: 4, method: "Walk", other: "Has a cart" });

  const note = (number: number) => cardRow(frontDesk, number).locator(".desk-note");
  await expect(note(3)).toHaveText("Note: Has a cart");
  await expect(note(2)).toHaveText(`Note: ${long}`);
  await expect(cardRow(frontDesk, 1)).toBeVisible();
  await expect(note(1)).toHaveCount(0);

  // The long note is cut at the end of its line, and does not widen the page.
  const height = async (number: number) => (await note(number).boundingBox())?.height;
  expect(await height(2)).toBe(await height(3));
  expect(await note(2).evaluate((line) => line.scrollWidth > line.clientWidth)).toBe(true);
  const page = frontDesk.locator("html");
  expect(await page.evaluate((html) => html.scrollWidth <= html.clientWidth)).toBe(true);

  // Still there once the card is distribution's. The newest card is called back first.
  await callBack(frontDesk);
  await expect(cardRow(frontDesk, 3)).toContainText("Called back");
  await expect(note(3)).toHaveText("Note: Has a cart");
});

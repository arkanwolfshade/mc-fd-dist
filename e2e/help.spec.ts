import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";

// The station's Help tab. The sign-in screen has a Help button too, which may still be showing.
async function openHelp(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Screens" })
    .getByRole("button", { name: "Help", exact: true })
    .click();
}

async function expectPicturesLoaded(page: Page): Promise<void> {
  const images = page.locator(".guide img");
  await expect(images.first()).toBeVisible();
  const widths = await images.evaluateAll((elements) =>
    elements.map((image) => (image as HTMLImageElement).naturalWidth),
  );
  expect(widths.every((width) => width > 0)).toBe(true);
}

test("each station's Help tab opens its own guide, with pictures", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openHelp(frontDesk);
  await expect(
    frontDesk.getByRole("heading", { level: 1, name: "Front desk guide" }),
  ).toBeVisible();
  await expectPicturesLoaded(frontDesk);

  const distribution = await signIn("distribution");
  await openHelp(distribution);
  await expect(
    distribution.getByRole("heading", { level: 1, name: "Distribution guide" }),
  ).toBeVisible();
  await expectPicturesLoaded(distribution);
});

test("someone not signed in can read Getting started, and keeps what they typed", async ({
  page,
  serverUrl,
  pageErrors,
}) => {
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto(serverUrl);
  await page.getByLabel("Username").fill("front-desk");
  await page.getByRole("button", { name: "Help", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Help" })).toBeFocused();
  await expect(page.getByRole("heading", { level: 1, name: "Getting started" })).toBeVisible();
  await expectPicturesLoaded(page);
  for (const name of ["Front desk guide", "Distribution guide", "Admin guide"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Shift tracker" })).toBeFocused();
  await expect(page.getByLabel("Username")).toHaveValue("front-desk");
});

test("Help opens before today's shift has been opened", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await expect(frontDesk.getByRole("button", { name: "Open today's shift" })).toBeVisible();
  await openHelp(frontDesk);
  await expect(
    frontDesk.getByRole("heading", { level: 1, name: "Front desk guide" }),
  ).toBeVisible();
});

test("a station can switch to the getting started guide", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openHelp(frontDesk);
  await frontDesk.getByRole("button", { name: "Getting started" }).click();
  await expect(frontDesk.getByRole("heading", { level: 1, name: "Getting started" })).toBeVisible();
  await expect(frontDesk.getByRole("button", { name: "Admin guide" })).toHaveCount(0);
});

test("an admin can read every guide", async ({ signIn }) => {
  const admin = await signIn("pat");
  await openHelp(admin);
  for (const name of ["Front desk guide", "Distribution guide", "Admin guide", "Getting started"]) {
    await admin.getByRole("button", { name }).click();
    await expect(admin.getByRole("heading", { level: 1, name })).toBeVisible();
  }
});

test("guides show none of the markup meant for AI readers", async ({ signIn }) => {
  const admin = await signIn("pat");
  await openHelp(admin);
  for (const name of ["Front desk guide", "Distribution guide", "Admin guide", "Getting started"]) {
    await admin.getByRole("button", { name }).click();
    const guide = admin.locator(".guide");
    await expect(guide).toBeVisible();
    for (const marker of ["[SPEC]", "[NOTE]", "[BUG]", "[?]", "AI READING INSTRUCTION"]) {
      await expect(guide).not.toContainText(marker);
    }
  }
});

// WebKit reports a picture that cannot load as a page error, in these words. Chromium does not.
const FAILED_PICTURE = /Load failed$|\/assets\/.+\.png\.?$|service worker is an error|^Cannot load/;

test("help works during an outage, and its pictures fall back to their descriptions", async ({
  signIn,
  pageErrors,
}) => {
  const frontDesk = await signIn("front-desk");
  await expect(frontDesk.getByRole("button", { name: "Sign out" })).toBeVisible();
  await frontDesk.context().setOffline(true);
  await openHelp(frontDesk);
  await expect(
    frontDesk.getByRole("heading", { level: 1, name: "Front desk guide" }),
  ).toBeVisible();

  // Pictures are saved on the device only once seen, so here none can load. What a person gets
  // instead is each picture's description, so every one must have one.
  await frontDesk.waitForFunction(() =>
    [...document.querySelectorAll(".guide img")].every(
      (image) => (image as HTMLImageElement).complete,
    ),
  );
  const descriptions = await frontDesk
    .locator(".guide img")
    .evaluateAll((images) => images.map((image) => image.getAttribute("alt")?.trim() ?? ""));
  expect(descriptions.length).toBeGreaterThan(0);
  expect(descriptions.filter((description) => description === "")).toEqual([]);

  const failures = pageErrors.filter((message) => FAILED_PICTURE.test(message));
  for (const message of failures) pageErrors.splice(pageErrors.indexOf(message), 1);
});

test("Help ends with About, even before signing in", async ({ page, serverUrl }) => {
  await page.goto(serverUrl);
  await page.getByRole("button", { name: "Help", exact: true }).click();
  const about = page.getByRole("region", { name: "About" });
  await expect(about).toContainText("Release: development");
  await expect(about).toContainText("This screen's build: development");
  for (const name of [
    "Source code",
    "Release notes",
    "License",
    "Third-party notices",
    "Report a problem",
    "Security policy",
    "Accessibility",
  ]) {
    await expect(about.getByRole("link", { name })).toHaveAttribute("target", "_blank");
  }
});

test.describe("on a released server", () => {
  test.use({ release: "v9.9.9" });

  test("About names the release and links to its notes", async ({ signIn }) => {
    const frontDesk = await signIn("front-desk");
    await openHelp(frontDesk);
    const about = frontDesk.getByRole("region", { name: "About" });
    await expect(about).toContainText("Release: v9.9.9");
    await expect(about.getByRole("link", { name: "Release notes" })).toHaveAttribute(
      "href",
      /\/releases\/tag\/v9\.9\.9$/,
    );
  });
});

// The service worker answers page loads with the app itself, which must not swallow this one.
test("the third-party notices open on an installed station", async ({ page, serverUrl }) => {
  await page.goto(serverUrl);
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await page.goto(`${serverUrl}third-party-notices.txt`);
  await expect(page.locator("body")).toContainText("Third-party notices");
});

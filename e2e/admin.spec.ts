import { readFileSync } from "node:fs";
import { addCard, callBack, expect, openShift, PASSWORD, queueCard, test } from "./fixtures.js";

const NEW_PASSWORD = "a-brand-new-password";

test("distribution closes the shift, and every station sees it lock", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: "Yes, close the shift" }).click();

  for (const station of [frontDesk, distribution]) {
    await expect(station.getByText("This shift is closed")).toBeVisible();
    await expect(station.getByRole("heading", { name: "Shift totals" })).toBeVisible();
    await expect(station.getByRole("button", { name: "Reopen shift" })).toHaveCount(0);
  }
  await expect(frontDesk.getByRole("heading", { name: "New card" })).toHaveCount(0);
});

// A shift can't close while a card waits (ADR 0040): a red stop lists them instead of asking.
test("closing is stopped while families wait, and lists them", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 5, method: "East" });
  await addCard(frontDesk, { familySize: 2, method: "Walk" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (2)" })).toBeVisible();
  await callBack(frontDesk);

  await distribution.getByRole("button", { name: "Close shift" }).click();

  const confirm = distribution.locator(".confirm");
  await expect(confirm.locator(".stop")).toHaveText(
    "Cards 1 and 2 are still waiting. Mark each distributed or left without food, then close the shift.",
  );
  await expect(confirm.locator(".unserved-card .ticket")).toHaveText(["1", "2"]);
  await expect(confirm.locator(".unserved-card .family")).toHaveText([
    "Family of 5",
    "Family of 2",
  ]);
  await expect(confirm.locator(".unserved-card .status")).toHaveText(["Waiting", "Called back"]);
  await expect(confirm.getByRole("button", { name: "Keep it open" })).toBeVisible();
  await expect(confirm.getByRole("button", { name: "Yes, close the shift" })).toHaveCount(0);

  // Once each is resolved, the question comes back.
  for (const remaining of [2, 1]) {
    await expect(confirm.locator(".unserved-card")).toHaveCount(remaining);
    await confirm.getByRole("button", { name: "Left without food" }).first().click();
    await confirm.getByRole("button", { name: "Yes, left without food" }).click();
  }
  await expect(confirm.locator(".stop")).toHaveCount(0);
  await confirm.getByRole("button", { name: "Yes, close the shift" }).click();
  await expect(distribution.getByText("This shift is closed")).toBeVisible();
});

test("closing a fully served shift has nothing to warn about", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "East" });
  await callBack(frontDesk);
  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Confirm" }).click();
  await card.getByLabel("Cart 1 (lb)").fill("10");
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(distribution.getByRole("heading", { name: "Distributed (1)" })).toBeVisible();

  await distribution.getByRole("button", { name: "Close shift" }).click();

  await expect(distribution.locator(".confirm")).toBeVisible();
  await expect(distribution.locator(".confirm")).not.toContainText("still waiting");
});

test("closing can be cancelled", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "East" });
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();

  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: "Keep it open" }).click();
  await expect(distribution.getByText("This shift is closed")).toHaveCount(0);
});

test("the front desk has no way to close a shift", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  await openShift(frontDesk);
  await expect(frontDesk.getByRole("button", { name: "Close shift" })).toHaveCount(0);
});

test("an admin reopens a closed shift, and stations can work again", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: "Yes, close the shift" }).click();
  await expect(frontDesk.getByText("This shift is closed")).toBeVisible();

  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  await admin.getByRole("button", { name: "Show totals" }).click();
  await admin.getByRole("button", { name: "Reopen" }).click();

  await expect(frontDesk.getByRole("heading", { name: "New card" })).toBeVisible();
  await expect(frontDesk.getByText("This shift is closed")).toHaveCount(0);
});

test("an admin reopens a closed shift from the closed message", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await expect(distribution.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: "Yes, close the shift" }).click();
  await expect(admin.getByText("This shift is closed")).toBeVisible();

  await admin.getByRole("button", { name: "Reopen shift" }).click();
  await admin.getByRole("button", { name: "Yes, reopen the shift" }).click();

  await expect(admin.getByRole("heading", { name: "New card" })).toBeVisible();
  await expect(frontDesk.getByRole("heading", { name: "New card" })).toBeVisible();
  await expect(frontDesk.getByText("This shift is closed")).toHaveCount(0);
});

test("the Admin tab lists the month's shifts before Show totals is tapped", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);

  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  await expect(admin.getByRole("button", { name: /^Close the shift on / })).toBeVisible();
});

test("each Admin panel has a help popout", async ({ signIn }) => {
  const admin = await signIn("pat");
  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  for (const [title, words] of [
    ["Reports and past shifts", "It lists this month's shifts"],
    ["Sign-ins for staff and stations", "You cannot turn off or remove your own account"],
    ["The record of changes", "the username that made the change"],
  ] as const) {
    await admin.getByRole("button", { name: `Help: ${title}`, exact: true }).click();
    const card = admin.getByRole("dialog", { name: title });
    await expect(card).toContainText(words);
    await card.getByRole("button", { name: "Close", exact: true }).click();
    await expect(card).toBeHidden();
  }
});

test("stations have no Admin tab", async ({ signIn }) => {
  const distribution = await signIn("distribution");
  await expect(distribution.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(distribution.getByRole("button", { name: "Admin", exact: true })).toHaveCount(0);
});

test("an admin sees date-range totals and downloads CSV reports", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 4, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();
  await callBack(frontDesk);
  const card = queueCard(distribution, 1);
  await card.getByRole("button", { name: "Confirm" }).click();
  await card.getByLabel("Cart 1 (lb)").fill("12");
  await card.getByRole("button", { name: "Mark distributed" }).click();
  await expect(distribution.getByRole("heading", { name: "Distributed (1)" })).toBeVisible();

  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  await admin.getByRole("button", { name: "Show totals" }).click();
  const combined = admin.locator(".report-combined");
  await expect(combined).toContainText("1 family");
  await expect(combined).toContainText("12 lb");

  const [shiftsDownload] = await Promise.all([
    admin.waitForEvent("download"),
    admin.getByRole("link", { name: "Download shift totals (CSV)" }).click(),
  ]);
  expect(shiftsDownload.suggestedFilename()).toMatch(/^shifts-.*\.csv$/);
  const shiftsCsv = readFileSync(await shiftsDownload.path(), "utf8");
  expect(shiftsCsv.split("\r\n")[0]).toContain("families_total");
  expect(shiftsCsv.split("\r\n")).toHaveLength(3);

  const [cardsDownload] = await Promise.all([
    admin.waitForEvent("download"),
    admin.getByRole("link", { name: "Download cards (CSV)" }).click(),
  ]);
  const cardsCsv = readFileSync(await cardsDownload.path(), "utf8");
  expect(cardsCsv).toContain("distributed");
  const cardsHeader = cardsCsv.split("\r\n")[0];
  for (const column of ["cart_1", "intake_initials"]) {
    expect(cardsHeader).toContain(column);
  }
  expect(cardsHeader).not.toContain("extras");
  expect(cardsCsv).toContain("AB");

  const [recapDownload] = await Promise.all([
    admin.waitForEvent("download"),
    admin.getByRole("link", { name: "Download daily recap (CSV)" }).click(),
  ]);
  expect(recapDownload.suggestedFilename()).toMatch(/^daily-recap-.*\.csv$/);
  const recapCsv = readFileSync(await recapDownload.path(), "utf8");
  expect(recapCsv.split("\r\n")[1]).toBe(
    "Date,Families,Bags,Total Weight,Avg Weight,Senior,Returned",
  );

  const [activityDownload] = await Promise.all([
    admin.waitForEvent("download"),
    admin.getByRole("link", { name: "Download activity (CSV)" }).click(),
  ]);
  expect(activityDownload.suggestedFilename()).toMatch(/^activity-.*\.csv$/);
  const activityCsv = readFileSync(await activityDownload.path(), "utf8");
  expect(activityCsv.split("\r\n")[0]).toBe("date,time,username,action,details");
  expect(activityCsv).toContain("card.create");
});

test("changing a station password signs that station out", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await expect(frontDesk.getByRole("button", { name: "Sign out" })).toBeVisible();

  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  const row = admin.locator(".account").filter({ hasText: "front-desk" });
  await row.getByRole("button", { name: "Change password" }).click();
  await row.getByLabel("New password").fill(NEW_PASSWORD);
  await row.getByRole("button", { name: "Save password" }).click();
  await expect(admin.getByText("Password changed for front-desk")).toBeVisible();

  // Any activity reveals the ended session, and the station returns to sign-in.
  await admin.getByRole("button", { name: "Front desk" }).click();
  await openShift(admin);
  await expect(frontDesk.getByLabel("Username")).toBeVisible({ timeout: 15000 });

  await frontDesk.getByLabel("Username").fill("front-desk");
  await frontDesk.getByLabel("Password").fill(PASSWORD);
  await frontDesk.getByRole("button", { name: "Sign in" }).click();
  await expect(frontDesk.locator(".error")).toHaveText("Incorrect username or password");

  await frontDesk.getByLabel("Password").fill(NEW_PASSWORD);
  await frontDesk.getByRole("button", { name: "Sign in" }).click();
  await expect(frontDesk.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("an admin adds and removes another admin", async ({ signIn }) => {
  const admin = await signIn("pat");
  await admin.getByRole("button", { name: "Admin", exact: true }).click();

  const form = admin.locator("form", { hasText: "Add account" });
  await form.getByLabel("Username").fill("sam");
  await form.getByLabel("Password").fill(NEW_PASSWORD);
  await form.getByLabel("Admin", { exact: true }).check();
  await form.getByRole("button", { name: "Add account" }).click();

  const row = admin.locator(".account").filter({ hasText: "sam" });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Remove" }).click();
  await row.getByRole("button", { name: "Yes, remove" }).click();
  await expect(row).toHaveCount(0);

  // An admin cannot remove or turn off their own account.
  const own = admin.locator(".account").filter({ hasText: "pat" });
  await expect(own.getByRole("button", { name: "Remove" })).toHaveCount(0);
  await expect(own.getByRole("button", { name: "Turn off" })).toHaveCount(0);
});

// On a new installation only the first admin is made on the server. That admin sets up the rest.
test("an admin sets up a station login that then signs in", async ({ signIn }) => {
  const admin = await signIn("pat");
  await admin.getByRole("button", { name: "Admin", exact: true }).click();

  const form = admin.locator("form", { hasText: "Add account" });
  await form.getByLabel("Username").fill("tablet-2");
  await form.getByLabel("Password").fill(NEW_PASSWORD);

  // No role is chosen for them, so a wrong one is never added by default.
  for (const option of ["Front desk", "Distribution", "Wall display", "Admin"]) {
    await expect(form.getByLabel(option, { exact: true })).not.toBeChecked();
  }
  await form.getByRole("button", { name: "Add account" }).click();
  await expect(admin.locator(".account")).toHaveCount(3);
  const missing = await form
    .getByLabel("Front desk", { exact: true })
    .evaluate((radio: HTMLInputElement) => radio.validity.valueMissing);
  expect(missing).toBe(true);

  await form.getByLabel("Distribution", { exact: true }).check();
  await form.getByRole("button", { name: "Add account" }).click();
  const row = admin.locator(".account").filter({ hasText: "tablet-2" });
  await expect(row).toContainText("Distribution");
  await expect(form.getByLabel("Distribution", { exact: true })).not.toBeChecked();

  const tablet = await signIn("tablet-2", { password: NEW_PASSWORD });
  await expect(tablet.getByRole("button", { name: "Sign out" })).toBeVisible();
  await expect(tablet.getByRole("button", { name: "Distribution" })).toBeVisible();
  await expect(tablet.getByRole("button", { name: "Admin", exact: true })).toHaveCount(0);
});

test("turning an account off signs it out, and turning it on lets it back in", async ({
  signIn,
}) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await admin.getByRole("button", { name: "Admin", exact: true }).click();

  // It has acted, so the activity log names it: it can be turned off, not removed.
  const row = admin.locator(".account").filter({ hasText: "front-desk" });
  await expect(row.getByRole("button", { name: "Remove" })).toHaveCount(0);
  await row.getByRole("button", { name: "Turn off" }).click();
  await expect(row).toContainText(
    "Turn off front-desk? Every device signed in to it is signed out.",
  );
  await row.getByRole("button", { name: "Yes, turn off" }).click();
  await expect(row).toContainText("Turned off");

  await expect(frontDesk.getByLabel("Username")).toBeVisible({ timeout: 15000 });
  await frontDesk.getByLabel("Username").fill("front-desk");
  await frontDesk.getByLabel("Password").fill(PASSWORD);
  await frontDesk.getByRole("button", { name: "Sign in" }).click();
  await expect(frontDesk.locator(".error")).toHaveText("This account is turned off. Ask an admin.");

  // A wrong password is not told that the account exists.
  await frontDesk.getByLabel("Password").fill("not-the-password-1");
  await frontDesk.getByRole("button", { name: "Sign in" }).click();
  await expect(frontDesk.locator(".error")).toHaveText("Incorrect username or password");

  await row.getByRole("button", { name: "Turn on" }).click();
  await expect(row).not.toContainText("Turned off");
  await frontDesk.getByLabel("Password").fill(PASSWORD);
  await frontDesk.getByRole("button", { name: "Sign in" }).click();
  await expect(frontDesk.getByRole("button", { name: "Sign out" })).toBeVisible();
});

test("recent activity shows which station made each change", async ({ signIn }) => {
  const frontDesk = await signIn("front-desk");
  const admin = await signIn("pat");
  await openShift(frontDesk);
  await addCard(frontDesk, { familySize: 3, method: "East" });
  await expect(frontDesk.getByRole("heading", { name: "Cards (1)" })).toBeVisible();

  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  const activity = admin.locator(".activity");
  await expect(activity).toContainText("card.create");
  await expect(activity).toContainText("front-desk");
});

test("the accounts list follows which devices are connected", async ({ signIn }) => {
  const admin = await signIn("pat", { installClock: true });
  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  const row = admin.locator(".account").filter({ hasText: "front-desk" });
  await expect(row).toContainText("Not connected");
  // Filled in the go color when connected, hollow when not, so it is not told by color alone.
  const dot = () =>
    row.locator(".connection").evaluate((element) => {
      const style = getComputedStyle(element, "::before");
      return [style.backgroundColor, style.borderStyle];
    });
  const hollow = "rgba(0, 0, 0, 0)";
  expect(await dot()).toEqual([hollow, "solid"]);
  // The role has no mark of its own, which would look like a second "not connected".
  const roleMark = await row
    .locator(".status")
    .evaluate((element) => getComputedStyle(element, "::before").content);
  expect(roleMark).toBe("none");

  // The list refreshes under an admin who is part way through a new password.
  await row.getByRole("button", { name: "Change password" }).click();
  await row.getByLabel("New password").fill(NEW_PASSWORD);

  const refreshesTo = (text: string) =>
    expect(async () => {
      await admin.clock.fastForward(15_000);
      await expect(row).toContainText(text, { timeout: 1000 });
    }).toPass({ timeout: 15_000 });

  const frontDesk = await signIn("front-desk");
  await refreshesTo("Connected: 1 device");
  expect(await dot()).toEqual(["rgb(30, 107, 69)", "none"]);
  await expect(row.getByLabel("New password")).toHaveValue(NEW_PASSWORD);

  await frontDesk.getByRole("button", { name: "Sign out" }).click();
  await refreshesTo("Not connected");
});

// Tabs of one browser share a sign-in, so signing in to a station in a second tab ends the
// admin's own. Its list must not go on showing the devices of a moment ago as if they were current.
test("an admin tab says so when another account signs in to the same browser", async ({
  signIn,
  serverUrl,
}) => {
  const admin = await signIn("pat", { installClock: true });
  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  await expect(admin.locator(".account")).toHaveCount(3);

  const tab = await admin.context().newPage();
  await tab.goto(serverUrl);
  await tab.getByRole("button", { name: "Sign out" }).click();
  await tab.getByLabel("Username").fill("front-desk");
  await tab.getByLabel("Password").fill(PASSWORD);
  await tab.getByRole("button", { name: "Sign in" }).click();
  await expect(tab.getByRole("button", { name: "Open today's shift" })).toBeVisible();

  await admin.clock.fastForward(15_000);
  await expect(
    admin.getByText("Another account has signed in on this browser", { exact: false }),
  ).toBeVisible();
  await expect(admin.locator(".account")).toHaveCount(0);
});

import { expect, test } from "./fixtures.js";

// One shift is open at a time, and it closes only when no card is still waiting. A shift left
// open overnight is finished on the stations before the day's shift opens. See ADR 0040.

function isoDay(daysAgo: number): string {
  const day = new Date();
  day.setDate(day.getDate() - daysAgo);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

test("yesterday's shift still open is finished before today's opens", async ({
  signIn,
  serverUrl,
}) => {
  const frontDesk = await signIn("front-desk");
  const distribution = await signIn("distribution");
  await expect(frontDesk.getByRole("button", { name: "Open today's shift" })).toBeVisible();

  // Yesterday's shift, left open with two Families still waiting, as the overnight close leaves it.
  const yesterday = await frontDesk.request.post(`${serverUrl}api/shifts`, {
    data: { date: isoDay(1) },
  });
  const shift = await yesterday.json();
  for (const number of [7, 8]) {
    await frontDesk.request.post(`${serverUrl}api/shifts/${shift.id}/cards`, {
      data: {
        clientId: crypto.randomUUID(),
        number,
        familySize: 3,
        arrivalMethod: "Walk",
        intakeInitials: "AB",
      },
    });
  }

  // Today's can't open while it is, so both stations show yesterday's with a red banner. The
  // front desk gets no form, so today's Families can't go into yesterday's shift.
  for (const station of [frontDesk, distribution]) {
    await station.reload();
    await expect(station.locator(".shift-banner")).toContainText("shift is still open");
  }
  await expect(frontDesk.getByRole("heading", { name: "New card" })).toHaveCount(0);
  await expect(frontDesk.getByRole("button", { name: "Open today's shift" })).toHaveCount(0);

  // Card 8's Family was served, so Distribution calls the card back itself and finishes it. See #163.
  await distribution.getByRole("button", { name: "Close shift" }).click();
  const finish = distribution.locator(".confirm");
  await expect(finish.locator(".stop")).toContainText("Cards 7 and 8 are still waiting");
  await finish.getByRole("button", { name: /Call back.*card 8/ }).click();
  await expect(finish.getByRole("button", { name: /Call back.*card 8/ })).toHaveCount(0);
  const served = distribution.locator(".queue-card");
  await served.getByRole("button", { name: "Confirm card 8" }).click();
  await served.getByLabel("Cart 1 (lb)").fill("20");
  await served.getByRole("button", { name: "Mark distributed" }).click();

  // Card 7's Family left. Then the shift closes.
  await expect(finish.locator(".stop")).toContainText("Card 7 is still waiting");
  await finish.getByRole("button", { name: "Left without food" }).click();
  await finish.getByRole("button", { name: "Yes, left without food" }).click();
  await finish.getByRole("button", { name: "Yes, close the shift" }).click();

  // Every station can now open today's shift.
  for (const station of [frontDesk, distribution]) {
    await expect(station.getByRole("button", { name: "Open today's shift" })).toBeVisible();
  }
  await frontDesk.getByRole("button", { name: "Open today's shift" }).click();
  await expect(frontDesk.getByRole("heading", { name: "New card" })).toBeVisible();
  await expect(frontDesk.locator(".shift-banner")).toHaveCount(0);
});

// Reopening an earlier shift used to leave the stations on today's closed one. See #201.
test("an admin corrects an earlier shift after today's has opened and closed", async ({
  signIn,
  serverUrl,
}) => {
  const distribution = await signIn("distribution");
  const admin = await signIn("pat");
  const post = async (path: string, data?: object) => {
    const response = await admin.request.post(`${serverUrl}api/${path}`, { data });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const earlier = await post("shifts", { date: isoDay(1) });
  await post(`shifts/${earlier.id}/returned-batches`, {
    clientId: crypto.randomUUID(),
    weight: 12,
  });
  await post(`shifts/${earlier.id}/close`);
  const today = await post("shifts", { date: isoDay(0) });
  await post(`shifts/${today.id}/close`);
  await expect(distribution.getByText("This shift is closed")).toBeVisible();

  // The station moves to the earlier shift by itself, and its entries can be corrected.
  await post(`admin/shifts/${earlier.id}/reopen`);
  await expect(distribution.locator(".shift-banner")).toContainText("shift is still open");
  await distribution.getByRole("button", { name: "Remove" }).click();
  await expect(distribution.getByRole("button", { name: "Remove" })).toHaveCount(0);

  // Once it closes, the station goes back to today's shift, which is still closed.
  await distribution.getByRole("button", { name: "Close shift" }).click();
  await distribution.getByRole("button", { name: "Yes, close the shift" }).click();
  await expect(distribution.getByText("This shift is closed")).toBeVisible();
  await expect(distribution.getByRole("button", { name: "Open today's shift" })).toHaveCount(0);
});

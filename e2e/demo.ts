// Walks through one whole shift in real browser windows, side by side, for showing the app
// to people. It uses the real server and client with made-up data in a temporary database.
// The front desk is on the left and distribution on the right. An admin window opens over
// the front desk when an admin is needed.
//
//   npm run demo
//
// DEMO_STEP_SECONDS sets the shortest time each step is shown before it happens (default 4).
// DEMO_HEADLESS=true runs it without windows, to check that the script still works.
// DEMO_VIDEO_DIR=<folder> records each window to a .webm file in that folder. The windows
// close by themselves at the end, so that the videos are saved.
// DEMO_VIDEO_SIZE=<width>x<height> sets the video size (default 960x1040, or the window size
// when headless).
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { AddressInfo } from "node:net";
import { chromium, expect } from "@playwright/test";
import type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
import { createAccount } from "../server/accounts.js";
import { buildApp } from "../server/app.js";
import { openDatabase } from "../server/db.js";

const STEP_MS = Number(process.env.DEMO_STEP_SECONDS ?? 4) * 1000;
const HEADLESS = process.env.DEMO_HEADLESS === "true";
const SETTLE_MS = STEP_MS > 0 ? 1500 : 0;
const TYPING_DELAY_MS = STEP_MS > 0 ? 150 : 0;
const HEADLESS_VIEWPORT = { width: 720, height: 850 };
const VIDEO_DIR = process.env.DEMO_VIDEO_DIR ? resolve(process.env.DEMO_VIDEO_DIR) : undefined;
const VIDEO_SIZE = videoSize(process.env.DEMO_VIDEO_SIZE);

function videoSize(setting: string | undefined): { width: number; height: number } {
  const match = setting?.match(/^(\d+)x(\d+)$/);
  if (match) return { width: Number(match[1]), height: Number(match[2]) };
  return HEADLESS ? HEADLESS_VIEWPORT : { width: 960, height: 1040 };
}

interface Station {
  name: string;
  file: string;
  context: BrowserContext;
  page: Page;
}

interface Step {
  station: Station;
  say: string;
  target?: () => Locator;
  act?: () => Promise<void>;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

// Long captions need longer than the minimum, at a comfortable 200 words per minute.
function readingTime(caption: string): number {
  return STEP_MS > 0 ? Math.max(STEP_MS, caption.split(" ").length * 300) : 0;
}

async function openStation(
  browser: Browser,
  name: string,
  url: string,
  side: "left" | "right",
): Promise<Station> {
  const context = await browser.newContext({
    ...(HEADLESS ? { viewport: HEADLESS_VIEWPORT } : { viewport: null }),
    ...(VIDEO_DIR ? { recordVideo: { dir: VIDEO_DIR, size: VIDEO_SIZE } } : {}),
  });
  const page = await context.newPage();
  page.on("pageerror", (error) => console.error(`${name} page error: ${error.message}`));
  if (!HEADLESS) await moveWindow(page, side);
  await page.goto(url);
  const file = `demo-${name.toLowerCase().replaceAll(" ", "-")}.webm`;
  return { name, file, context, page };
}

async function moveWindow(page: Page, side: "left" | "right"): Promise<void> {
  const screen = await page.evaluate(() => ({
    width: window.screen.availWidth,
    height: window.screen.availHeight,
  }));
  const width = Math.floor(screen.width / 2);
  const cdp = await page.context().newCDPSession(page);
  const { windowId } = await cdp.send("Browser.getWindowForTarget");
  await cdp.send("Browser.setWindowBounds", {
    windowId,
    bounds: { left: side === "left" ? 0 : width, top: 0, width, height: screen.height },
  });
  await cdp.detach();
}

// The caption is added by this script and is not part of the app.
async function showCaption(
  page: Page,
  caption: { title: string; text: string; acting: boolean },
): Promise<void> {
  await page.evaluate(({ title, text, acting }) => {
    let bar = document.getElementById("demo-caption");
    if (!bar) {
      bar = document.createElement("div");
      bar.id = "demo-caption";
      bar.style.cssText =
        "position:fixed;left:0;right:0;bottom:0;z-index:1000;padding:12px 16px;" +
        "font:18px/1.35 system-ui,sans-serif;pointer-events:none;box-shadow:0 -2px 8px #0005";
      document.body.append(bar);
      document.body.style.paddingBottom = "150px";
    }
    bar.style.background = acting ? "#1c5d99" : "#495057";
    bar.style.color = "#fff";
    bar.replaceChildren();
    const heading = document.createElement("div");
    heading.style.cssText = "font-size:14px;font-weight:700;letter-spacing:.03em";
    heading.textContent = title;
    const body = document.createElement("div");
    body.textContent = text;
    bar.append(heading, body);
  }, caption);
}

async function highlight(target: Locator): Promise<void> {
  await target.evaluate((element: HTMLElement) => {
    element.scrollIntoView({ block: "center" });
    element.dataset.demoHighlight = "true";
    element.style.outline = "4px solid #f59f00";
    element.style.outlineOffset = "3px";
  });
}

async function clearHighlights(page: Page): Promise<void> {
  await page.evaluate(() => {
    for (const element of document.querySelectorAll<HTMLElement>("[data-demo-highlight]")) {
      delete element.dataset.demoHighlight;
      element.style.outline = "";
      element.style.outlineOffset = "";
    }
  });
}

// What the sections of the walkthrough share: the three stations, and the ways of finding
// things on their screens.
interface Scene {
  frontDesk: Station;
  distribution: Station;
  admin: Station;
  fd: Page;
  dist: Page;
  adm: Page;
  type: (target: Locator, text: string) => Promise<void>;
  ticket: (page: Page, number: number) => Locator;
  fdCard: (number: number, page?: Page) => Locator;
  queueCard: (number: number) => Locator;
  doneCard: (number: number) => Locator;
  infoFrom: Locator;
  returned: Locator;
  partners: Locator;
  partnerRow: (number: number) => Locator;
  finish: Locator;
  closing: Locator;
  reports: Locator;
  newAccount: Locator;
  samRow: Locator;
  signIn: (station: Station, username: string, say: string) => Step;
  stationSignIn: string;
  // Set when the card typed during the Wi-Fi dropout is saved on the device.
  offline: { number: number };
}

// Starting the shift.
function startingTheShift(scene: Scene): Step[] {
  const { frontDesk, distribution, fd, dist, signIn, stationSignIn } = scene;
  return [
    {
      station: frontDesk,
      say: "This walkthrough follows one whole shift with made-up data. The front desk and distribution each have their own screen, as if on two separate devices.",
    },
    signIn(frontDesk, "front-desk", stationSignIn),
    signIn(distribution, "distribution", stationSignIn),
    {
      station: frontDesk,
      say: "The first station to start opens today's shift. There is one shift per date.",
      target: () => fd.getByRole("button", { name: "Open today's shift" }),
      act: () => fd.getByRole("button", { name: "Open today's shift" }).click(),
    },
    {
      station: distribution,
      say: "Distribution sees the shift open by itself, with an empty queue and no reload.",
      target: () => dist.getByRole("heading", { name: "Queue (0)" }),
    },
  ];
}

// The front desk enters Families.
function frontDeskEntersFamilies(scene: Scene): Step[] {
  const { frontDesk, fd, type, infoFrom, fdCard } = scene;
  return [
    {
      station: frontDesk,
      say: "There is no card number to type. The server gives each card its number when it is saved, so several front desks can enter cards at once.",
      target: () => fd.locator(".next-card"),
    },
    {
      station: frontDesk,
      say: "Each ? opens a few lines of help about that part of the screen. This one says whose initials to enter.",
      target: () => fd.getByRole("button", { name: "Help: Whose initials to enter" }),
      act: async () => {
        await fd.getByRole("button", { name: "Help: Whose initials to enter" }).click();
        const help = fd.getByRole("dialog", { name: "Whose initials to enter" });
        await expect(help).toBeVisible();
        await pause(STEP_MS);
        await help.getByRole("button", { name: "Close" }).click();
      },
    },
    {
      station: frontDesk,
      say: "Intake operator records who types a Family's details in at the intake computer, by their initials only. It is required. AB is new this shift, so it is typed.",
      target: () => infoFrom,
      act: () => type(fd.getByLabel("New initials"), "AB"),
    },
    {
      station: frontDesk,
      say: "A Family of 5 arrives. TEFAP bags are worked out from the size: 1 to 4 people get 1 bag, 5 to 8 get 2, and 9 or more get 3.",
      target: () => fd.getByLabel("# in Family"),
      act: () => type(fd.getByLabel("# in Family"), "5"),
    },
    {
      station: frontDesk,
      say: "One tap records the Family's location or transport: East, West, Around corner, Bus, Walk or Other. They parked East.",
      target: () => fd.getByRole("group", { name: "Location or transport" }),
      act: () => fd.getByRole("button", { name: "East", exact: true }).click(),
    },
    {
      station: frontDesk,
      say: "Cheese comes only with a Senior Box, so it can't be tapped until Senior Box is ticked. This Family gets both.",
      target: () => fd.getByRole("button", { name: "Cheese" }),
      act: async () => {
        await fd.getByRole("button", { name: "Senior Box" }).click();
        await fd.getByRole("button", { name: "Cheese" }).click();
      },
    },
    {
      station: frontDesk,
      say: "Note for distribution is for anything they should know. It will stand out on their card as a note from the front desk.",
      target: () => fd.getByLabel("Note for distribution"),
      act: () => type(fd.getByLabel("Note for distribution"), "Needs help carrying to the car"),
    },
    {
      station: frontDesk,
      say: "Saving enters the card once. The green line gives the card's number to hand to the Family, and the form clears for the next Family.",
      target: () => fd.getByRole("button", { name: "Save card" }),
      act: async () => {
        await fd.getByRole("button", { name: "Save card" }).click();
        await expect(fd.locator(".saved")).toBeVisible();
        await highlight(fd.locator(".saved"));
      },
    },
    {
      station: frontDesk,
      say: "A Family of 9 walks in with a Senior Box: 3 TEFAP bags. AB's initials stay chosen from the last card, so nothing needs tapping.",
      target: () => infoFrom,
      act: async () => {
        await type(fd.getByLabel("# in Family"), "9");
        await fd.getByRole("button", { name: "Walk", exact: true }).click();
        await fd.getByRole("button", { name: "Senior Box" }).click();
        await fd.getByRole("button", { name: "Save card" }).click();
      },
    },
    {
      station: frontDesk,
      say: "A Family of 7 came by taxi, which is not one of the choices, so the front desk taps Other. The Other box must then say how they came.",
      target: () => fd.getByRole("button", { name: "Other", exact: true }),
      act: async () => {
        await type(fd.getByLabel("# in Family"), "7");
        await fd.getByRole("button", { name: "Other", exact: true }).click();
        await type(
          fd.getByLabel("Note for distribution (describe location or transport)"),
          "Came by taxi",
        );
      },
    },
    {
      station: frontDesk,
      say: "A second intake operator, CD, typed their details, so their initials are typed in.",
      target: () => fd.getByLabel("New initials"),
      act: async () => {
        await type(fd.getByLabel("New initials"), "CD");
        await fd.getByRole("button", { name: "Save card" }).click();
      },
    },
    {
      station: frontDesk,
      say: "The radio person hears there are really 6 of them. Card 3 has not been called back yet, so the front desk can correct it itself.",
      target: () => fdCard(3).getByRole("button", { name: "Correct details" }),
      act: async () => {
        await fdCard(3).getByRole("button", { name: "Correct details" }).click();
        await fdCard(3).locator(".correct").getByLabel("# in Family").fill("6");
      },
    },
    {
      station: frontDesk,
      say: "Saving the correction updates the card at both stations. Once a card is called back, only distribution can correct it.",
      target: () => fdCard(3).getByRole("button", { name: "Save correction" }),
      act: async () => {
        await fdCard(3).getByRole("button", { name: "Save correction" }).click();
        await expect(fdCard(3)).toContainText("Family of 6");
      },
    },
    {
      station: frontDesk,
      say: "By mistake, the same Family is entered a second time, as card 4. CD's initials stay chosen. An admin will remove the card later.",
      target: () => infoFrom,
      act: async () => {
        await type(fd.getByLabel("# in Family"), "6");
        await fd.getByRole("button", { name: "Other", exact: true }).click();
        await type(
          fd.getByLabel("Note for distribution (describe location or transport)"),
          "Came by taxi",
        );
        await fd.getByRole("button", { name: "Save card" }).click();
        await expect(fd.getByRole("heading", { name: "Cards (4)" })).toBeVisible();
      },
    },
  ];
}

// Calling back.
function callingBack(scene: Scene): Step[] {
  const { frontDesk, fdCard } = scene;
  return [
    {
      station: frontDesk,
      say: "When it is a Family's turn, the front desk taps Call back, as on the radio. Here card 2 is called by mistake.",
      target: () => fdCard(2).getByRole("button", { name: "Call back" }),
      act: () => fdCard(2).getByRole("button", { name: "Call back" }).click(),
    },
    {
      station: frontDesk,
      say: "Undo call back sends the card back to waiting, and it leaves distribution's queue.",
      target: () => fdCard(2).getByRole("button", { name: "Undo call back" }),
      act: () => fdCard(2).getByRole("button", { name: "Undo call back" }).click(),
    },
    {
      station: frontDesk,
      say: "Card 1 is called back instead.",
      target: () => fdCard(1).getByRole("button", { name: "Call back" }),
      act: () => fdCard(1).getByRole("button", { name: "Call back" }).click(),
    },
  ];
}

// Distribution serves the first Family.
function firstFamilyServed(scene: Scene): Step[] {
  const { frontDesk, distribution, type, fdCard, queueCard, doneCard } = scene;
  return [
    {
      station: distribution,
      say: "The card appears in distribution's queue straight away, with what to give on its own line, the intake operator, and the front desk's note.",
      target: () => queueCard(1),
    },
    {
      station: distribution,
      say: "Distribution checks the card number and details against the call back, then confirms.",
      target: () => queueCard(1).getByRole("button", { name: "Confirm card 1" }),
      act: () => queueCard(1).getByRole("button", { name: "Confirm card 1" }).click(),
    },
    {
      station: frontDesk,
      say: "The front desk sees the card confirmed on its own list.",
      target: () => fdCard(1).locator(".status.confirmed"),
    },
    {
      station: distribution,
      say: "Carts follow the Family's size: 1 to 7 people get 1 cart, 8 to 11 get 2, and 12 or more get 3. This Family of 5 has one cart to weigh.",
      target: () => queueCard(1).getByLabel("Cart 1 (lb)"),
      act: () => type(queueCard(1).getByLabel("Cart 1 (lb)"), "20.5"),
    },
    {
      station: distribution,
      say: "Everything is filled in, so Mark distributed moves the card straight to the distributed list, with its 20.5 lb.",
      target: () => queueCard(1).getByRole("button", { name: "Mark distributed" }),
      act: async () => {
        await queueCard(1).getByRole("button", { name: "Mark distributed" }).click();
        await highlight(doneCard(1));
      },
    },
  ];
}

// A correction, the stop for a cart not weighed, and the extras reminder.
function correctionAndStop(scene: Scene): Step[] {
  const { frontDesk, distribution, type, fdCard, queueCard } = scene;
  return [
    {
      station: frontDesk,
      say: "The front desk calls back cards 2 and 3.",
      act: async () => {
        await fdCard(2).getByRole("button", { name: "Call back" }).click();
        await fdCard(3).getByRole("button", { name: "Call back" }).click();
      },
    },
    {
      station: distribution,
      say: "Card 2's Family says there are really 8 of them, not 9. Distribution can correct the card, including its location or transport and the note for distribution.",
      target: () => queueCard(2).getByRole("button", { name: "Correct details" }),
      act: async () => {
        await queueCard(2).getByRole("button", { name: "Correct details" }).click();
        await queueCard(2).locator(".correct").getByLabel("# in Family").fill("8");
      },
    },
    {
      station: distribution,
      say: "Saving the correction changes TEFAP bags from 3 to 2 by themselves. A Family of 8 or 9 has two carts either way.",
      target: () => queueCard(2).getByRole("button", { name: "Save correction" }),
      act: () => queueCard(2).getByRole("button", { name: "Save correction" }).click(),
    },
    {
      station: frontDesk,
      say: "The front desk sees the correction too, so both stations always share one record.",
      target: () => fdCard(2).filter({ hasText: "Family of 8" }),
    },
    {
      station: distribution,
      say: "Distribution confirms card 2 but enters only the first cart before tapping Mark distributed.",
      target: () => queueCard(2).getByRole("button", { name: "Confirm card 2" }),
      act: async () => {
        await queueCard(2).getByRole("button", { name: "Confirm card 2" }).click();
        await type(queueCard(2).getByLabel("Cart 1 (lb)"), "30");
        await queueCard(2).getByRole("button", { name: "Mark distributed" }).click();
      },
    },
    {
      station: distribution,
      say: "Every cart must be weighed, so the app stops in red and names the cart to weigh. The card stays in the queue.",
      target: () => queueCard(2).locator(".stop"),
    },
    {
      station: distribution,
      say: "The second cart is weighed, and now the card is marked distributed.",
      target: () => queueCard(2).getByLabel("Cart 2 (lb)"),
      act: async () => {
        await type(queueCard(2).getByLabel("Cart 2 (lb)"), "12");
        await queueCard(2).getByRole("button", { name: "Mark distributed" }).click();
      },
    },
    {
      station: distribution,
      say: "Card 3 is a Family of 6, so its Give list also reminds distribution of extra meat, deli or bakery. There is nothing to tick.",
      target: () => queueCard(3).locator(".give"),
    },
    {
      station: distribution,
      say: "Distribution confirms card 3, weighs its one cart, and marks it distributed.",
      target: () => queueCard(3).getByRole("button", { name: "Confirm card 3" }),
      act: async () => {
        await queueCard(3).getByRole("button", { name: "Confirm card 3" }).click();
        await type(queueCard(3).getByLabel("Cart 1 (lb)"), "25");
        await queueCard(3).getByRole("button", { name: "Mark distributed" }).click();
      },
    },
  ];
}

// An admin removes the duplicate card.
function adminRemovesDuplicate(scene: Scene): Step[] {
  const { frontDesk, admin, fd, adm, fdCard, signIn } = scene;
  return [
    signIn(
      admin,
      "pat",
      "Staff have their own admin sign-in. Here an admin signs in to remove the duplicate card 4.",
    ),
    {
      station: admin,
      say: "Only an admin sees Delete. It asks once more, because deleting cannot be undone.",
      target: () => fdCard(4, adm).getByRole("button", { name: "Delete" }),
      act: async () => {
        await fdCard(4, adm).getByRole("button", { name: "Delete" }).click();
        await highlight(fdCard(4, adm));
      },
    },
    {
      station: admin,
      say: "Confirming keeps the card at every station, struck out, so no one wonders where its number went. Recent activity keeps a record of what it held.",
      target: () => fdCard(4, adm).getByRole("button", { name: "Yes, delete" }),
      act: () => fdCard(4, adm).getByRole("button", { name: "Yes, delete" }).click(),
    },
    {
      station: frontDesk,
      say: "Back at the front desk, card 4 is struck out and marked Deleted, and it is no longer counted.",
      target: () => fd.getByRole("heading", { name: "Cards (3)" }),
    },
  ];
}

// A Wi-Fi dropout.
function wifiDropout(scene: Scene): Step[] {
  const { frontDesk, fd, type, fdCard, infoFrom, offline } = scene;
  return [
    {
      station: frontDesk,
      say: "What if the Wi-Fi drops? Here the front desk loses its connection, and a warning appears.",
      act: async () => {
        await fd.context().setOffline(true);
        await expect(fd.getByText("Connection lost")).toBeVisible({ timeout: 15000 });
      },
    },
    {
      station: frontDesk,
      say: "The line keeps moving. A Family of 2 arrives by bus. With no connection the server cannot give a number, so it is typed from the card stack, and the card is saved on this device.",
      target: () => fd.getByLabel("# in Family"),
      act: async () => {
        // The next card in the stack, one above the highest card listed.
        const listed = await fd.locator("li.card-row:not(.pending-card) .ticket").allTextContents();
        await type(fd.getByLabel("Card #"), String(Math.max(0, ...listed.map(Number)) + 1));
        await type(fd.getByLabel("# in Family"), "2");
        await fd.getByRole("button", { name: "Bus", exact: true }).click();
        await infoFrom.getByRole("button", { name: "AB", exact: true }).click();
        await fd.getByRole("button", { name: "Save card" }).click();
        await expect(fd.locator(".pending-card")).toBeVisible();
        offline.number = Number(await fd.locator(".pending-card .ticket").textContent());
      },
    },
    {
      station: frontDesk,
      say: "The card is marked as waiting to send, so nobody mistakes it for one that has arrived.",
      target: () => fd.locator(".pending-card"),
    },
    {
      station: frontDesk,
      say: "When the connection returns, waiting entries are sent by themselves, in order and without duplicates.",
      act: async () => {
        await fd.context().setOffline(false);
        await expect(fd.getByText("waiting to send")).toHaveCount(0, { timeout: 15000 });
      },
    },
    {
      station: frontDesk,
      say: "The card is now a normal card on the shared record, waiting to be called back.",
      target: () => fdCard(offline.number).locator(".status.entered"),
    },
  ];
}

// Returned items.
function returnedItems(scene: Scene): Step[] {
  const { distribution, type, returned } = scene;
  return [
    {
      station: distribution,
      say: "Returned items are weighed through the shift and added with Add returned weight. They are not tied to a card.",
      target: () => returned.getByLabel("Weight (lb)"),
      act: async () => {
        await type(returned.getByLabel("Weight (lb)"), "3.5");
        await returned.getByRole("button", { name: "Add returned weight" }).click();
        // The form clears once the first weight is saved, so the second waits for that.
        await expect(returned.locator("li").filter({ hasText: /^3\.5 lb/ })).toBeVisible();
        await type(returned.getByLabel("Weight (lb)"), "2");
        await returned.getByRole("button", { name: "Add returned weight" }).click();
        await expect(returned.locator("li").filter({ hasText: /^2 lb/ })).toBeVisible();
      },
    },
    {
      station: distribution,
      say: "The 2 lb entry was a mistake, so Remove takes it away.",
      target: () => returned.locator("li").filter({ hasText: /^2 lb/ }),
      act: () =>
        returned
          .locator("li")
          .filter({ hasText: /^2 lb/ })
          .getByRole("button", { name: "Remove" })
          .click(),
    },
  ];
}

// Door Dash and Helping Hands.
function partnerFamilies(scene: Scene): Step[] {
  const { distribution, type, partners, partnerRow } = scene;
  return [
    {
      station: distribution,
      say: "At the end of the shift, distribution opens End of shift and enters each Door Dash and Helping Hands Family as a card. This one came through Door Dash.",
      target: () => partners,
      act: async () => {
        await partners.locator("summary").click();
        await partners.getByRole("button", { name: "Door Dash", exact: true }).click();
      },
    },
    {
      station: distribution,
      say: "Door Dash Families get no Senior Box, so choosing Door Dash turns that button off. This Family of 4 has one cart. Card # stays blank, so the server gives the next number.",
      target: () => partners.getByRole("button", { name: "Senior Box" }),
      act: async () => {
        await type(partners.getByLabel("# in Family"), "4");
        await type(partners.getByLabel("Cart 1 (lb)"), "40");
        await partners.getByRole("button", { name: "Add partner Family" }).click();
        await expect(partnerRow(6)).toBeVisible();
      },
    },
    {
      station: distribution,
      say: "A Helping Hands Family of 6 has two TEFAP bags and one cart.",
      target: () => partners.getByRole("button", { name: "Add partner Family" }),
      act: async () => {
        await partners.getByRole("button", { name: "Helping Hands", exact: true }).click();
        await type(partners.getByLabel("# in Family"), "6");
        await type(partners.getByLabel("Cart 1 (lb)"), "35");
        await partners.getByRole("button", { name: "Add partner Family" }).click();
        await expect(partnerRow(7)).toBeVisible();
      },
    },
    {
      station: distribution,
      say: "Both partner Families are listed here, as cards 6 and 7. They never pass the front desk, so they stay off its list.",
      target: () => partnerRow(7),
    },
  ];
}

// Live totals.
function liveTotals(scene: Scene): Step[] {
  const { frontDesk, fd, dist } = scene;
  return [
    {
      station: frontDesk,
      say: "Nobody adds up pages by hand anymore. Both stations can open the same live totals at any time.",
      target: () => fd.getByRole("button", { name: "Totals", exact: true }),
      act: async () => {
        await fd.getByRole("button", { name: "Totals", exact: true }).click();
        await dist.getByRole("button", { name: "Totals", exact: true }).click();
      },
    },
    {
      station: frontDesk,
      say: "Door Dash and Helping Hands have their own lines under Families and weight: 2 Families and 75 lb.",
      target: () => fd.locator(".totals"),
    },
  ];
}

// Closing: a Family who left, and its undo.
function closingTheShift(scene: Scene): Step[] {
  const { frontDesk, distribution, fd, dist, type, fdCard, queueCard, finish, closing, offline } =
    scene;
  return [
    {
      station: distribution,
      say: "Distribution taps Close shift, but a card is still waiting, so the shift can't close yet. The red message lists every card that must first be distributed or marked left without food.",
      act: async () => {
        await dist.getByRole("button", { name: "Distribution", exact: true }).click();
        await finish.getByRole("button", { name: "Close shift" }).click();
        await highlight(closing);
      },
    },
    {
      station: distribution,
      say: "The Family of 2 left before being served. Left without food records that, and they are counted on their own line.",
      target: () => closing.getByRole("button", { name: "Left without food" }),
      act: async () => {
        await closing.getByRole("button", { name: "Left without food" }).click();
        await closing.getByRole("button", { name: "Yes, left without food" }).click();
      },
    },
    {
      station: distribution,
      say: "But the Family comes back after all. Distribution keeps the shift open for them.",
      target: () => closing.getByRole("button", { name: "Keep it open" }),
      act: () => closing.getByRole("button", { name: "Keep it open" }).click(),
    },
    {
      station: distribution,
      say: "Undo on the left-without-food card sends it back to the front desk as waiting.",
      target: () => dist.locator(".cards > li", { hasText: "Left without food" }),
      act: () =>
        dist
          .locator(".cards > li", { hasText: "Left without food" })
          .getByRole("button", { name: "Undo" })
          .click(),
    },
    {
      station: frontDesk,
      say: "The front desk calls them back again.",
      act: async () => {
        await fd.getByRole("button", { name: "Front desk", exact: true }).click();
        await fdCard(offline.number).getByRole("button", { name: "Call back" }).click();
      },
    },
    {
      station: distribution,
      say: "Distribution confirms, weighs their one cart at 9 lb, and marks them distributed.",
      target: () => queueCard(offline.number),
      act: async () => {
        const card = queueCard(offline.number);
        await card.getByRole("button", { name: `Confirm card ${offline.number}` }).click();
        await type(card.getByLabel("Cart 1 (lb)"), "9");
        await card.getByRole("button", { name: "Mark distributed" }).click();
        await expect(dist.getByRole("heading", { name: "Queue (0)" })).toBeVisible();
      },
    },
    {
      station: distribution,
      say: "Every Family is served, so nothing stops the close. It must still be confirmed, and only an admin can reopen the shift.",
      target: () => finish.getByRole("button", { name: "Close shift" }),
      act: () => finish.getByRole("button", { name: "Close shift" }).click(),
    },
    {
      station: distribution,
      say: "Confirming locks the shift.",
      target: () => dist.getByRole("button", { name: "Yes, close the shift" }),
      act: () => dist.getByRole("button", { name: "Yes, close the shift" }).click(),
    },
    {
      station: frontDesk,
      say: "Both stations lock at once and show the final totals: 6 Families, 171.5 lb out, 3.5 lb back, so 168 lb net. TEFAP bags, Senior Boxes and Cheese are counted too.",
      target: () => fd.getByText("This shift is closed"),
    },
  ];
}

// The admin screen.
function adminScreen(scene: Scene): Step[] {
  const { admin, adm, type, reports, newAccount, samRow } = scene;
  return [
    {
      station: admin,
      say: "The Admin screen lists this month's shifts and their totals. Show totals does the same for any range of dates. A closed shift can be reopened to correct it.",
      act: async () => {
        await adm.getByRole("button", { name: "Admin", exact: true }).click();
        await reports.getByRole("button", { name: "Show totals" }).click();
        await expect(reports.getByText("All shifts in range")).toBeVisible();
        await highlight(reports.locator(".report-combined"));
      },
    },
    {
      station: admin,
      say: "Three downloads open in a spreadsheet: a daily recap laid out like the Daily Numbers Recap sheet, one row per shift, or one row per card.",
      target: () => reports.getByRole("link", { name: "Download daily recap (CSV)" }),
    },
    {
      station: admin,
      say: "Admins manage sign-ins, and choose the role of each new one. Here a new admin, sam, is added.",
      target: () => newAccount,
      act: async () => {
        await type(newAccount.getByLabel("Username"), "sam");
        await newAccount.getByLabel("Password").fill(randomBytes(12).toString("base64url"));
        await newAccount.getByLabel("Admin", { exact: true }).check();
        await newAccount.getByRole("button", { name: "Add account" }).click();
        await expect(samRow).toBeVisible();
      },
    },
    {
      station: admin,
      say: "Change password sets a new one. Changing a station's password signs that station out on every device.",
      target: () => samRow.getByRole("button", { name: "Change password" }),
      act: async () => {
        await samRow.getByRole("button", { name: "Change password" }).click();
        await samRow.getByLabel("New password").fill(randomBytes(12).toString("base64url"));
        await samRow.getByRole("button", { name: "Save password" }).click();
        await expect(adm.getByText("Password changed for sam")).toBeVisible();
      },
    },
    {
      station: admin,
      say: "Remove takes away an account that was never used. One that has been used is turned off instead, which signs it out everywhere. Nobody can remove themselves.",
      target: () => samRow.getByRole("button", { name: "Remove" }),
      act: async () => {
        await samRow.getByRole("button", { name: "Remove" }).click();
        await samRow.getByRole("button", { name: "Yes, remove" }).click();
        await expect(samRow).toHaveCount(0);
      },
    },
    {
      station: admin,
      say: "Recent activity shows which station or admin made each change.",
      target: () =>
        adm
          .locator("section.panel")
          .filter({ has: adm.getByRole("heading", { name: "Recent activity" }) }),
    },
  ];
}

// Help.
function helpScreen(scene: Scene): Step[] {
  const { frontDesk, distribution, fd, dist } = scene;
  return [
    {
      station: frontDesk,
      say: "Every station has a Help tab with its own guide, which works even during a Wi-Fi dropout.",
      target: () => fd.getByRole("button", { name: "Help", exact: true }),
      act: async () => {
        await fd.getByRole("button", { name: "Help", exact: true }).click();
        await expect(fd.locator(".guide")).toBeVisible();
      },
    },
    {
      station: frontDesk,
      say: "Getting started explains signing in, opening the shift and what to do if the Wi-Fi drops.",
      target: () => fd.getByRole("button", { name: "Getting started" }),
      act: () => fd.getByRole("button", { name: "Getting started" }).click(),
    },
    {
      station: distribution,
      say: "Distribution's Help tab opens the distribution guide.",
      target: () => dist.getByRole("button", { name: "Help", exact: true }),
      act: async () => {
        await dist.getByRole("button", { name: "Help", exact: true }).click();
        await expect(dist.locator(".guide")).toBeVisible();
      },
    },
  ];
}

async function run(
  frontDesk: Station,
  distribution: Station,
  admin: Station,
  password: string,
): Promise<void> {
  const fd = frontDesk.page;
  const dist = distribution.page;
  const adm = admin.page;
  const type = (target: Locator, text: string) =>
    target.pressSequentially(text, { delay: TYPING_DELAY_MS });
  // Cards are found by the number on their ticket.
  const ticket = (page: Page, number: number) =>
    page.locator(".ticket").filter({ hasText: new RegExp(`^${number}$`) });
  const fdCard = (number: number, page = fd) =>
    page.locator(".cards > li").filter({ has: ticket(page, number) });
  const queueCard = (number: number) =>
    dist.locator(".queue-card").filter({ has: ticket(dist, number) });
  const doneCard = (number: number) =>
    dist
      .locator("section", { hasText: "Distributed (" })
      .locator("li")
      .filter({ has: ticket(dist, number) });
  const infoFrom = fd.getByRole("group", { name: "Intake operator" });
  const returned = dist.locator("section", { hasText: "Returned items" });
  const partners = dist.locator("section", { hasText: "End of shift" });
  const partnerRow = (number: number) =>
    partners.locator("li").filter({ has: ticket(dist, number) });
  const finish = dist.locator("section.panel", { hasText: "Finish" });
  const closing = dist.locator(".confirm");
  const reports = adm
    .locator("section.panel")
    .filter({ has: adm.getByRole("heading", { name: "Shifts and reports" }) });
  const accounts = adm
    .locator("section.panel")
    .filter({ has: adm.getByRole("heading", { name: "Accounts" }) });
  const newAccount = accounts.locator("form", { hasText: "Add account" });
  const samRow = accounts.locator(".account").filter({ hasText: "sam" });
  // Set when the card typed during the Wi-Fi dropout is saved on the device.
  const offline = { number: 0 };

  const signIn = (station: Station, username: string, say: string): Step => ({
    station,
    say,
    target: () => station.page.getByRole("button", { name: "Sign in" }),
    act: async () => {
      await type(station.page.getByLabel("Username"), username);
      await station.page.getByLabel("Password").fill(password);
      await station.page.getByRole("button", { name: "Sign in" }).click();
      await expect(station.page.getByRole("button", { name: "Sign out" })).toBeVisible();
    },
  });
  const stationSignIn =
    "Each station signs in with its own login, which decides what it can do. Stations stay signed in, so volunteers rarely see this.";

  const scene: Scene = {
    frontDesk,
    distribution,
    admin,
    fd,
    dist,
    adm,
    type,
    ticket,
    fdCard,
    queueCard,
    doneCard,
    infoFrom,
    returned,
    partners,
    partnerRow,
    finish,
    closing,
    reports,
    newAccount,
    samRow,
    signIn,
    stationSignIn,
    offline,
  };
  const steps: Step[] = [
    ...startingTheShift(scene),
    ...frontDeskEntersFamilies(scene),
    ...callingBack(scene),
    ...firstFamilyServed(scene),
    ...correctionAndStop(scene),
    ...adminRemovesDuplicate(scene),
    ...wifiDropout(scene),
    ...returnedItems(scene),
    ...partnerFamilies(scene),
    ...liveTotals(scene),
    ...closingTheShift(scene),
    ...adminScreen(scene),
    ...helpScreen(scene),
  ];

  const stations = [frontDesk, distribution, admin];
  for (const [index, step] of steps.entries()) {
    // The admin window covers the front desk, so the acting window comes to the front.
    if (!HEADLESS) await step.station.page.bringToFront();
    for (const station of stations) {
      const acting = station === step.station;
      await showCaption(station.page, {
        title: `STEP ${index + 1} OF ${steps.length} · ${station.name}${acting ? " · WATCH THIS SCREEN" : ""}`,
        text: step.say,
        acting,
      });
    }
    if (step.target) await highlight(step.target());
    await pause(readingTime(step.say));
    if (step.act) await step.act();
    await clearHighlights(step.station.page);
    await pause(SETTLE_MS);
  }

  // Figures the captions state, so that a change to the app can't leave them wrong.
  const expected: [string, string][] = [
    ["Total # of families", "6"],
    ["Total weight", "171.5 lb"],
    ["Total return weight", "3.5 lb"],
    ["Net weight", "168 lb"],
  ];
  for (const station of [frontDesk, distribution]) {
    const page = station.page;
    const row = (label: string) =>
      page
        .locator(".totals tr")
        .filter({ has: page.getByRole("rowheader", { name: label, exact: true }) });
    await page.getByRole("button", { name: "Totals", exact: true }).click();
    for (const [label, value] of expected) {
      await expect(row(label).locator("td")).toHaveText(value);
    }
    await expect(row("Families: Door Dash and Helping Hands").locator("td")).toHaveText("2");
    await expect(row("Weight: Door Dash and Helping Hands").locator("td")).toHaveText("75 lb");
  }

  for (const station of stations) {
    await showCaption(station.page, {
      title: `END OF WALKTHROUGH · ${station.name}`,
      text: VIDEO_DIR
        ? "That was one whole shift, from opening to closing."
        : "Close any window to finish.",
      acting: false,
    });
  }
  if (VIDEO_DIR) await pause(STEP_MS);
}

// Closes each window so that its video is written, then names the files by station.
async function saveVideos(stations: Station[]): Promise<void> {
  if (!VIDEO_DIR) return;
  for (const station of stations) {
    const video = station.page.video();
    await station.context.close();
    if (!video) continue;
    try {
      const path = join(VIDEO_DIR, station.file);
      await video.saveAs(path);
      await video.delete();
      console.log(`Saved video: ${path}`);
    } catch (error) {
      console.error(`Could not save the ${station.name} video: ${String(error)}`);
    }
  }
}

const db = openDatabase(":memory:");
// Only for this temporary database, which disappears when the demo ends.
const password = randomBytes(18).toString("base64url");
await createAccount(db, { username: "front-desk", password, role: "front_desk" });
await createAccount(db, { username: "distribution", password, role: "distribution" });
await createAccount(db, { username: "pat", password, role: "admin" });
const app = await buildApp({ db, cookieSecure: false, clientDir: resolve("dist/client") });
await app.listen({ port: 0, host: "127.0.0.1" });
const { port } = app.server.address() as AddressInfo;
const url = `http://127.0.0.1:${port}/`;

if (VIDEO_DIR) mkdirSync(VIDEO_DIR, { recursive: true });
const browser = await chromium.launch({
  headless: HEADLESS,
  ignoreDefaultArgs: ["--enable-automation"],
});
const stations: Station[] = [];
let failed = false;
try {
  const admin = await openStation(browser, "ADMIN", url, "left");
  const frontDesk = await openStation(browser, "FRONT DESK", url, "left");
  const distribution = await openStation(browser, "DISTRIBUTION", url, "right");
  stations.push(frontDesk, distribution, admin);
  await run(frontDesk, distribution, admin, password);
  console.log("Walkthrough finished.");
  if (!HEADLESS && !VIDEO_DIR) {
    await Promise.race([
      ...stations.map((station) => new Promise((done) => station.page.once("close", done))),
      new Promise((done) => browser.once("disconnected", done)),
    ]);
  }
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await saveVideos(stations);
  await browser.close();
  await app.close();
  db.close();
}
process.exit(failed ? 1 : 0);

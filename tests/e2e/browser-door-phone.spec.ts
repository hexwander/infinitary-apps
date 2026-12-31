import { type Browser, chromium, expect, type Locator, type Page, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody, panelBody } from "./frames";
import { launchApp } from "./launch";
import { type Point, settled, within } from "./layout";
import { pairTab } from "./pairedBrowser";
import { readSavedData } from "./savedData";
import { shownCard, shownEntry } from "./stack";

/**
 * The phone layout in a real paired tab (docs/browser-door.md, "On a phone's
 * screen"), from the approved plan for opening the first mate in a browser,
 * part 4: at a phone's 393 x 852 the tab shows the iPhone app's screens. A
 * finger on a card's body, which the door's frame keeps from the page, turns
 * the card under the door's own policy; Tasks shows the captain's tasks, with
 * search as its only button; Settings says the first mate's computer is live; and a choice pressed on
 * the phone reaches the first mate's computer. A finger that starts on any
 * part of a long card moves its words, up to its last button (INF-24186's
 * approved plan, part "footer-follows-words"). The layout itself is
 * tests/browser/phone-layout.test.tsx's.
 */

const FIRST = "Choose the harbour for Friday";
const SECOND = "Read the tide table";
const TASK = "Paint the harbour wall";
const LONG = "Agree the harbour's winter rules";
const LONG_BODY = Array.from(
  { length: 12 },
  (_, n) =>
    `<p>Rule ${n + 1}. A boat over nine metres takes the outer wall from October to March, and its owner tells the harbour office the day before it leaves.</p>`,
).join("");
/** Long enough together, in the reply box's column, that the footer comes after the words. */
const LONG_CHOICES = ["Agree every rule", "Ask the boat owners", "Leave them for spring"];

/** Drags one finger over the page, as a phone sends it. */
async function drag(tab: Page, from: Point, dx: number, dy: number): Promise<void> {
  const input = await tab.context().newCDPSession(tab);
  const send = (type: "touchStart" | "touchMove" | "touchEnd", at?: Point) =>
    input.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
  await send("touchStart", from);
  for (let step = 1; step <= 8; step++)
    await send("touchMove", { x: from.x + (dx * step) / 8, y: from.y + (dy * step) / 8 });
  await send("touchEnd");
  await input.detach();
}

/** Drags one finger sideways over the shown card's body. */
async function swipeBody(tab: Page, title: string, dx: number): Promise<void> {
  const box = await cardBody(tab, title).locator("p").first().boundingBox();
  if (!box) throw new Error(`${title} drew no body`);
  await drag(tab, { x: 196, y: box.y + box.height / 2 }, dx, 0);
}

const scrolled = (tab: Page) =>
  settled(tab, () =>
    shownEntry(tab)
      .locator("[data-card-body]")
      .evaluate((element) => element.scrollTop),
  );

/** Whether the whole of `part` stands inside the shown card, once the words are still. */
async function inSight(tab: Page, part: Locator): Promise<boolean> {
  await scrolled(tab);
  const [box, card] = [
    await part.boundingBox(),
    await shownEntry(tab).locator("[data-card-body]").boundingBox(),
  ];
  return !!box && !!card && within(box, card).length === 0;
}

/** Where the words stand once one finger has dragged up or down from the middle of `part`, against where they stood. */
async function draggedFrom(tab: Page, part: Locator, dy: number): Promise<"up" | "down" | "still"> {
  const before = await scrolled(tab);
  const box = await part.boundingBox();
  if (!box) throw new Error("The shown card drew no such part");
  await drag(tab, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 0, dy);
  const after = await scrolled(tab);
  return after === before ? "still" : after > before ? "up" : "down";
}

test("a paired phone shows the iPhone app's screens, and a finger on a card's body turns it", async () => {
  const userDataDir = scratchDir("infinitary-browser-phone-");
  const db = openDatabase(userDataDir);
  const cards = new CardStore(db);
  for (const [index, title] of [FIRST, SECOND].entries())
    cards.upsert({
      id: `harbour-${index + 1}`,
      title,
      author: "firstmate",
      meta: "firstmate",
      priority: 50 - index,
      body: "<p>The east harbour has room on Friday; the west one is full until Sunday.</p>",
      status: "ready",
      createdAt: Date.now(),
      actions: [{ id: "east", label: "Take the east harbour", default: true }],
    });
  seedTask(new TaskService({ db, strict: true }), {
    id: "harbour-wall",
    title: TASK,
    status: "queued",
    startPolicy: "on-request",
  });
  db.close();
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()) },
  });
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    const tab = await browser.newPage({
      viewport: { width: 393, height: 852 },
      hasTouch: true,
      isMobile: true,
    });
    await pairTab(launched.app, launched.page, tab);
    await expect(shownCard(tab, FIRST)).toBeVisible();
    await expect(tab.locator("[data-rail]")).toHaveCount(0);

    await swipeBody(tab, FIRST, -170);
    await expect(shownCard(tab, SECOND)).toBeVisible();
    await swipeBody(tab, SECOND, 170);
    await expect(shownCard(tab, FIRST)).toBeVisible();

    await tab.getByRole("tab", { name: m.phoneTabTasks(), exact: true }).tap();
    const board = tab.locator('[data-side-panel="now"]');
    const tasks = panelBody(tab, "now");
    // e2e-frame-actions: native -- the tab is a real browser with a touch screen, and a finger reaching the panel is what this checks.
    await tasks.getByRole("button", { name: /^backlog/i }).tap();
    // The panel's own box can clip its frame to nothing, which only the viewport's reading sees.
    await expect(tasks.getByText(TASK, { exact: true })).toBeInViewport({ ratio: 1 });
    await expect(board.locator("header").getByRole("button")).toHaveCount(1);
    await tab.getByRole("button", { name: m.phoneCommonSettings(), exact: true }).tap();
    const settings = tab.getByRole("dialog", { name: m.phoneCommonSettings(), exact: true });
    await expect(settings.locator("[data-phone-open=computer]")).toContainText(m.phoneReachLive());
    await settings.getByRole("button", { name: m.phoneCommonDone(), exact: true }).tap();

    await tab.getByRole("tab", { name: m.phoneTabHome(), exact: true }).tap();
    await shownEntry(tab).getByRole("button", { name: "Take the east harbour", exact: true }).tap();
    await expect(shownCard(tab, SECOND)).toBeVisible();
    await expect
      .poll(() =>
        readSavedData(userDataDir, (saved) =>
          saved.prepare("SELECT chosen_action FROM cards WHERE id = ?").get("harbour-1"),
        ),
      )
      .toEqual({ chosen_action: "east" });
  } finally {
    await browser?.close();
    await launched.close();
  }
});

test("a finger that starts anywhere on a long card moves its words, down to its last button", async () => {
  const userDataDir = scratchDir("infinitary-browser-phone-long-");
  const db = openDatabase(userDataDir);
  const cards = new CardStore(db);
  cards.upsert({
    id: "harbour-rules",
    title: LONG,
    author: "firstmate",
    meta: "firstmate",
    priority: 50,
    body: LONG_BODY,
    status: "ready",
    createdAt: Date.now(),
    actions: LONG_CHOICES.map((label, index) => ({
      id: `choice-${index}`,
      label,
      ...(index === 0 ? { default: true as const } : {}),
    })),
  });
  cards.upsert({
    id: "harbour-tides",
    title: SECOND,
    author: "firstmate",
    meta: "firstmate",
    priority: 40,
    body: "<p>High water is at nine.</p>",
    status: "ready",
    createdAt: Date.now(),
    actions: [],
  });
  db.close();
  const launched = await launchApp({
    userDataDir,
    withMockProvider: true,
    env: { INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()) },
  });
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch();
    const tab = await browser.newPage({
      viewport: { width: 402, height: 620 },
      hasTouch: true,
      isMobile: true,
    });
    await pairTab(launched.app, launched.page, tab);
    await expect(shownCard(tab, LONG)).toBeVisible();
    await expect(cardBody(tab, LONG).getByText("Rule 12.")).toBeAttached();

    const card = shownEntry(tab);
    expect(await draggedFrom(tab, card.locator("[data-card-head]"), -80)).toBe("up");
    const last = card.getByRole("button", { name: LONG_CHOICES[2], exact: true });
    const words = { x: 201, y: 300 };
    const readOn = async () => {
      for (let turn = 0; turn < 20 && !(await inSight(tab, last)); turn++)
        await drag(tab, words, 0, -200);
    };
    await readOn();
    expect(await inSight(tab, last)).toBe(true);

    for (const part of [card.getByRole("textbox"), last]) {
      expect(await draggedFrom(tab, part, 120)).toBe("down");
      await readOn();
    }
    // No drag was a press: the card still waits for a choice, and a sideways one turns it.
    await expect(shownCard(tab, LONG)).toBeVisible();
    await drag(tab, words, -180, 0);
    await expect(shownCard(tab, SECOND)).toBeVisible();
  } finally {
    await browser?.close();
    await launched.close();
  }
});

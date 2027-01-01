import { writeFileSync } from "node:fs";
import { chromium, expect, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardService } from "../../src/core/orchestrator/cardService";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { TaskService } from "../../src/core/tasks/taskService";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { launchApp } from "./launch";
import { pairTab } from "./pairedBrowser";
import { shownCard, shownEntry } from "./stack";

// Throwaway: revision links, Find and Point at on a phone's page whose footer follows the words.
const TITLE = "Agree the harbour's winter rules";
const para = (n: number, more = "") =>
  `<h2>Part ${n}</h2><p>Rule ${n}. A boat over nine metres takes the outer wall from October to March, and its owner tells the harbour office the day before it leaves.${more}</p>`;
const body = (revised: boolean) =>
  Array.from({ length: 12 }, (_, i) => para(i + 1, revised && i === 6 ? " The office answers by noon." : "")).join("");

test("lab", async () => {
  test.setTimeout(300_000);
  const userDataDir = scratchDir("infinitary-lab-reading-");
  const db = openDatabase(userDataDir);
  const service = new CardService({
    now: () => Date.now(), tasks: new TaskService({ db, strict: true }), cardStore: new CardStore(db),
    syncCaptainGate: () => {}, closeAnsweredTask: () => false, settleFacts: () => undefined, followupNotice: () => undefined,
    broadcastCrewCounts: () => {}, broadcastEvent: () => {}, broadcastCards: () => {},
  });
  const first = {
    id: "rules", title: TITLE, body: body(false),
    actions: ["Agree every rule", "Ask the boat owners", "Leave them for spring"].map((label, i) => ({ id: `c${i}`, label, ...(i ? {} : { default: true as const }) })),
  };
  const id = service.addFirstmateCard(first as never);
  const asked = service.addMessage(id, "captain", "When does the office answer?");
  service.addFirstmateCard({ ...first, body: body(true), reply: "By noon.", answersMessage: asked.id } as never);
  service.closeOut({ kind: "firstmate" }, "turn-end");
  service.dispose();
  db.close();
  const launched = await launchApp({ userDataDir, withMockProvider: true, env: { INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()) } });
  const browser = await chromium.launch();
  const log: string[] = [];
  const say = (line: string) => { log.push(line); console.log(line); };
  const at = (name: string) => test.info().outputPath(name);
  try {
    const tab = await browser.newPage({ viewport: { width: 402, height: 620 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await pairTab(launched.app, launched.page, tab);
    await expect(shownCard(tab, TITLE)).toBeVisible();
    const entry = shownEntry(tab);
    const frame = cardBody(tab, TITLE);
    await expect(frame.getByText("Rule 12.")).toBeAttached();
    await expect(entry.locator("[data-card-foot-follows]")).toHaveCount(1);
    say("the footer follows the words");
    const scroller = entry.locator("[data-card-body]");
    const still = async () => { let last = -1; for (let i = 0; i < 40; i++) { const now = await scroller.evaluate((e) => e.scrollTop); if (now === last) return now; last = now; await tab.waitForTimeout(150); } return last; };
    const stands = async (name: string, part: import("@playwright/test").Locator) => {
      await still();
      const box = (await part.boundingBox())!;
      const head = (await entry.locator("[data-card-head]").boundingBox())!;
      const room = (await scroller.boundingBox())!;
      const [top, bottom] = [head.y + head.height, room.y + room.height];
      say(`${name}: ${Math.round(box.y)} to ${Math.round(box.y + box.height)}, between the top line's foot ${Math.round(top)} and the card's foot ${Math.round(bottom)}`);
      expect(box.y).toBeGreaterThanOrEqual(top - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(bottom + 1);
      await tab.screenshot({ path: at(`${name}.png`) });
    };
    await scroller.evaluate((e) => { e.scrollTop = 1e6; });
    const link = entry.locator("[data-revision-link]").first();
    await expect(link).toBeVisible();
    await tab.screenshot({ path: at("end.png") });
    await link.tap();
    await tab.waitForTimeout(1200);
    await stands("revised-part", frame.getByText("The office answers by noon."));

    await entry.getByRole("button", { name: m.cardShareMenu() }).tap();
    await tab.getByRole("menuitem", { name: new RegExp(`^${m.uiCardFind()}`) }).tap();
    const find = tab.getByRole("textbox", { name: m.uiCardFindField(), exact: true });
    await expect(find).toBeFocused();
    await find.fill("Rule 11");
    await tab.waitForTimeout(1200);
    await stands("found-words", frame.getByText("Rule 11."));
    await find.press("Escape");

    await scroller.evaluate((e) => { e.scrollTop = 500; });
    await still();
    const point = entry.getByRole("button", { name: new RegExp(`^${m.cardNotePointAt()}`) });
    await point.tap();
    await expect(point).toHaveAttribute("aria-pressed", "true");
    const mark = frame.getByText(/^Rule [45]\./).first();
    const box = (await mark.boundingBox())!;
    await tab.touchscreen.tap(box.x + 60, box.y + box.height / 2);
    await expect(tab.getByRole("dialog").first()).toBeVisible();
    await expect(point).toHaveAttribute("aria-pressed", "false");
    await tab.waitForTimeout(600);
    await tab.screenshot({ path: at("point-at.png") });
    say(`Point at picked: ${(await tab.getByRole("dialog").first().innerText()).replace(/\s+/g, " ").slice(0, 160)}`);
    await expect(shownCard(tab, TITLE)).toBeVisible();
    say("ALL PASSED");
  } catch (error) {
    say(`FAILED ${error}`);
    await browser.contexts()[0]?.pages()[0]?.screenshot({ path: at("failed.png") });
    throw error;
  } finally {
    writeFileSync(at("reading.txt"), log.join("\n"));
    await browser.close();
    await launched.close();
  }
  throw new Error("the proof's files are kept");
});

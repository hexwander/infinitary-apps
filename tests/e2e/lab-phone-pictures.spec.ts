import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import type { ChangePresentation } from "@shared/changePresentation";
import { RISK_DIMENSIONS } from "@shared/risk";
import { runbookManifestSchema } from "@shared/runbooks";
import { filledSections } from "../../src/core/orchestrator/storySections";
import { readCardSections } from "../../src/core/runbooks/cardSections";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { SettingsStore } from "../../src/core/storage/settingsStore";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { SETTLE_FACTS_OPEN } from "../../src/shared/cards";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { baseEnv } from "../helpers/standInGh";
import { seedDelivery } from "../helpers/taskDelivery";
import { launchApp } from "./launch";
import { pairTab } from "./pairedBrowser";
import { seedProject } from "./projectSeed";
import { promptInput } from "./prompt";

// Throwaway: takes pictures of a phone's page from made-up data.
let IO = "";
const HEAD = "3488".repeat(10);
const BASE = "a41c".repeat(10);
const BRANCH = "inf/fix-read-a-merge-direction-that-holds-two-risk-rules-4f81";
const words = (n: number) =>
  `<p>Paragraph ${n}. A merge direction can hold two risk rules joined by "or", so a change that meets either rule goes on without asking, and one that meets neither still asks. The reading keeps each rule whole and names the one it used.</p>`;
const body = `<h2>Why</h2>${words(1)}${words(2)}<h2>What changed</h2>${[3, 4, 5, 6, 7, 8].map(words).join("")}<p id="end">This is the last line of the card.</p>`;
const ROOT = join(process.cwd(), "resources/runbooks/formal-verification");
const SECTIONS = readCardSections(
  ROOT,
  runbookManifestSchema.parse(JSON.parse(readFileSync(join(ROOT, "runbook.json"), "utf8"))),
);
const rule = (text: string) => ({
  rule: text, method: "property", cases: 2000, seed: "20261201", eachCase: "A direction with one or two rules.",
  breaks: ["Dropping the second rule"], unknown: ["Directions in other languages"], test: "src/merge/direction.test.ts",
});

test("lab", async () => {
  test.setTimeout(600_000);
  IO = test.info().outputPath("lab");
  mkdirSync(IO, { recursive: true });
  const userDataDir = scratchDir("infinitary-lab-room-");
  const dir = join(userDataDir, "infinitary");
  const git = (...args: string[]) => execFileSync("git", args, { env: baseEnv(userDataDir), stdio: "pipe" });
  git("init", "--initial-branch=main", dir);
  git("-C", dir, "config", "user.name", "Test");
  git("-C", dir, "config", "user.email", "test@localhost");
  git("-C", dir, "commit", "--allow-empty", "-m", "chore: seed");
  const db = openDatabase(userDataDir);
  seedProject(db, {
    id: "repo-lab", path: dir, name: "infinitary", setupKind: "init", origin: null, runsOn: null,
    delivery: "local-only", autonomy: false, rigor: "quick", addedAt: 1,
  } as never);
  new SettingsStore(db).setRunbookStates({ "formal-verification": true });
  const tasks = new TaskService({ db, strict: true });
  const now = Date.now();
  const DAY = 86_400_000;
  seedTask(tasks, { id: "root", title: "Sweep", status: "cancelled", repoId: "repo-lab" });
  new TaskService({ db, strict: true, now: () => now - 3 * DAY }).capture.saveOrigin("root", {
    kind: "automation", ruleId: "r-size", name: "Split oversize files when the size warning fails",
  });
  seedTask(tasks, { id: "mid", title: "Middle", status: "cancelled", parentId: "root", repoId: "repo-lab" });
  seedTask(tasks, {
    id: "leaf", title: "Fix: read a merge direction that holds two risk rules", status: "idle",
    parentId: "mid", repoId: "repo-lab", outcome: "The change waits for its merge.",
  });
  tasks.placement.setGate("leaf", { kind: "captain" });
  const risk = { declared: Object.fromEntries(
    RISK_DIMENSIONS.map((k, i) => [k, { level: i === 0 || i === 6 ? "low" : "medium", why: "A plain reason." }]),
  ) };
  seedDelivery(tasks, "leaf", {
    mode: "queue-pr", headSha: HEAD, changeLabel: BRANCH,
    prUrl: "https://github.com/octo/meterlab/compare/main...x",
    ci: "green", ciAt: now - 23 * 3_600_000,
    changeLines: { base: BASE, head: HEAD, added: 2342, deleted: 739, generated: { added: 11, deleted: 11 }, at: now },
    risk: risk as never,
  });
  const lookup = (id: string) => {
    const found = SECTIONS.find((section) => section.declaration.id === id);
    return found ? { ...found, rank: 0 } : undefined;
  };
  tasks.delivery.updateChangePresentation("leaf", () => ({ receipts: [], revisions: [{
    version: 2, taskId: "leaf", revision: 1, title: "fix(merge): read risk limits and review conditions together",
    base: BASE, head: HEAD, destination: { kind: "branch", origin: "https://github.com/octo/meterlab" },
    why: ["A direction can hold two rules."], whatChanged: ["Both are read."], before: ["One was read."], after: ["Both are read."],
    views: [], noPicture: "Nothing on screen changed.", checked: [],
    cardSections: filledSections([{ id: "formal-verification", data: { rules: ["Either rule passes a change.", "Neither rule still asks.", "The rule used is named.", "Order does not matter."].map(rule) } }] as never, lookup as never),
    verification: [], risk: risk.declared, requiredActions: [], unfinished: [], projectText: "", pictures: [], assets: [],
  } as unknown as ChangePresentation] }) as never);
  const cards = new CardStore(db);
  cards.upsert({
    id: "gone-card", title: "Name and licence for the new panel", author: "firstmate", meta: "firstmate", priority: 90,
    body: "<p>Pick a name and a licence.</p>", status: "ready", createdAt: now,
    actions: [{ id: "use", label: "Use these choices", default: true }],
  } as never);
  cards.upsert({
    id: "merge-card", taskId: "leaf", title: "fix(merge): read risk limits and review conditions together",
    author: "crewmate", meta: "Fix: read a merge direction that holds two risk rules", model: "GPT-6.3 Astra", priority: 50,
    body: `${body}${SETTLE_FACTS_OPEN}</div>`, risk: risk as never, status: "ready", createdAt: now,
    changes: { at: now - 11 * 3_600_000, added: 0, removed: 0, rewritten: true, marks: [] },
    actions: [
      { id: "discard", label: "Discard", variant: "danger", danger: true, confirmDiscard: true, effect: { kind: "settle", mode: "discard" } },
      { id: "review-carefully", label: "Review carefully", variant: "secondary", care: "reviewed" },
      { id: "merge", label: "Merge in the next batch", variant: "primary", default: true, effect: { kind: "merge", after: "close" } },
    ],
  } as never);
  for (let i = 0; i < 13; i++)
    cards.upsert({
      id: `note-${i}`, title: i ? `A plain note, number ${i + 1}` : "A plain note, long enough to scroll", author: "firstmate", meta: "firstmate",
      priority: 40 - i, body, status: "ready", createdAt: now, actions: [{ id: "ok", label: "Take it", default: true }],
    } as never);
  cards.appendMessage({ cardId: "merge-card", who: "captain", text: "Does one rule still pass on its own?", at: now - 60_000 } as never);
  cards.appendMessage({ cardId: "merge-card", who: "crewmate", text: "Yes. Either rule passes the change by itself, and the card names the one it used.", at: now - 30_000 } as never);
  cards.upsert({
    id: "past-card", title: "Choose how the reading keeps both rules", author: "firstmate", meta: "firstmate", priority: 20, body,
    status: "ready", createdAt: now - 3_600_000, actions: [{ id: "both", label: "Keep both rules", default: true }, { id: "one", label: "Keep the first rule only" }],
  } as never);
  cards.resolve("past-card", "both");
  db.close();
  const launched = await launchApp({
    userDataDir, withMockProvider: true, env: { INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()) },
  });
  try {
    const { page } = launched;
    await expect(promptInput(page)).toBeEnabled({ timeout: 60_000 });
    await page.getByRole("button", { name: "Use these choices", exact: true }).click({ timeout: 30_000 }).catch((e) => writeFileSync(join(IO, "press-error.txt"), String(e)));
    await page.waitForTimeout(1500);
    {
      const browser = await chromium.launch();
      const settle = async (tab: import("@playwright/test").Page) => {
        await expect(tab.locator('[data-stage-entry="shown"] iframe[data-frame-drawn]').first()).toBeVisible({ timeout: 60_000 });
        await tab.waitForTimeout(2500);
      };
      const read = (tab: import("@playwright/test").Page) => tab.evaluate(() => {
        const e = document.querySelector('[data-stage-entry="shown"]')!;
        const r = (s: string) => { const x = e.querySelector(s); if (!x) return null; const b = x.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
        const b = e.querySelector("[data-card-body]")!;
        return { card: r("[data-response-card]"), head: r("[data-card-head]"), lead: r("[data-card-lead]"), frame: r("[data-card-body] iframe"), facts: r("[data-card-facts]"), reply: r("[data-card-comment-row]"), actions: r("[data-card-actions]"), foot: r("[data-card-foot]"), st: b.scrollTop, max: b.scrollHeight - b.clientHeight, ch: b.clientHeight };
      });
      const log: unknown[] = [];
      const tab = await browser.newPage({ viewport: { width: 402, height: 690 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      await pairTab(launched.app, page, tab);
      const at = (p: string) => tab.evaluate((p) => { const b = document.querySelector('[data-stage-entry="shown"] [data-card-body]')!; b.scrollTop = p === "open" ? 0 : p === "end" ? 1e6 : 420; }, p);
      const take = async (name: string) => { await tab.waitForTimeout(500); await tab.screenshot({ path: join(IO, `${name}.png`) }); log.push({ name, ...(await read(tab)) }); };
      for (const [w, h] of [[402, 690], [402, 620], [375, 553], [690, 402]] as const) {
        await tab.setViewportSize({ width: w, height: h });
        await settle(tab);
        for (const place of ["open", "reading", "end"]) { await at(place); await take(`${w}x${h}-${place}`); }
      }
      await tab.setViewportSize({ width: 402, height: 690 });
      await settle(tab);
      await tab.getByRole("button", { name: "Next card" }).first().tap();
      await settle(tab);
      await at("reading"); await take("402x690-note");
      await tab.getByRole("button", { name: "Previous card" }).first().tap();
      await settle(tab);
      await tab.setViewportSize({ width: 1280, height: 800 });
      await expect(tab.locator("[data-phone-tab]")).toHaveCount(0);
      await settle(tab);
      await tab.mouse.move(5, 790);
      for (const place of ["open", "reading", "end"]) {
        await at(place); await take(`desktop-${place}`);
        writeFileSync(join(IO, `desktop-${place}.html`), await tab.evaluate(() => document.querySelector('[data-stage-entry="shown"] [data-response-card]')!.outerHTML.replace(/></g, ">\n<")));
      }
      await tab.setViewportSize({ width: 402, height: 690 });
      await settle(tab);
      await tab.evaluate(() => window.infinitary.cards.showPast("past-card"));
      await expect(tab.locator('[data-past-card="past-card"]')).toBeVisible();
      await settle(tab);
      for (const place of ["open", "reading", "end"]) { await at(place); await take(`402x690-past-${place}`); }
      writeFileSync(join(IO, "pictures.json"), log.map((x) => JSON.stringify(x)).join("\n"));
      await browser.close();
      throw new Error("lab pictures kept");
    }
  } finally {
    await launched.close();
  }
});

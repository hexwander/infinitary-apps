import { expect, type Page, test } from "@playwright/test";
import { joinHome } from "../../src/core/helper/join";
import { openDatabase } from "../../src/core/storage/db";
import * as m from "../../src/shared/i18n/messages.generated";
import { signInPlace } from "../../src/shared/signIns";
import type { TaskView } from "../../src/shared/tasks";
import { scratchDir } from "../helpers/scratchDirs";
import { seedRepo } from "./githubStub";
import { GROK, HEAVY, HEAVY_NAME, placeModels, MINI as SPENT, xaiWorld } from "./grokWorld";
import { FIRST_CONTACT_TIMEOUT_MS } from "./helperContact";
import { type HelperRun, startHelper } from "./helperRun";
import { joinAsView } from "./joinView";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot } from "./pictures";
import { seedProject } from "./projectSeed";
import { promptInput } from "./prompt";
import { openRecord, recordAttention } from "./rails";
import { buildMenu } from "./scenarios/buildMenu";
import {
  PLAN_CRITIQUE_APPROVE,
  PLAN_CRITIQUE_CARD_TITLE,
  PLAN_CRITIQUE_MARKER,
  PLAN_CRITIQUE_PARTS,
  planCritique,
} from "./scenarios/planCritique";
import { putAwayAndRestore, showCard, shownCard } from "./stack";
import { pressKey, pressWindowKey, untilWindowCommands } from "./windowKeys";

/**
 * The settings menu on a ready plan's approval (INF-21588's plan, part
 * build-menu; docs/task-graph.md, "Settings picked at approval"). The
 * captain's words: "i would consider a dropdown menu on the approve and
 * build button, like how we did on critique", for "other things a user may
 * want to override", and "don't bloat the UI". A pick starts nothing, stands
 * above the buttons in every window and stays while the card is put aside;
 * the press files every build with the picks on it; and with nothing picked
 * an approval files builds as it always has.
 *
 * Real: the app, the card footer, the menu, the keys, the press, start_plan,
 * the task records, routing, a second app joined over 127.0.0.1 and a
 * computer that runs work, joined the same way. Stand-ins: the models (the
 * mock provider, serving a stand-in xAI catalog of three models).
 *
 * Pictures land in SHOT_DIR when it is set.
 */

const SHOTS = process.env.SHOT_DIR;
const HERO = process.env.HERO_DIR;
const HEAVY_KEY = `xai/${HEAVY}`;
const BUILDER = { name: "builder", uid: (process.getuid?.() ?? 501) + 1000 };
const { label: COMPUTER, who: BUILDER_SAID } = signInPlace({
  name: "Mac mini",
  user: BUILDER.name,
  onThisMac: true,
});
const [FIRST, PAGE] = PLAN_CRITIQUE_PARTS.map((part) => part.title) as [string, string];

const apps: LaunchedApp[] = [];
const runs: HelperRun[] = [];
test.afterEach(async () => {
  await Promise.all(runs.splice(0).map((run) => run.stop()));
  for (const app of apps.splice(0).reverse()) await app.close();
});

const menus = (page: Page) => page.getByRole("menu");
/** A row with the value it stands at beside its name. */
const rowNow = (name: string, value: string) => new RegExp(`^${name}.*${value}`);
const item = (page: Page, id: string) => page.locator(`[data-menu-item="${id}"]`);
const plan = (page: Page) => shownCard(page, PLAN_CRITIQUE_CARD_TITLE);
const chevron = (page: Page) => plan(page).locator("[data-build-menu]");
const picks = (page: Page) => plan(page).locator("[data-build-picks] > span");
const detail = (page: Page, id: string) =>
  page.evaluate((taskId) => window.infinitary.tasks.detail(taskId), id);

async function pick(page: Page, row: string, choice: string): Promise<void> {
  await chevron(page).click();
  await item(page, row).hover();
  await item(page, choice).click();
  await expect(menus(page)).toHaveCount(0);
}

/** The home with one plan card up, its three stand-in models placed once the planner runs. */
async function planUp(): Promise<LaunchedApp> {
  const userDataDir = scratchDir("infinitary-build-menu-");
  const repo = seedRepo(userDataDir);
  const db = openDatabase(userDataDir);
  seedProject(db, {
    id: "repo-meterlab",
    path: repo.repoDir,
    name: "meterlab",
    setupKind: "clone",
    origin: null,
    runsOn: null,
    delivery: "local-only",
    rigor: "standard",
  });
  db.close();
  const world = xaiWorld(userDataDir);
  const app = await launchApp({
    withMockProvider: true,
    scenarios: [planCritique, buildMenu],
    userDataDir,
    modelsJson: world.modelsJson,
    env: { INFINITARY_QUOTA_FIXTURE_DIR: world.quotaDir, INFINITARY_DEVICE_NAME: "MacBook Pro" },
  });
  apps.push(app);
  const { page } = app;
  await resizeWindow(app.app, page, { width: 1200, height: 900 });
  const input = promptInput(page);
  await input.click();
  await input.fill(`${PLAN_CRITIQUE_MARKER} meterlab first paint`);
  await input.press("Enter");
  await expect(plan(page)).toBeVisible({ timeout: 60_000 });
  await placeModels(page);
  return app;
}

/** A computer that runs work, as the helper composes it in this process, joined to the home and in reach. */
async function joinComputer(page: Page): Promise<string> {
  const invite = await page.evaluate(() => window.infinitary.devices.invite({ kind: "work" }));
  const dataDir = scratchDir("infinitary-build-menu-computer-");
  const joined = await joinHome({
    text: invite.link,
    dataDir,
    io: { say: () => {}, ask: async () => "yes" },
    device: { name: "Mac mini", user: BUILDER },
    timeoutMs: 5_000,
  });
  if (!joined.ok) throw new Error(joined.reason);
  const started = startHelper({ dataDir, say: () => {}, retryMs: [50], log: () => {} });
  if (!started.ok) throw new Error(started.reason);
  runs.push(started.run);
  await expect
    .poll(() => started.run.state().contact, { timeout: FIRST_CONTACT_TIMEOUT_MS })
    .toBe("in-reach");
  return joined.grant.deviceId;
}

/** Both builds the approval filed, once they are on the board. */
async function builds(page: Page): Promise<{ first: TaskView; docs: TaskView }> {
  const find = async (title: string) =>
    (await page.evaluate(() => window.infinitary.tasks.board())).tasks.find(
      (task) => task.title === title,
    );
  await expect.poll(async () => Boolean(await find(PAGE)), { timeout: 60_000 }).toBe(true);
  return { first: (await find(FIRST)) as TaskView, docs: (await find(PAGE)) as TaskView };
}

/** How many of the approval's builds the home has filed. */
const filed = async (page: Page) =>
  (await page.evaluate(() => window.infinitary.tasks.board())).tasks.filter((task) =>
    [FIRST, PAGE].includes(task.title),
  ).length;

test("pictures", async () => {
  test.setTimeout(240_000);
  const { app, page } = await planUp();
  const mini = await joinComputer(page);
  const dir = test.info().outputPath("shots");
  const both = async (name: string) => {
    await heroShot(app, page, {
      region: plan(page),
      anchors: (await menus(page).all()) as never,
      name,
      dir,
    });
  };
  const open = async () => {
    await chevron(page).click();
    await expect(menus(page).first()).toBeVisible();
    await item(page, "computer").hover();
    await expect(menus(page)).toHaveCount(2);
    await page.waitForTimeout(1_500);
  };
  await open();
  await both("after-unpicked");
  await item(page, `computer:${mini}`).click();
  await expect(menus(page)).toHaveCount(0);
  await both("after-picked");
  await open();
  await both("after-open");
  throw new Error("Pictures taken; failing keeps them as the run's evidence.");
});

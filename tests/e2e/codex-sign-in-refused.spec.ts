import { expect, type Page, test } from "@playwright/test";
import { crewSignInCardId } from "../../src/core/orchestrator/crewServing";
import { firstmatePauseTitle, PROVIDER_SIGN_IN_TITLE } from "../../src/core/orchestrator/hostCards";
import { FIRSTMATE_PERSONA } from "../../src/core/pi/piResources";
import { launchClaudeSeat, otherSeatRequests, say } from "./claudeSeat";
import type { LaunchedApp } from "./launch";
import {
  type MockProviderServer,
  type Scenario,
  SPAWN_PROMPT_MARKER,
  startMockProvider,
} from "./mockProvider";
import { windowShot } from "./pictures";
import { failureLines } from "./rails";
import {
  CREW_TITLE,
  FIRST_MATE_WORDS,
  refuseCrewSignIn,
  refuseFirstMateSignIn,
} from "./scenarios/codexSignInRefused";
import { shownCard, shownCardFrame } from "./stack";
import { starterFor } from "./starters";

/**
 * ChatGPT refuses a Codex sign-in with a 401 whose words name no status. The
 * real client keeps the status, so the first mate and a crewmate stop on a
 * card that asks for the sign-in or a move to another subscription, instead
 * of trying the refused sign-in again (docs/quota.md, "Typed cut-offs").
 */

let mock: MockProviderServer;
let launched: LaunchedApp | undefined;

test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
  await mock.close();
});

/** The app with the first mate on Codex and a Claude subscription connected beside it. */
async function launchOnCodex(scenario: Scenario): Promise<Page> {
  mock = await startMockProvider({ scenarios: [scenario] });
  launched = await launchClaudeSeat({ mockProvider: mock, withCodex: true });
  const { page } = launched;
  await page.evaluate(
    (id) => window.infinitary.settings.setFirstmateModel({ provider: "openai-codex", id }),
    starterFor("openai-codex", "high"),
  );
  return page;
}

/** Three allowance readings: the moments a lane that still tries would try again. */
async function timePasses(page: Page): Promise<void> {
  for (let index = 0; index < 3; index += 1)
    await page.evaluate(() => window.infinitary.quota.refresh());
}

test("a first mate whose Codex sign-in is refused asks to sign in again or move", async () => {
  const page = await launchOnCodex(refuseFirstMateSignIn);
  await say(page, FIRST_MATE_WORDS);
  const title = firstmatePauseTitle("signed_out", "Codex");
  await expect(shownCard(page, title)).toBeVisible({ timeout: 45_000 });
  await expect(page.getByRole("button", { name: "Move to Claude" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sign in/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect(failureLines(page)).toHaveCount(0);
  await windowShot(page, test.info().outputPath("first-mate-signed-out.png"));
  const asked = () =>
    otherSeatRequests(mock).filter((body) => body.includes(FIRST_MATE_WORDS)).length;
  const before = asked();
  await timePasses(page);
  expect(asked()).toBe(before);
});

test("a crewmate whose Codex sign-in is refused stops on the sign-in card", async () => {
  const page = await launchOnCodex(refuseCrewSignIn);
  await say(page, `${SPAWN_PROMPT_MARKER} ${CREW_TITLE}`);
  const crew = () =>
    mock
      .requestBodies()
      .filter((body) => !body.includes(FIRSTMATE_PERSONA) && body.includes(CREW_TITLE)).length;
  const signIn = () =>
    page.evaluate(
      async (title) =>
        (await window.infinitary.cards.list()).filter((card) => card.title === title),
      PROVIDER_SIGN_IN_TITLE,
    );
  await expect.poll(async () => (await signIn()).length, { timeout: 60_000 }).toBe(1);
  const [card] = await signIn();
  expect(card?.id).toBe(crewSignInCardId(card?.taskId ?? ""));
  await expect(shownCard(page, PROVIDER_SIGN_IN_TITLE)).toBeVisible({ timeout: 30_000 });
  await expect(shownCardFrame(page).getByText(/Codex, which needs you to sign in/)).toBeVisible();
  await windowShot(page, test.info().outputPath("crewmate-signed-out.png"));
  const before = crew();
  await timePasses(page);
  expect(crew()).toBe(before);
});

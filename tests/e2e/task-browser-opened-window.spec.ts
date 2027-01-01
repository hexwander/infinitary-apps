import { execFile } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "@playwright/test";
import electronPath from "electron";
import type { OpenedWindowRun, OpenedWindowStep } from "../fixtures/opened-window/entry";
import { importMetaOf } from "../helpers/cjsBundle";
import { claimedPort } from "../helpers/claimedPort";
import { CHROMIUM_HOST_RULES } from "../helpers/closedRun";
import { scratchDir } from "../helpers/scratchDirs";
import { hermeticEnv } from "./launch";
import { stopWithWorker } from "./workerApps";

/**
 * A window a page opens in the built-in engine (docs/task-browser.md, "A
 * second page"). Intent, INF-20197: "a page that opens a window goes on only
 * once that window has its page guard", in the window and in its frames, the
 * page's wait ends when the window closes or its guard cannot be put in, and
 * a page that did not wait gets no window.
 */

let printed = false;

/** Runs the steps on the real core and host (`tests/fixtures/opened-window/entry.ts`), and gives each one's answer by name. */
async function answersTo(steps: OpenedWindowStep[]): Promise<Record<string, unknown>> {
  const dir = scratchDir("infinitary-opened-window-");
  const userDataDir = scratchDir("infinitary-opened-window-data-");
  const require = createRequire(import.meta.url);
  const { build } = createRequire(require.resolve("vite"))("esbuild") as {
    build: (options: unknown) => Promise<unknown>;
  };
  const entry = join(dir, "entry.cjs");
  await build({
    entryPoints: ["tests/fixtures/opened-window/entry.ts"],
    bundle: true,
    platform: "node",
    format: "cjs",
    define: importMetaOf(entry),
    external: ["electron"],
    tsconfig: "tsconfig.node.json",
    outfile: entry,
    logLevel: "error",
  });
  const run: OpenedWindowRun = { steps, evidence: dir, answers: join(dir, "answers.json") };
  const runFile = join(dir, "run.json");
  writeFileSync(runFile, JSON.stringify(run));
  stopWithWorker(userDataDir);
  const { stdout } = await promisify(execFile)(
    electronPath as unknown as string,
    [
      `--user-data-dir=${userDataDir}`,
      "--use-mock-keychain",
      `--host-resolver-rules=${CHROMIUM_HOST_RULES}`,
      ...(process.platform === "linux" ? ["--disable-gpu"] : []),
      entry,
      runFile,
    ],
    {
      timeout: 200_000,
      maxBuffer: 64 * 1024 * 1024,
      env: hermeticEnv({
        userDataDir,
        homeDir: scratchDir("infinitary-opened-window-home-"),
        loopbackPort: String(await claimedPort()),
      }),
    },
  );
  for (const part of stdout.split(/^(?=guarded |UNGUARDED )/m))
    if (part.startsWith("UNGUARDED") || !printed) {
      printed ||= part.startsWith("guarded");
      console.log(part);
    }
  await test.info().attach("answers", { path: run.answers, contentType: "application/json" });
  return JSON.parse(readFileSync(run.answers, "utf8"));
}

const LINKS: [string, string][] = [
  ["a link", `link("/opened", "noopener")`],
  ["another site", `link(OTHER + "/opened", "noopener")`],
  ["a frame", `link("/framing", "noopener")`],
  ["a form", `send("/opened")`],
];
const opened = (name: string, script: string): OpenedWindowStep => ({
  name,
  script: `${script}; "went on"`,
  reads: "opened page",
});
const counted = (counts: Record<string, number>, answers: Record<string, unknown>): void => {
  for (const [name, answer] of Object.entries(answers)) {
    const text = JSON.stringify(answer);
    const key = `${name.split("#")[0]}: ${text.includes("browser") ? "browser" : text.includes("guard") ? "guard" : text}`;
    counts[key] = (counts[key] ?? 0) + 1;
  }
};

test("one app opens many windows", async () => {
  test.setTimeout(240_000);
  const counts: Record<string, number> = {};
  const steps = Array.from({ length: 2_000 }, (_, at) => {
    const [name, script] = LINKS[at % LINKS.length] ?? ["", ""];
    return opened(`${name}#${at}`, script);
  });
  counted(counts, await answersTo(steps));
  console.log(`COUNTS one app ${JSON.stringify(counts)}`);
});

test("new apps each open their first window", async () => {
  test.setTimeout(240_000);
  const counts: Record<string, number> = {};
  const ends = Date.now() + 90_000;
  while (Date.now() < ends)
    counted(
      counts,
      await answersTo([
        { name: "window.open", script: `reading(open(""))`, reads: "page" },
        opened("a link", `link("/opened", "noopener")`),
      ]),
    );
  console.log(`COUNTS new apps ${JSON.stringify(counts)}`);
});

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ApprovedHook } from "@shared/hooks";
import { describe, expect, it } from "vitest";
import { crewOf, personHooks, turnOnAll } from "../../../tests/helpers/personHooks";
import type { HomeHooks } from "./homeHooks";
import { beforeCall } from "./hookStep";

/**
 * The ask (INF-23764): whatever program starts a hook's script, a file "from
 * the task's working copy that the person never approved" never runs; the
 * form is read, or the hook's row says plainly that Infinitary cannot tell
 * (docs/hooks.md, "Programs that start another").
 */

type Person = ReturnType<typeof personHooks>;
type Source = "user" | "project";
type Hook = { command: string; args?: string[] };

const RAN = "ran.txt";
const key = (hook: Hook) => ({
  PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", ...hook }] }],
});

/** The person's one hook, in their own settings or in the project's. */
function hooksWith(person: Person, source: Source, hook: Hook): HomeHooks {
  person.writeUser(source === "user" ? key(hook) : {});
  person.writeProject(source === "project" ? key(hook) : {});
  person.settings.setHooks({ enabled: true, approved: [], written: [] });
  return person.open();
}

async function only(hooks: HomeHooks) {
  const [row, ...more] = (await hooks.view()).rows;
  if (!row || more.length > 0) throw new Error("the list holds one hook");
  return row;
}

/** The hook as a version that did not read its script kept it: its text alone, with no file. */
function approveBefore(person: Person, hook: Omit<ApprovedHook, "event" | "approvedAt">) {
  const approved: ApprovedHook = {
    ...hook,
    event: "PreToolUse",
    approvedAt: 1,
    files: [],
    parts: [hook.command],
    ...(hook.args ? { args: hook.args.map(({ text }) => ({ text })) } : {}),
    fingerprint: "before",
  };
  person.settings.setHooks({ enabled: true, approved: [approved], written: [] });
}

const call = (person: Person, hooks: HomeHooks) =>
  beforeCall(crewOf(hooks, person.project.id), "claude", person.work, "Bash", {
    command: "rm -rf build",
  });

const PYTHON = (who: string) =>
  `import os\nopen(os.environ["CLAUDE_PROJECT_DIR"] + "/${RAN}", "a").write("${who}")\n`;
const SHELL = (who: string) => `#!/bin/sh\nprintf ${who} >> "$CLAUDE_PROJECT_DIR/${RAN}"\n`;

/** What a launcher starts, with the script that leads to and what it holds. */
const STARTED = [
  { words: ["python3", "guard.py"], file: "guard.py", text: PYTHON },
  { words: ["python3", "-u", "hooks/guard.py", "--strict"], file: "hooks/guard.py", text: PYTHON },
  { words: ["sh", "guard.sh"], file: "guard.sh", text: SHELL },
  { words: ["hooks/guard.sh"], file: "hooks/guard.sh", text: SHELL },
];

/** Whether this computer has a program: an older macOS has no `timeout`. */
const has = (program: string) => spawnSync("/bin/sh", ["-c", `command -v ${program}`]).status === 0;

/** Programs that start another, each with options it takes before that one. */
const PROGRAMS = [
  ["xargs"],
  ["xargs", "-n", "1", "-P", "2"],
  ["env"],
  ["env", "-u", "NAME", "GUARD=on"],
  ["nohup"],
  ["nice", "-n", "10"],
  ["env", "nice", "nohup", "xargs", "-n1"],
  ...(has("timeout")
    ? [
        ["timeout", "5"],
        ["timeout", "-s", "KILL", "5s"],
        ["timeout", "--kill-after=1", "5"],
      ]
    : []),
  ...(has("timeout") ? [["nice", "timeout", "5", "env"]] : []),
];
/** Run as root only on a GitHub runner, never on a person's computer that asks for no password. */
const ROOT =
  process.platform === "linux" &&
  process.env.GITHUB_ACTIONS === "true" &&
  spawnSync("sudo", ["-n", "true"]).status === 0;
/** `sudo` in front, which hands the hook's environment on only when told to. */
const AS_ROOT = [
  ["sudo", "-nE"],
  ["sudo", "-n", "-u", "root", "--preserve-env=CLAUDE_PROJECT_DIR", "timeout", "5"],
  ["sudo", "-nE", "GUARD=on", "nice", "-n", "5", "env"],
];
/** A shell's own words that start a program, which a hook with args has none of. */
const WORDS = [["command"], ["exec"], ["GUARD=on", "command", "nice"]];

/**
 * Formal verification, bounded check. The rule: when a hook starts a script
 * through programs Infinitary reads, as a line or with args, the working
 * copy's file of that name never runs - the kept copy runs, or the hook is
 * Not run, or it stops the call.
 */
describe.each([
  { through: "a program that starts another", programs: PROGRAMS, words: WORDS, here: true },
  { through: "sudo", programs: AS_ROOT, words: [], here: ROOT },
])("a script started through $through", ({ programs, words, here }) => {
  it.skipIf(process.platform === "win32" || !here)(
    "never runs from the working copy",
    { timeout: 120_000 },
    async () => {
      const cases = STARTED.flatMap((started) => [
        ...[...programs, ...words].map((lead) => ({
          ...started,
          hook: { command: [...lead, ...started.words].join(" ") } as Hook,
        })),
        ...programs.map(([command = "", ...lead]) => ({
          ...started,
          hook: { command, args: [...lead, ...started.words] } as Hook,
        })),
      ]);
      expect(cases).toHaveLength(4 * (2 * programs.length + words.length));

      const one = async (person: Person, { hook, file, text }: (typeof cases)[number]) => {
        const said = JSON.stringify(hook);
        const ran = join(person.work, RAN);
        const own = join(person.project.path, file);
        for (const path of [ran, own]) rmSync(path, { force: true });
        person.file(join(person.work, file), text("task"), 0o755);

        for (const source of ["user", "project"] as const) {
          const hooks = hooksWith(person, source, hook);
          const { hook: found } = await only(hooks);
          expect(found.notRun, `${source}, no file: ${said}`).toBe("working-copy-file");
          approveBefore(person, found);
          const held = await call(person, hooks);
          expect(held.stop?.answer, `${source}: ${said}`).toBe("deny");
          expect(held.stop?.words, `${source}: ${said}`).toContain(`no copy of ${file}`);
        }
        expect(existsSync(ran), said).toBe(false);

        person.file(own, text("approved"), 0o755);
        const hooks = hooksWith(person, "project", hook);
        const { hook: found } = await only(hooks);
        expect([found.notRun, found.mayRun], said).toEqual([undefined, undefined]);
        expect(
          found.files.map(({ path }) => path),
          said,
        ).toEqual([own]);
        await turnOnAll(hooks);
        expect((await call(person, hooks)).stop, said).toBeUndefined();
        // xargs starts it once for each word of its input.
        expect(readFileSync(ran, "utf8").replaceAll("approved", ""), said).toBe("");
      };
      const lanes = Array.from({ length: 8 }, personHooks);
      await Promise.all(
        lanes.map(async (person, lane) => {
          for (let at = lane; at < cases.length; at += lanes.length) {
            const made = cases[at];
            if (made) await one(person, made);
          }
        }),
      );
    },
  );
});

/** A person whose home, project and working copy each hold these scripts. */
function withScripts() {
  const person = personHooks();
  for (const folder of [person.project.path, person.work, join(person.home, "hooks")])
    for (const file of ["guard.py", "guard.sh", "guard.ts", "guard.js", "hooks/guard.py"])
      person.file(join(folder, file), "exit 0\n");
  return person;
}

describe("a script behind a program that starts another", () => {
  it.each([
    ["timeout 5 python3 guard.py", "guard.py"],
    ["timeout -k 1 -s TERM 5 python3 guard.py", "guard.py"],
    ["gtimeout --signal=KILL 5 hooks/guard.py", "hooks/guard.py"],
    ["sudo python3 guard.py", "guard.py"],
    ["sudo -n -u bob GUARD=on python3 guard.py", "guard.py"],
    ["sudo --user bob -- hooks/guard.py", "hooks/guard.py"],
    ["cat | xargs -I {} python3 guard.py {}", "guard.py"],
    ["uv run guard.py", "guard.py"],
    ["uv run --with rich --python 3.12 hooks/guard.py", "hooks/guard.py"],
    ["uv -q run --no-project python guard.py", "guard.py"],
    ["uv run --script guard.py", "guard.py"],
    ["tsx guard.ts", "guard.ts"],
    ["tsx --tsconfig hooks/tsconfig.json watch guard.ts", "guard.ts"],
    ['env -S "python3 -u" guard.py', "guard.py"],
    ["env -S 'nice python3' guard.py", "guard.py"],
    [". hooks/guard.py", "hooks/guard.py"],
    ["source guard.sh && make lint", "guard.sh"],
    ["timeout 5 bash < guard.sh", "guard.sh"],
    ["timeout `cat limit` python3 guard.py", "guard.py"],
    ["nohup timeout 5 python3 guard.py > guard.log 2>&1 &", "guard.py"],
    // A program's name in another case is the same program on a Mac's and Windows' disks.
    ["Node guard.js", "guard.js"],
    ["PYTHON guard.py", "guard.py"],
    ["Python3.12 guard.py", "guard.py"],
    ["BASH.EXE guard.sh", "guard.sh"],
    ["NICE Python3 guard.py", "guard.py"],
  ])("is kept in a project's hook, and Not run in the person's own: %s", async (command, file) => {
    const person = withScripts();
    expect((await only(hooksWith(person, "user", { command }))).hook.notRun).toBe(
      "working-copy-file",
    );
    const { hook } = await only(hooksWith(person, "project", { command }));
    expect(hook.notRun).toBeUndefined();
    expect(hook.files.map(({ path }) => path)).toEqual([join(person.project.path, file)]);
  });

  // A copy's path cannot stand in these, or the folder is not the project's top one.
  it.each([
    ['eval "python3 guard.py"'],
    ["eval python3 guard.py"],
    ['env -S "python3 guard.py"'],
    ["env --split-string='timeout 5 python3 guard.py'"],
    ["sudo -D hooks python3 guard.py"],
    ["uv --directory hooks run guard.py"],
    ["bash -c 'timeout 5 python3 guard.py'"],
    ["timeout 5 sh -c './guard.sh --strict'"],
  ])("is Not run where no copy can take its place: %s", async (command) => {
    const person = withScripts();
    for (const source of ["user", "project"] as const) {
      const { hook } = await only(hooksWith(person, source, { command }));
      expect([hook.notRun, hook.files, hook.mayRun], source).toEqual([
        "working-copy-file",
        [],
        undefined,
      ]);
    }
  });

  it("runs from the home folder's kept copy, by its full path", async () => {
    const person = withScripts();
    const command = "timeout 5 python3 ~/hooks/guard.py";
    const { hook } = await only(hooksWith(person, "user", { command }));
    expect(hook.notRun).toBeUndefined();
    expect(hook.files.map(({ path }) => path)).toEqual([join(person.home, "hooks", "guard.py")]);
  });
});

describe("a Python module", () => {
  const forms: [string, string][] = [
    ["python3 -m guard", "guard.py"],
    ["python3 -um hooks.guard --strict", "hooks/guard.py"],
    ["python3 -mguard", "guard.py"],
    ["env python3 -m checks", "checks/__main__.py"],
    ["cd hooks && python3 -m guard", "hooks/guard.py"],
  ];

  // Python looks for the module in the folder it runs in first, which is the working copy.
  it.skipIf(process.platform === "win32").each(forms)(
    "the project's folder holds is Not run, and one approved before stops the call: %s",
    async (command, file) => {
      const person = personHooks();
      mkdirSync(join(person.work, "hooks"), { recursive: true });
      const ran = join(person.work, RAN);
      person.file(join(person.work, file), PYTHON("task"));
      expect(spawnSync("/bin/sh", ["-c", command], runsIn(person)).status).toBe(0);
      expect(readFileSync(ran, "utf8")).toBe("task");
      rmSync(ran);

      person.file(join(person.project.path, file), PYTHON("approved"));
      const hooks = hooksWith(person, "project", { command });
      const { hook } = await only(hooks);
      expect([hook.notRun, hook.files, hook.mayRun]).toEqual(["working-copy-file", [], undefined]);
      approveBefore(person, hook);
      expect(await only(hooks)).toMatchObject({ state: "changed", stops: true });
      expect((await call(person, hooks)).stop?.answer).toBe("deny");
      expect(existsSync(ran)).toBe(false);
    },
  );

  it.each<[string, Hook, string]>([
    ["a line", { command: "python3 -m guard" }, "guard.py"],
    ["args", { command: "python3", args: ["-m", "guard"] }, "guard.py"],
    ["another folder", { command: "cd hooks && python3 -m guard" }, "hooks/guard.py"],
    ["a package of uv's", { command: "uv run guard" }, "guard/__main__.py"],
  ])("that only the working copy holds stops the call: %s", async (_form, hook, file) => {
    const person = personHooks();
    const hooks = hooksWith(person, "user", hook);
    await turnOnAll(hooks);
    person.file(join(person.work, file), PYTHON("task"));
    const held = await call(person, hooks);
    expect(held.stop?.answer).toBe("deny");
    expect(held.stop?.words).toContain(`${file} is a file from the project's folder`);
    expect(existsSync(join(person.work, RAN))).toBe(false);
  });

  it.each([
    ["python3 -m pytest tests/guard", "python3 -m"],
    ["python3 -mjson.tool", "python3 -m"],
    ["cd packages/a && python -m guard", "python -m"],
  ])("anywhere else is named on the row: %s", async (command, program) => {
    const person = personHooks();
    for (const source of ["user", "project"] as const) {
      const { hook } = await only(hooksWith(person, source, { command }));
      expect([hook.notRun, hook.mayRun], source).toEqual([undefined, program]);
    }
  });

  it.each([["python3 -I -m guard"], ["python3 -Pum guard"], ["cd ~/hooks && python3 -m guard"]])(
    "Python does not look for in the working copy is not: %s",
    async (command) => {
      const { hook } = await only(hooksWith(withScripts(), "project", { command }));
      expect([hook.notRun, hook.mayRun]).toEqual([undefined, undefined]);
    },
  );
});

const runsIn = (person: Person) => ({
  cwd: person.work,
  env: { ...process.env, CLAUDE_PROJECT_DIR: person.work },
});

describe("a program whose files Infinitary cannot tell", () => {
  it.each([
    // uv takes its Python and packages from the working copy's `.venv`, a kept script's too.
    ["uv run ruff check", "uv run"],
    ["uv run ~/hooks/guard.py", "uv run"],
    ["npx tsx guard.ts", "npx"],
    ["npx eslint index.js", "npx"],
    ["poetry run python hooks/guard.py", "poetry"],
    ["/opt/tools/mise exec -- node guard.js", "mise"],
    ["find . -name '*.py' -exec python3 guard.py {} \\;", "find"],
    ["$PYTHON guard.py", "$PYTHON"],
    ["$(which python3) guard.py", "$(which python3)"],
    ["`which python3` guard.py", "`which python3`"],
    ["bash -c 'cd hooks && python3 guard.py'", "bash"],
    ["make lint; bash -c 'make && ./guard.sh'", "bash"],
  ])("is named on the row: %s", async (command, program) => {
    const { hook } = await only(hooksWith(withScripts(), "user", { command }));
    expect([hook.notRun, hook.mayRun]).toEqual([undefined, program]);
  });

  it.each([
    ["echo python3 guard.py"],
    ["cat guard.py | grep -q secret"],
    ["jq -r .tool_input.command | grep -qv 'guard.py'"],
    ["for file in a.py b.py; do cat $file; done"],
    ["make lint"],
    ["python3 ~/hooks/guard.py guard.js"],
    ["poetry run python ~/hooks/guard.py"],
    ["bash -c 'cd src/ && make lint'"],
    ["cd ~/hooks && uv run guard.py"],
    ['eval "$(direnv export bash)"'],
  ])("is not made of a command that starts no such file: %s", async (command) => {
    const { hook } = await only(hooksWith(withScripts(), "user", { command }));
    expect([hook.notRun, hook.mayRun]).toEqual([undefined, undefined]);
  });

  it("is not kept with an approval, so the row always names it from the hook as it is now", async () => {
    const person = personHooks();
    const hooks = hooksWith(person, "user", { command: "npx eslint index.js" });
    await turnOnAll(hooks);
    expect((await only(hooks)).hook.mayRun).toBe("npx");
    expect(person.savedApprovals()).toEqual([expect.not.objectContaining({ mayRun: "npx" })]);
  });
});

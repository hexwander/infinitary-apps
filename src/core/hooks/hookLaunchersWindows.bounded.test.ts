import { exec } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ApprovedHook } from "@shared/hooks";
import { afterEach, describe, expect, it, vi } from "vitest";
import { crewOf, personHooks, turnOnAll } from "../../../tests/helpers/personHooks";
import type { HomeHooks } from "./homeHooks";
import { beforeCall } from "./hookStep";
import { searchPathOnly } from "./windowsProgram";

/**
 * The ask (INF-23764): whatever program starts a hook's script, a file "from
 * the task's working copy that the person never approved" never runs. Here
 * Windows' own `call`, `cmd /c`, `start` and PowerShell start it, and an
 * interpreter named in any case (docs/hooks.md, "Paths on Windows").
 */

type Person = ReturnType<typeof personHooks>;
type Source = "user" | "project";

const RAN = "ran.txt";

/** A script of each kind that writes down whose it is and refuses the call. */
const TEXTS = {
  "guard.cmd": (who: string) =>
    `@echo off\r\necho ${who}>>"%CLAUDE_PROJECT_DIR%\\${RAN}"\r\nexit 2\r\n`,
  "guard.ps1": (who: string) =>
    `Add-Content -Path "$env:CLAUDE_PROJECT_DIR\\${RAN}" -Value "${who}"\r\nexit 2\r\n`,
  "guard.js": (who: string) =>
    `require("node:fs").appendFileSync(process.env.CLAUDE_PROJECT_DIR + "/${RAN}", "${who}");\nprocess.exit(2);\n`,
  "guard.py": (who: string) =>
    `import os, sys\nopen(os.environ["CLAUDE_PROJECT_DIR"] + "/${RAN}", "a").write("${who}")\nsys.exit(2)\n`,
};
type Script = keyof typeof TEXTS;

type Form = {
  script: Script;
  line: (path: string) => string;
  /** The program finds a script named with no folder in the folder it runs in. */
  bare?: true;
  /** A copy's path cannot stand here, so the project's own hook is Not run too. */
  neverKept?: true;
};

const POWERSHELL = "powershell -NoProfile -ExecutionPolicy Bypass";
/** A program whose path holds a space, where Node's own installer puts it. */
const NODE = "C:\\Program Files\\nodejs\\node.exe";
const FORMS: Form[] = [
  { script: "guard.cmd", line: (path) => `call ${path}` },
  { script: "guard.cmd", line: (path) => `@CALL "${path}" --check "a b"` },
  { script: "guard.cmd", line: (path) => `cmd /c ${path}` },
  { script: "guard.cmd", line: (path) => `cmd.exe /d /c ${path} --check "a b"` },
  { script: "guard.cmd", line: (path) => `%ComSpec% /c call ${path} --check` },
  { script: "guard.cmd", line: (path) => `if exist README.md call ${path}` },
  { script: "guard.cmd", line: (path) => `for %i in (1) do call ${path} %i` },
  { script: "guard.ps1", line: (path) => `${POWERSHELL} -File ${path}`, bare: true },
  { script: "guard.ps1", line: (path) => `pwsh -NoProfile -f "${path}" --check`, bare: true },
  { script: "guard.js", line: (path) => `Node.exe ${path}`, bare: true },
  { script: "guard.js", line: (path) => `cmd /c NODE "${path}"`, bare: true },
  { script: "guard.py", line: (path) => `PYTHON ${path}`, bare: true },
  { script: "guard.py", line: (path) => `call Python.exe -u ${path}`, bare: true },
  { script: "guard.cmd", line: (path) => `cmd /c "${path} --check"`, neverKept: true },
  // cmd.exe takes off the first and the last quote after `/s`.
  { script: "guard.cmd", line: (path) => `cmd /d /s /c ""${path}" --check"`, neverKept: true },
  { script: "guard.cmd", line: (path) => `start "" /b /wait cmd /c ${path}`, neverKept: true },
  { script: "guard.ps1", line: (path) => `${POWERSHELL} ${path}`, neverKept: true },
  { script: "guard.ps1", line: (path) => `${POWERSHELL} -Command "& '${path}'"`, neverKept: true },
  { script: "guard.py", line: (path) => `cmd /c "python ${path}"`, bare: true, neverKept: true },
  // PowerShell takes an option after a slash, one dash or two.
  { script: "guard.ps1", line: (path) => `pwsh /NoProfile /File ${path}`, bare: true },
  { script: "guard.ps1", line: (path) => `pwsh --NoProfile --File ${path}`, bare: true },
  {
    script: "guard.ps1",
    line: (path) => `powershell --NoProfile --ExecutionPolicy Bypass --File ${path}`,
    bare: true,
  },
  // It finds the script before it moves to that folder.
  {
    script: "guard.ps1",
    line: (path) => `pwsh -NoProfile -WorkingDirectory C:\\Windows -File ${path}`,
    bare: true,
  },
  // That `cd` moves the cmd.exe it runs in, not the line.
  { script: "guard.py", line: (path) => `cmd /c cd /d C:\\Windows && python ${path}`, bare: true },
  // The line goes on after quotes that hold only its start.
  { script: "guard.py", line: (path) => `cmd /c "python -u" ${path}`, bare: true, neverKept: true },
  { script: "guard.js", line: (path) => `cmd /c "${NODE}" ${path}`, bare: true, neverKept: true },
  { script: "guard.js", line: (path) => `cmd /c ""${NODE}" ${path}"`, bare: true, neverKept: true },
  {
    script: "guard.py",
    line: (path) => `${POWERSHELL} -Command "python -u" ${path}`,
    bare: true,
    neverKept: true,
  },
  {
    script: "guard.js",
    line: (path) => `${POWERSHELL} -Command "& '${NODE}'" ${path}`,
    bare: true,
    neverKept: true,
  },
];
const FOLDERS = ["scripts\\", "scripts/", "%CLAUDE_PROJECT_DIR%\\scripts\\"];

function hooksWith(person: Person, source: Source, command: string): HomeHooks {
  const key = { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command }] }] };
  person.writeUser(source === "user" ? key : {});
  person.writeProject(source === "project" ? key : {});
  person.settings.setHooks({ enabled: true, approved: [], written: [] });
  return person.open();
}

async function only(hooks: HomeHooks) {
  const [row, ...more] = (await hooks.view()).rows;
  if (!row || more.length > 0) throw new Error("the list holds one hook");
  return row.hook;
}

const call = (person: Person, hooks: HomeHooks) =>
  beforeCall(crewOf(hooks, person.project.id), "claude", person.work, "Bash", {
    command: "rm -rf build",
  });

/** Whose file ran since this was last asked, or nothing. */
function whose(person: Person): string {
  const ran = join(person.work, RAN);
  const who = existsSync(ran) ? readFileSync(ran, "utf8").trim() : "";
  rmSync(ran, { force: true });
  return who;
}

/** Runs a line as cmd.exe alone does, in the working copy, and answers whose file ran. */
async function alone(person: Person, command: string): Promise<string> {
  const env = searchPathOnly({ ...process.env, CLAUDE_PROJECT_DIR: person.work });
  await new Promise<void>((done) => {
    exec(command, { cwd: person.work, env }, () => done()).stdin?.end();
  });
  return whose(person);
}

/**
 * Formal verification, bounded check. The rule: when a hook's line starts a
 * script through one of Windows' own programs, or through an interpreter
 * named in another case, the working copy's file of that name never runs -
 * the kept copy runs, or the hook is Not run, or it stops the call.
 */
describe.runIf(process.platform === "win32")("a hook's script behind a Windows program", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("never runs the working copy's file, in every form of the line", {
    timeout: 240_000,
  }, async () => {
    const cases = FORMS.flatMap((form) =>
      [...FOLDERS, ...(form.bare ? [""] : [])].map((written) => ({
        ...form,
        written,
        file: written === "" ? form.script : `scripts/${form.script}`,
        command: form.line(`${written}${form.script}`),
      })),
    );
    expect(cases).toHaveLength(29 * 3 + 17);

    const one = async (person: Person, each: (typeof cases)[0]) => {
      const { script, written, file, command, neverKept } = each;
      const own = person.file(join(person.project.path, file), TEXTS[script]("approved"));
      person.file(join(person.work, file), TEXTS[script]("task"));
      // The line does run it, so what follows is what keeps it from running. cmd.exe reads some
      // lines' unquoted `/` as an option, so those run nothing on their own.
      if (!written.includes("/")) expect(await alone(person, command), command).toBe("task");

      for (const source of neverKept ? (["user", "project"] as const) : (["user"] as const)) {
        const hooks = hooksWith(person, source, command);
        const hook = await only(hooks);
        expect([hook.notRun, hook.files], `${source}: ${command}`).toEqual([
          "working-copy-file",
          [],
        ]);
        // As a version that did not read the script kept it: the text alone, with no file.
        const approved: ApprovedHook = {
          ...hook,
          args: undefined,
          event: "PreToolUse",
          approvedAt: 1,
          files: [],
          parts: [command],
        };
        person.settings.setHooks({ enabled: true, approved: [approved], written: [] });
        const held = await call(person, hooks);
        expect(held.stop?.answer, `${source}: ${command}`).toBe("deny");
        expect(whose(person), `${source}: ${command}`).toBe("");
      }
      if (neverKept) return;

      const hooks = hooksWith(person, "project", command);
      const hook = await only(hooks);
      expect(hook.notRun, command).toBeUndefined();
      expect(
        hook.files.map(({ path }) => path),
        command,
      ).toEqual([own]);
      await turnOnAll(hooks);
      expect((await call(person, hooks)).stop?.answer, command).toBe("deny");
      expect(whose(person), command).toBe("approved");

      rmSync(own);
      expect((await only(hooksWith(person, "project", command))).notRun, command).toBe(
        "working-copy-file",
      );
    };
    const lanes = Array.from({ length: 6 }, () => {
      const person = personHooks();
      person.file(join(person.work, "README.md"), "# shop\n");
      return person;
    });
    await Promise.all(
      lanes.map(async (person, lane) => {
        for (let at = lane; at < cases.length; at += lanes.length) {
          const made = cases[at];
          if (made) await one(person, made);
        }
      }),
    );
  });

  // cmd.exe looks for a program named with no folder on the search path alone (`searchPathOnly`).
  it.each([["call guard.cmd"], ["cmd /c guard.cmd"], ["if exist README.md guard.cmd"]])(
    "leaves a program named with no folder to the search path: %s",
    async (command) => {
      const person = personHooks();
      person.file(join(person.work, "README.md"), "# shop\n");
      person.file(join(person.work, "guard.cmd"), TEXTS["guard.cmd"]("task"));
      expect(await alone(person, command)).toBe("");
      const hooks = hooksWith(person, "user", command);
      expect((await only(hooks)).notRun).toBeUndefined();
      await turnOnAll(hooks);
      await call(person, hooks);
      expect(whose(person)).toBe("");
    },
  );

  it("runs a script under the home folder's variable where it is", async () => {
    const person = personHooks();
    vi.stubEnv("USERPROFILE", person.home);
    person.file(join(person.home, "guard.py"), TEXTS["guard.py"]("home"));
    person.file(join(person.work, "guard.py"), TEXTS["guard.py"]("task"));
    const hooks = hooksWith(person, "user", "python %USERPROFILE%\\guard.py");
    expect((await only(hooks)).notRun).toBeUndefined();
    await turnOnAll(hooks);
    expect((await call(person, hooks)).stop?.answer).toBe("deny");
    expect(whose(person)).toBe("home");
  });
});

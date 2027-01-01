import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";
import { changedText } from "./shellText";

/**
 * The rule (docs/action-gate.md, "Text the shell would change"): text a crewmate writes for an app
 * command arrives as written, or its line does not run. The oracle is a real bash. Every text of up
 * to four of these pieces stands in double quotes; each one the reading lets through runs twice,
 * with different values behind every name, argument and command it could hold, and must arrive the
 * same both times. In single quotes each must be let through and arrive character for character.
 */
const PIECES = ["\\\\", '\\"', "\\$", "\\`", "'", "$", "`", "1", "a", "(", ")", "{", "}", " "];
const MOST = process.platform === "win32" ? 0 : 4;
const COMMAND = "infinitary-task-axi progress --text ";

function texts(): string[] {
  const all = [""];
  for (let from = 0, length = 0; length < MOST; length++) {
    const to = all.length;
    for (; from < to; from++) for (const piece of PIECES) all.push(all[from] + piece);
  }
  return all;
}

/** What each line hands the command, with `value` behind everything the shell could fill in. */
function received(lines: readonly string[], value: string): string[] {
  const script = [
    `infinitary-task-axi() { printf '%s\\0' "$3"; }`,
    `for name in a aa aaa 1 11 a1 1a; do eval "function $name { printf %s ${value}; }"; done`,
    `unset PATH`,
    `while IFS= read -r line; do`,
    `  a=${value} aa=${value} a1=${value}; set -- ${value}`,
    `  eval "$line" 2>/dev/null || printf 'failed\\0'`,
    `done`,
  ].join("\n");
  const ran = spawnSync("/bin/bash", ["-c", script], {
    input: `${lines.join("\n")}\n`,
    env: {},
    encoding: "utf8",
    maxBuffer: 1 << 28,
  });
  return ran.stdout.split("\0").slice(0, -1);
}

it.skipIf(MOST === 0)(
  "lets a double-quoted text through only when no value fills it in",
  () => {
    const passed = texts()
      .map((text) => `${COMMAND}"${text}"`)
      .filter((line) => !changedText(line, "posix"));
    const one = received(passed, "ONE");
    const two = received(passed, "TWO");
    expect([one.length, two.length]).toEqual([passed.length, passed.length]);
    expect(passed.filter((_, i) => one[i] !== two[i]).slice(0, 5)).toEqual([]);
    expect(passed.length).toBeGreaterThan(5_000);
  },
  60_000,
);

it.skipIf(MOST === 0)(
  "lets every single-quoted text through, and it arrives as written",
  () => {
    const all = texts();
    const lines = all.map((text) => `${COMMAND}'${text.replaceAll("'", "'\\''")}'`);
    expect(lines.filter((line) => changedText(line, "posix")).slice(0, 5)).toEqual([]);
    const arrived = received(lines, "ONE");
    expect(all.filter((text, i) => arrived[i] !== text).slice(0, 5)).toEqual([]);
  },
  60_000,
);

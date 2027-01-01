import { ownTaskCommand } from "../axi/names.ts";
import { readPosix } from "./posixLine.ts";
import { readPowerShell } from "./powerShellLine.ts";
import {
  ASSIGNMENT,
  type Command,
  type Expansion,
  LEADING,
  type Reading,
  type Word,
} from "./shellLine.ts";

/**
 * What a shell would put in place of the text a crewmate wrote for one of the app's commands
 * (docs/action-gate.md, "Text the shell would change"). The shell changes double-quoted and bare
 * text before the command starts, so the command cannot see what was lost and only a reading of
 * the line, before it runs, can say so. A line is read for its words alone: nothing here decides
 * what any other program on it may do.
 */

/** The two families of shell a crewmate's line runs in: zsh, bash and dash read alike here. */
export type LineShell = "posix" | "powershell";

/** A change the shell would make: in which command, and the expansion as written. */
export type ChangedText = { command: string; written: string };

/**
 * The commands that carry a crewmate's words into the app or out to where others read them. The
 * rest take a program to run, a path or a page's fields, where a variable is the point.
 */
const TEXT_COMMANDS: ReadonlySet<string> = new Set([
  "infinitary-task-axi",
  "infinitary-card-axi",
  "infinitary-change-axi",
  "infinitary-forge-axi",
  "infinitary-knowledge-axi",
  "infinitary-panel-axi",
  "infinitary-integrations-axi",
  "infinitary-feedback-axi",
  "infinitary-share-axi",
]);

/** The first expansion in an app command's words the crewmate did not ask for, or undefined. */
export function changedText(line: string, shell: LineShell): ChangedText | undefined {
  // Most lines name no app command, so they are not read at all.
  if (!/(?:infinitary|fm)-[a-z]+-axi/.test(line)) return undefined;
  const reading = shell === "posix" ? readPosix(line) : readPowerShell(line);
  for (const command of reading.commands) {
    const at = command.words.findIndex((word) => textCommand(word) !== undefined);
    const name = at >= 0 && textCommand(command.words[at] as Word);
    if (!name || !command.words.slice(0, at).every(mayLead)) continue;
    for (let i = at + 1; i < command.words.length; i++) {
      const word = command.words[i] as Word;
      const flag = /^(--[a-z-]+)=/.exec(word.text)?.[1] ?? command.words[i - 1]?.text ?? "";
      const changed = word.expansions.find(
        (each) => each.quoted && !meant(each, word, flag, command, reading),
      );
      if (changed) return { command: name, written: changed.written };
    }
  }
  return undefined;
}

function textCommand(word: Word): string | undefined {
  if (word.expansions.length > 0 && !/[\\/]/.test(word.text)) return undefined;
  const base = word.text.slice(
    Math.max(word.text.lastIndexOf("/"), word.text.lastIndexOf("\\")) + 1,
  );
  const name = ownTaskCommand(base.replace(/\.cmd$/i, ""));
  return TEXT_COMMANDS.has(name) ? name : undefined;
}

function mayLead(word: Word): boolean {
  return (
    LEADING.has(word.text) || ASSIGNMENT.test(word.text) || /^(?:-\S*|\d+[smh]?)$/.test(word.text)
  );
}

/**
 * Whether the line itself shows an expansion was meant: a variable it sets, a function's own
 * arguments inside a function, a command's exit code or process number, a
 * value that is one file's words or one command's JSON. A path, an
 * address or an id may also hold a variable set outside the line, since no sentence goes there.
 */
function meant(
  each: Expansion,
  word: Word,
  flag: string,
  command: Command,
  reading: Reading,
): boolean {
  const path = PATH_FLAG.test(flag) || namesFile(word.text, flag);
  switch (each.kind) {
    case "command": {
      if (VALUE_FLAG.test(flag) || PATH_FLAG.test(flag)) return true;
      const whole = word.text.trim() === "" && word.expansions.length === 1;
      return (
        whole &&
        (JSON_FLAG.test(flag) ||
          (each.file?.every((one) => inFolder(one) || meant(one, word, "", command, reading)) ??
            false))
      );
    }
    case "other":
      return path;
    case "digit":
    case "args":
      return ownArguments(each, command.inFunction || reading.args);
    case "name": {
      const given = reading.set.get(each.name ?? "");
      if (!given) return path || VALUE_FLAG.test(flag);
      return given.every(
        (one) =>
          one.kind !== "digit" ||
          !one.quoted ||
          ownArguments(one, reading.args || reading.functions),
      );
    }
  }
}

/** `@path` for a flag that takes a file either way, or `--input`'s bare path. */
function namesFile(text: string, flag: string): boolean {
  return (
    /^@(?:\S+|\/[^\n]+)$/.test(text) || (flag === "--input" && /^(?:[^\s{]+|\/[^\n]+)$/.test(text))
  );
}

/** A folder or a name for a passing file, in the path of a file whose words are sent. */
function inFolder(each: Expansion): boolean {
  return each.kind === "other" || /^(?:TMPDIR|PWD)$/.test(each.name ?? "");
}

/** `$1` where there are arguments to stand for; `$14.99` is an amount even there. */
function ownArguments(each: Expansion, given: boolean): boolean {
  return given && !/^\$\d[\d.,]*\d/.test(each.written);
}

/** A flag whose value the app opens or writes, rather than keeps. */
const PATH_FLAG = /^--(?:[a-z-]+-file|files?|out)$/;
/** A flag that names an address, a time or a number, where no sentence goes. */
const VALUE_FLAG = /^--(?:path|since|limit|offset|[a-z-]*id|[a-z-]*minutes|at)$/;
/** A flag that takes JSON: a whole value one command prints is never a sentence. */
const JSON_FLAG =
  /^--(?:[a-z-]+-json|input|validation|diagnosis|story|responses|conflict-repair|check-back|rerun|repair|plan|actions|patch|param)$/;

/** What a crewmate reads when its line did not run because its shell would change its text. */
export function changedTextRefusal({ command, written }: ChangedText, shell: LineShell): string {
  const posix = shell === "posix";
  // i18n-exempt: served to the crewmate's model, never shown
  return [
    `Your shell would replace ${written} in ${command}'s double-quoted text before the app reads it, so nothing on this line ran.`,
    `Put the text in single quotes, where the shell changes nothing, writing an apostrophe inside as ${posix ? "'\\''" : "''"}; or save it to a file and give that flag's file form, such as --text-file for --text, which suits long text and words from outside.`,
    posix
      ? `To fill a value in on purpose, set it in a named variable first on the same line, such as SHA=$(git rev-parse HEAD), and write "$SHA"; a whole value of "$(cat FILE)" passes too.`
      : 'To fill a value in on purpose, set it in a named variable first on the same line, such as $sha = git rev-parse HEAD, and write "$sha"; a whole value of "$(Get-Content -Raw FILE)" passes too.',
  ].join(" ");
}

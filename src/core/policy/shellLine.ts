/**
 * A shell line as its reader hands it on (docs/action-gate.md, "Text the shell would change"): its
 * commands, each word with what the shell would fill in, and the variables the line sets itself.
 */

/** One expansion a shell makes inside a word. */
export type Expansion = {
  /**
   * `command` runs something, `digit` is `$` before a number, `args` a function's or script's own
   * arguments, `name` a variable, and `other` one of the shell's own one-character values.
   */
  kind: "command" | "digit" | "args" | "name" | "other";
  name?: string;
  /** As the line has it. */
  written: string;
  /** Inside double quotes, where a crewmate writes text, rather than bare. */
  quoted: boolean;
  /** For `$(cat file)`, what the file's path itself expands; absent for any other command. */
  file?: readonly Expansion[];
};

export type Word = { text: string; expansions: Expansion[]; bare: boolean };
export type Command = { words: Word[]; inFunction: boolean };

/** A line's commands, those inside substitutions included, and the variables it sets itself. */
export type Reading = {
  commands: Command[];
  set: Map<string, Expansion[]>;
  args: boolean;
  functions: boolean;
};

/** Words that may stand before a command's name and leave it the program that runs. */
// i18n-exempt: shell words, never shown
export const LEADING: ReadonlySet<string> = new Set(
  "if then elif else while until do time ! { exec command builtin env nohup timeout nice noglob".split(
    " ",
  ),
);

export const ASSIGNMENT = /^([A-Za-z_]\w*)(?:\[[^\]]*\])?\+?=/;

/** An expansion as a refusal quotes it. */
export function short(written: string): string {
  return written.length > 60 ? `${written.slice(0, 57)}...` : written;
}

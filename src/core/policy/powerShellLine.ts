import { type Command, type Expansion, type Reading, short, type Word } from "./shellLine.ts";

// PowerShell takes the curly quotes a sentence holds as quotes too.
const SINGLE = "'\u2018\u2019\u201a\u201b";
const DOUBLE = '"\u201c\u201d\u201e';
/** Variables PowerShell fills with a plain fact of the line's own run. */
const OWN = new Set(["true", "false", "null", "lastexitcode", "_", "psitem", "args", "input"]);
/** The names of the command that hands on a file's words. */
const READS_FILE = /^(?:get-content|gc|cat|type)$/i;

class PowerShellReader {
  private readonly commands: Command[] = [];
  private readonly set = new Map<string, Expansion[]>();
  private readonly line: string;
  private i = 0;

  constructor(line: string) {
    this.line = line;
    for (const name of OWN) this.set.set(name, []);
  }

  read(): Reading {
    while (this.i < this.line.length) {
      this.list(undefined);
      this.i++;
    }
    return { commands: this.commands, set: this.set, args: false, functions: false };
  }

  private list(end: ")" | undefined): void {
    const { line } = this;
    let words: Word[] = [];
    let word: Word | undefined;
    const open = () => {
      word ??= { text: "", expansions: [], bare: true };
      return word;
    };
    const endWord = () => {
      if (word) words.push(word);
      word = undefined;
    };
    const endCommand = () => {
      endWord();
      if (words.length > 0) {
        this.commands.push({ words, inFunction: false });
        this.sets(words);
      }
      words = [];
    };
    for (;;) {
      const ch = line[this.i];
      if (ch === undefined || ch === end) {
        endCommand();
        return;
      }
      const here = /^@(['"\u2018\u2019\u201c\u201d])[ \t]*\r?\n/.exec(
        line.slice(this.i, this.i + 9),
      );
      if (here && !word) this.hereString(open(), here[0], DOUBLE.includes(here[1] ?? " "));
      else if (SINGLE.includes(ch)) this.single(open());
      else if (DOUBLE.includes(ch)) this.double(open());
      else if (/\s/.test(ch)) {
        if (ch === "\n") endCommand();
        else endWord();
        this.i++;
      } else if (ch === "`") {
        if (!/[\r\n]/.test(line[this.i + 1] ?? "")) open().text += line[this.i + 1] ?? "";
        this.i += 2;
      } else if (ch === "#" && !word) {
        while (this.i < line.length && line[this.i] !== "\n") this.i++;
      } else if (ch === "(") {
        const first = (words[0]?.text ?? word?.text ?? "").toLowerCase();
        if (first === "param" || first === "function") this.parameters();
        this.i++;
        const outer = [words, word] as const;
        this.list(")");
        [words, word] = outer;
        this.i++;
      } else if (";|&{})".includes(ch)) {
        endCommand();
        this.i++;
      } else {
        open().text += ch;
        this.i++;
      }
    }
  }

  /** Single-quoted text, in which a doubled quote is one. */
  private single(word: Word): void {
    word.bare = false;
    this.i++;
    while (this.i < this.line.length) {
      const ch = this.line.charAt(this.i++);
      if (!SINGLE.includes(ch)) word.text += ch;
      else if (SINGLE.includes(this.line[this.i] ?? " ")) word.text += this.line.charAt(this.i++);
      else return;
    }
  }

  private double(word: Word): void {
    word.bare = false;
    this.i++;
    while (this.i < this.line.length) {
      const ch = this.line.charAt(this.i);
      if (DOUBLE.includes(ch)) {
        this.i++;
        if (!DOUBLE.includes(this.line[this.i] ?? " ")) return;
        word.text += ch;
        this.i++;
      } else this.inside(word, ch);
    }
  }

  private hereString(word: Word, opening: string, expands: boolean): void {
    word.bare = false;
    this.i += opening.length;
    const close = new RegExp(`^[${expands ? DOUBLE : SINGLE}]@`, "gm");
    close.lastIndex = this.i;
    const end = close.exec(this.line)?.index ?? this.line.length;
    while (this.i < end) {
      if (expands) this.inside(word, this.line.charAt(this.i));
      else word.text += this.line.charAt(this.i++);
    }
    this.i = end + 2;
  }

  /** One character of text PowerShell expands. */
  private inside(word: Word, ch: string): void {
    const rest = this.line.slice(this.i, this.i + 200);
    const add = (kind: Expansion["kind"], written: string, name?: string) =>
      word.expansions.push({
        kind,
        written: short(written),
        quoted: true,
        ...(name ? { name: name.toLowerCase() } : {}),
      });
    if (ch === "`") {
      const next = rest[1] ?? "";
      this.i += 2;
      if (`$\`${SINGLE}${DOUBLE}`.includes(next)) word.text += next;
      // A line break or tab is meant; the same two characters before a small letter are code.
      else if (/^`[nrt](?![a-z])/.test(rest)) word.text += "\n";
      else add("other", /^`[^`\n]{0,40}`?/.exec(rest)?.[0] ?? "`");
      return;
    }
    if (ch !== "$") {
      word.text += ch;
      this.i++;
      return;
    }
    const name = /^\$(?:\{([^}]+)\}|((?:\w+:)?[A-Za-z_]\w*))/.exec(rest);
    const amount = /^\$\d(?:[\d.,]*\d)?/.exec(rest)?.[0];
    if (rest[1] === "(") {
      const from = this.i;
      const before = this.commands.length;
      this.i += 2;
      this.list(")");
      this.i++;
      add("command", this.line.slice(from, this.i));
      const added = word.expansions.at(-1);
      const [only, ...more] = this.commands.slice(before);
      const [program, ...given] = only?.words ?? [];
      const paths = given.filter(({ text }) => !/^-[a-z]+$/i.test(text));
      if (added && more.length === 0 && READS_FILE.test(program?.text ?? "") && paths.length === 1)
        added.file = paths[0]?.expansions ?? [];
    } else if (name) {
      this.i += name[0].length;
      add("name", name[0], name[1] ?? name[2]);
    } else if (amount) {
      this.i += /^\$\d+/.exec(rest)?.[0].length ?? 2;
      add("digit", amount);
    } else if (/^\$[$^]/.test(rest)) {
      this.i += 2;
      add("other", rest.slice(0, 2));
    } else {
      word.text += rest.startsWith("$?") ? "" : ch;
      this.i += rest.startsWith("$?") ? 2 : 1;
    }
  }

  /** The names in a function's own brackets, whose values its caller gives. */
  private parameters(): void {
    const close = this.line.indexOf(")", this.i);
    const list = this.line.slice(this.i, close < 0 ? undefined : close);
    for (const [, name] of list.matchAll(/\$(\w+)/g)) this.keep(name);
  }

  private keep(name: string | undefined, expansions: readonly Expansion[] = []): void {
    const key = name?.toLowerCase();
    if (key) this.set.set(key, [...(this.set.get(key) ?? []), ...expansions]);
  }

  /** `$name = value` and `foreach ($name in ...)`. */
  private sets(words: readonly Word[]): void {
    const line = words
      .slice(0, 3)
      .map(({ text }) => text)
      .join(" ");
    const name = /^(?:\[[\w.]+\] ?)?\$((?:\w+:)?\w+) ?(?:[-+*/]?=|in\b)/.exec(line)?.[1];
    this.keep(
      name,
      words.flatMap(({ expansions }) => expansions),
    );
  }
}

/** A line as PowerShell reads it, 5.1 and 7 alike. */
export function readPowerShell(line: string): Reading {
  return new PowerShellReader(line).read();
}

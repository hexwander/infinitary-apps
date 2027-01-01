import { createHash, randomBytes } from "node:crypto";
import { hideKeys, KEY_HIDDEN } from "../keyFormats";

/**
 * The values a task's browser has hidden from its crewmate, so each stays
 * hidden in every later answer of that browser: in words, and in an address,
 * which no shape is judged in (docs/task-browser.md, "A signed-in page").
 * One browser has one, for as long as it runs, since an address outlives the
 * words beside it: in the network list, or on the browser's other page.
 *
 * It keeps a digest of each value, keyed by a secret of its own, and never
 * the value. A value is found again only whole: between characters that are
 * no letter or digit, in any case, since a host's name is always small
 * letters.
 */

/** The shortest value kept: a shorter one is too often an ordinary number or word elsewhere. */
const VALUE_MIN = 6;
/** The longest, past any key a page shows in words. */
const VALUE_MAX = 8_192;
/** Values one browser keeps before its oldest go. */
const VALUES_KEPT = 20_000;

const ENDS = /^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g;
const TOKEN = /[^\s"'<>]+/g;
const RUN_START = /[a-z0-9]+/g;
const LETTER_OR_DIGIT = /[a-z0-9]/;

/** In small letters, each character keeping its place, which `toLowerCase` does not promise. */
const small = (text: string) => text.replace(/[A-Z]+/g, (run) => run.toLowerCase());

/** A text with each `%2D` read as its character, and where each character stood in it. */
function unescaped(text: string): { text: string; at: number[] } {
  let read = "";
  const at: number[] = [];
  for (let index = 0; index < text.length; ) {
    const code = /^%[2-7][0-9A-Fa-f]/.test(text.slice(index, index + 3));
    read += code
      ? String.fromCharCode(Number.parseInt(text.slice(index + 1, index + 3), 16))
      : text[index];
    at.push(index);
    index += code ? 3 : 1;
  }
  at.push(text.length);
  return { text: read, at };
}

type Span = { start: number; end: number };

function covered(text: string, spans: readonly Span[]): string {
  let out = "";
  let from = 0;
  for (const { start, end } of spans) {
    out += text.slice(from, start) + KEY_HIDDEN;
    from = end;
  }
  return out + text.slice(from);
}

export class HiddenValues {
  private readonly secret = randomBytes(32);
  /** Each value's digest and length, oldest first. */
  private readonly digests = new Map<string, number>();
  /** How many kept values have each length. */
  private readonly counts = new Map<number, number>();
  private lengths: number[] = [];

  note(value: string): void {
    const kept = small(value.replace(/\s+/g, "").replace(ENDS, ""));
    if (kept.length < VALUE_MIN || kept.length > VALUE_MAX) return;
    const digest = this.digest(kept);
    const known = this.digests.delete(digest);
    this.digests.set(digest, kept.length);
    if (!known) this.count(kept.length, 1);
    if (this.digests.size <= VALUES_KEPT) return;
    const [oldest] = this.digests;
    if (!oldest) return;
    this.digests.delete(oldest[0]);
    this.count(oldest[1], -1);
  }

  /** Words with every value kept here hidden. */
  hide(text: string): string {
    return covered(text, this.spans(text));
  }

  /** An address with a key in a known format and every value kept here hidden, written out or escaped. */
  hideAddress(address: string): string {
    const out = this.hide(hideKeys(address));
    // An address inside an address is escaped again, so each pass reads one layer.
    let layer = { text: out, at: Array.from({ length: out.length + 1 }, (_, index) => index) };
    while (/%[2-7][0-9A-Fa-f]/.test(layer.text)) {
      const next = unescaped(layer.text);
      const at = next.at.map((index) => layer.at[index] as number);
      layer = { text: next.text, at };
      const spans = this.spans(layer.text);
      if (spans.length === 0) continue;
      const written = spans.map(({ start, end }) => ({
        start: at[start] as number,
        end: at[end] as number,
      }));
      return this.hideAddress(covered(out, written));
    }
    return out;
  }

  private spans(text: string): Span[] {
    const shortest = this.lengths.at(-1);
    if (shortest === undefined) return [];
    const spans: Span[] = [];
    const read = small(text);
    for (const token of read.matchAll(TOKEN)) {
      if (token[0].length < shortest) continue;
      const stop = token.index + token[0].length;
      let past = 0;
      for (const run of token[0].matchAll(RUN_START)) {
        const start = token.index + run.index;
        if (start < past) continue;
        const end = this.endOf(read, start, stop);
        if (end === undefined) continue;
        spans.push({ start, end });
        past = end;
      }
    }
    return spans;
  }

  /** Where the longest value that starts here ends. */
  private endOf(read: string, start: number, stop: number): number | undefined {
    for (const length of this.lengths) {
      const end = start + length;
      if (end > stop || LETTER_OR_DIGIT.test(read[end] ?? "")) continue;
      if (!LETTER_OR_DIGIT.test(read[end - 1] ?? "")) continue;
      if (this.digests.has(this.digest(read.slice(start, end)))) return end;
    }
    return undefined;
  }

  private digest(value: string): string {
    return createHash("sha256").update(this.secret).update(value).digest("base64");
  }

  /** `lengths` holds each length once, the longest first. */
  private count(length: number, by: number): void {
    const now = (this.counts.get(length) ?? 0) + by;
    if (now > 0) this.counts.set(length, now);
    else this.counts.delete(length);
    if (now === 0 || (by > 0 && now === by))
      this.lengths = [...this.counts.keys()].sort((a, b) => b - a);
  }
}

/**
 * Which elements a page makes clickable without calling them a control
 * (docs/task-browser.md, "What a crewmate reads"), off the snapshot the host
 * reads: the outline gives each a line and a ref, and a click on one lands
 * on the element's own part, never on a control or a frame inside it.
 *
 * Two facts tell: the pointer the page shows over an element, and a click
 * listener of its own. The outermost element that shows the hand is the row;
 * what is inside it only inherits the hand. A listener with no hand may as
 * well watch a whole part of the page, so such an element counts only while
 * it holds one row's worth of words.
 */

import type { BrowserNode } from "./outline";
import {
  attributeAt,
  boxesIn,
  drawnIn,
  editableParts,
  type PageSize,
  type PageSnapshot,
  type SnapshotDocument,
  stylesIn,
  textAt,
} from "./reading";

/** The page shows its hand over the element, or the element only listens for a click. */
export type Clickable = "hand" | "listens";

/** The page itself and what stands for it, frames, and fields the browser draws: never a row. */
const NEVER_ROWS = new Set([
  "HTML",
  "BODY",
  "MAIN",
  "IFRAME",
  "FRAME",
  "FRAMESET",
  "OBJECT",
  "EMBED",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "OPTION",
  "OPTGROUP",
]);

/** What takes a click for itself, by its tag. A link, an `input` and a player tell by an attribute too. */
const CONTROL_TAGS = new Set([
  "BUTTON",
  "SELECT",
  "TEXTAREA",
  "SUMMARY",
  "OPTION",
  "IFRAME",
  "FRAME",
  "OBJECT",
  "EMBED",
]);

/** The roles a page gives its own controls, as it writes them. */
const CONTROL_ROLES = new Set([
  "button",
  "checkbox",
  "combobox",
  "link",
  "listbox",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "radio",
  "searchbox",
  "slider",
  "spinbutton",
  "switch",
  "tab",
  "textbox",
  "treeitem",
]);

/** What holds several things a person tells apart, so a listener around one watches them all. */
const GROUP_TAGS = new Set([
  "TABLE",
  "THEAD",
  "TBODY",
  "TFOOT",
  "UL",
  "OL",
  "DL",
  "MENU",
  "FORM",
  "FIELDSET",
  "NAV",
]);
const GROUP_ROLES = new Set([
  "feed",
  "form",
  "grid",
  "list",
  "menu",
  "menubar",
  "navigation",
  "radiogroup",
  "table",
  "tablist",
  "toolbar",
  "tree",
  "treegrid",
]);

/** One thing of a list or a table, however many lines it stacks. */
const ITEM_TAGS = new Set(["LI", "TR"]);
const ITEM_ROLES = new Set(["listitem", "row"]);

/** How far a wrapper reaches past the one thing in it and still is only that thing's wrapper, in pixels. */
const WRAPPER_EDGE = 8;

type Box = { x: number; y: number; width: number; height: number };

/** What one document of a snapshot says of its elements, by their place in it. */
class ClickableDocument {
  readonly ids: readonly number[];
  readonly marks: (Clickable | undefined)[] = [];
  readonly boxes: ReadonlyMap<number, Box>;
  private readonly names: readonly string[];
  private readonly inside: number[][] = [];
  /** Hidden from screen readers or made inert, so the outline reads nothing of it. */
  private readonly unread: boolean[] = [];
  private readonly editable: readonly (number | undefined)[];
  private readonly drawn: (at: number) => boolean;
  private readonly style: ReturnType<typeof stylesIn>;

  constructor(
    private readonly document: SnapshotDocument,
    private readonly strings: string[],
    private readonly window: PageSize,
  ) {
    const { nodes } = document;
    this.ids = nodes?.backendNodeId ?? [];
    this.names = (nodes?.nodeName ?? []).map((name) => textAt(strings, name).toUpperCase());
    this.boxes = boxesIn(document);
    this.style = stylesIn(document, strings);
    this.drawn = drawnIn(document, strings);
    this.editable = editableParts(document, strings);
    this.names.forEach((_, at) => {
      const up = this.parentOf(at);
      this.inside[at] = [];
      this.inside[up]?.push(at);
      this.unread[at] =
        (this.unread[up] ?? false) ||
        this.attribute(at, "aria-hidden") === "true" ||
        this.attribute(at, "inert") !== undefined;
    });
    this.mark();
  }

  parentOf(at: number): number {
    return this.document.nodes?.parentIndex?.[at] ?? -1;
  }

  childrenOf(at: number): readonly number[] {
    return this.inside[at] ?? [];
  }

  /** Whether the outline may name an element: not one hidden from screen readers. */
  reads(at: number): boolean {
    return !this.unread[at];
  }

  /** Whether an element takes a click for itself: a control, a frame, an editable part, or a marked one. */
  pressed(at: number): boolean {
    return (
      this.marks[at] !== undefined ||
      this.control(at) ||
      this.editable[at] === at ||
      (this.names[at] === "LABEL" && this.fieldTakes(at))
    );
  }

  takesPointer(at: number): boolean {
    return this.style(at, "pointer-events") !== "none";
  }

  isText(at: number): boolean {
    return this.names[at] === "#TEXT";
  }

  /** The drawn pieces of text inside an element that are its own: none of a control's, a frame's or another row's. */
  ownText(at: number): number[] {
    if (this.isText(at)) return [at];
    return (this.inside[at] ?? []).flatMap((child) => {
      if (this.isText(child)) return this.words(child) && this.drawn(child) ? [child] : [];
      return this.pressed(child) ? [] : this.ownText(child);
    });
  }

  private attribute(at: number, name: string): string | undefined {
    return attributeAt(this.document.nodes?.attributes?.[at], this.strings, name);
  }

  private roleOf(at: number): string {
    return this.attribute(at, "role")?.toLowerCase().split(/\s+/)[0] ?? "";
  }

  private words(at: number): string {
    return textAt(this.strings, this.document.nodes?.nodeValue?.[at]).trim();
  }

  private control(at: number): boolean {
    const name = this.names[at] ?? "";
    if (CONTROL_TAGS.has(name) || CONTROL_ROLES.has(this.roleOf(at))) return true;
    if (name === "A" || name === "AREA") return this.attribute(at, "href") !== undefined;
    if (name === "INPUT") return this.attribute(at, "type")?.toLowerCase() !== "hidden";
    if (name === "VIDEO" || name === "AUDIO") return this.attribute(at, "controls") !== undefined;
    return false;
  }

  private mark(): void {
    const listeners = new Set(this.document.nodes?.isClickable?.index);
    const hand: boolean[] = [];
    // An element with no box of its own (`display: contents`) hands its listener to what it holds.
    const handed: boolean[] = [];
    this.names.forEach((_, at) => {
      const up = this.parentOf(at);
      const placed = this.boxes.has(at);
      const listens = listeners.has(at) || (handed[up] ?? false);
      hand[at] = placed ? this.showsHand(at) : (hand[up] ?? false);
      handed[at] = !placed && listens;
      if (!placed || !this.mayMark(at)) return;
      const summary = this.names[at] === "SUMMARY";
      if (summary || (hand[at] && !hand[up])) this.marks[at] = "hand";
      else if (listens && this.takesPointer(at)) this.marks[at] = "listens";
    });
    // Innermost first: what is inside an element is settled before the element itself.
    for (let at = this.names.length - 1; at >= 0; at -= 1) {
      if (this.marks[at] === undefined) continue;
      if (
        this.wraps(at) ||
        this.pressedByControl(at) ||
        (this.marks[at] === "listens" && this.watches(at))
      )
        this.marks[at] = undefined;
    }
  }

  private showsHand(at: number): boolean {
    return (
      /(^|[\s,])pointer$/.test(this.style(at, "cursor")) &&
      this.takesPointer(at) &&
      this.style(at, "visibility") !== "hidden"
    );
  }

  private mayMark(at: number): boolean {
    const name = this.names[at] ?? "";
    if (NEVER_ROWS.has(name) || name.startsWith("::") || this.roleOf(at) === "main") return false;
    if (name === "#DOCUMENT" || this.editable[at] !== undefined) return false;
    if (name === "LABEL" && this.fieldTakes(at)) return false;
    return !this.fillsPage(at) && this.shows(at);
  }

  /** Whether anything of an element is drawn: itself, or a part that reaches out of it. */
  private shows(at: number): boolean {
    return this.drawn(at) || (this.inside[at] ?? []).some((child) => this.shows(child));
  }

  /** Whether an element covers most of the page, or the whole of its window, as an app's root or a backdrop does. */
  private fillsPage(at: number): boolean {
    const { width, height } = this.boxes.get(at) ?? { width: 0, height: 0 };
    const { contentWidth = 0, contentHeight = 0 } = this.document;
    const page = Math.max(contentWidth * contentHeight, this.window.width * this.window.height);
    return (
      width * height > page / 2 ||
      (width >= this.window.width * 0.9 && height >= this.window.height * 0.9)
    );
  }

  /** Whether a label's own field is there to be clicked, which then says all the label does. */
  private fieldTakes(label: number): boolean {
    const named = this.attribute(label, "for");
    const fields = named
      ? this.names.flatMap((_, at) => (this.attribute(at, "id") === named ? [at] : []))
      : this.within(label).filter((at) =>
          /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(this.names[at] ?? ""),
        );
    const [field] = fields;
    if (field === undefined || !this.control(field)) return false;
    const { width, height } = this.boxes.get(field) ?? { width: 0, height: 0 };
    return (
      width > 1 &&
      height > 1 &&
      this.takesPointer(field) &&
      this.style(field, "visibility") !== "hidden"
    );
  }

  /** Everything inside an element, in the page's order. */
  private within(at: number): number[] {
    const found: number[] = [];
    const next = [...this.childrenOf(at)].reverse();
    for (let part = next.pop(); part !== undefined; part = next.pop()) {
      found.push(part);
      for (const child of [...this.childrenOf(part)].reverse()) next.push(child);
    }
    return found;
  }

  /** Whether an element shows nothing but one control or row, drawn as large as itself. */
  private wraps(at: number): boolean {
    const outer = this.boxes.get(at);
    let only = at;
    for (;;) {
      const shown = (this.inside[only] ?? []).filter((child) => this.shows(child));
      const [next] = shown;
      if (next === undefined || shown.length > 1 || !outer) return false;
      if (this.pressed(next)) {
        const inner = this.boxes.get(next);
        return inner !== undefined && this.drawn(next) && reachesEdges(inner, outer);
      }
      only = next;
    }
  }

  /** Whether an element stands in the middle of a control, where a click on that control presses it. */
  private pressedByControl(at: number): boolean {
    let up = this.parentOf(at);
    while (up >= 0 && !this.control(up)) up = this.parentOf(up);
    const outer = this.boxes.get(up);
    const inner = this.boxes.get(at);
    if (!outer || !inner) return false;
    const x = outer.x + outer.width / 2;
    const y = outer.y + outer.height / 2;
    return (
      x >= inner.x && x <= inner.x + inner.width && y >= inner.y && y <= inner.y + inner.height
    );
  }

  /** Whether an element that only listens stands around several things, rather than being one row. */
  private watches(at: number): boolean {
    const parts = [at, ...this.within(at)];
    if (parts.some((part) => this.group(part))) return true;
    if (ITEM_TAGS.has(this.names[at] ?? "") || ITEM_ROLES.has(this.roleOf(at))) return false;
    const blocks = new Map<number, { top: number; bottom: number }>();
    for (const part of parts) {
      if (!this.isText(part) || !this.words(part) || !this.drawn(part)) continue;
      const box = this.boxes.get(part);
      if (!box) continue;
      let block = this.parentOf(part);
      while (block !== at && /^(|inline|contents)$/.test(this.style(block, "display")))
        block = this.parentOf(block);
      const held = blocks.get(block);
      blocks.set(block, {
        top: Math.min(box.y, held?.top ?? box.y),
        bottom: Math.max(box.y + box.height, held?.bottom ?? box.y),
      });
    }
    return stacked([...blocks.values()]) > 1;
  }

  private group(at: number): boolean {
    return GROUP_TAGS.has(this.names[at] ?? "") || GROUP_ROLES.has(this.roleOf(at));
  }
}

function reachesEdges(inner: Box, outer: Box): boolean {
  return (
    inner.x - outer.x <= WRAPPER_EDGE &&
    inner.y - outer.y <= WRAPPER_EDGE &&
    outer.x + outer.width - (inner.x + inner.width) <= WRAPPER_EDGE &&
    outer.y + outer.height - (inner.y + inner.height) <= WRAPPER_EDGE
  );
}

/** How many lines blocks make one under another; blocks side by side are one line. */
function stacked(blocks: { top: number; bottom: number }[]): number {
  let lines = 0;
  let bottom = Number.NEGATIVE_INFINITY;
  for (const block of blocks.sort((a, b) => a.top - b.top)) {
    if (block.top >= bottom) lines += 1;
    bottom = Math.max(bottom, block.bottom);
  }
  return lines;
}

function documentsOf(snapshot: PageSnapshot, window: PageSize): ClickableDocument[] {
  const strings = snapshot.strings ?? [];
  return (snapshot.documents ?? []).map((each) => new ClickableDocument(each, strings, window));
}

/**
 * Say of each node whether its page makes it clickable
 * (`BrowserNode.clickable`). The tree has no node for some of those, such as
 * a `span` that only shows the hand; one that holds words the tree reads
 * gets a node around them (`BrowserNode.added`). One that holds none gets
 * nothing: behind an open dialog the tree drops the whole page, which only
 * the snapshot still tells.
 */
export function applyClickable(
  nodes: readonly BrowserNode[],
  snapshot: PageSnapshot,
  window: PageSize,
): BrowserNode[] {
  const marks = new Map<number, Clickable>();
  const missing: { target: number; kind: Clickable; holds: Set<number> }[] = [];
  const inTree = new Set(nodes.map((node) => node.target));
  for (const page of documentsOf(snapshot, window)) {
    page.marks.forEach((kind, at) => {
      const target = page.ids[at];
      if (!kind || target === undefined || !page.reads(at)) return;
      if (inTree.has(target)) marks.set(target, kind);
      else missing.push({ target, kind, holds: new Set(topmost(page, at, inTree)) });
    });
  }
  if (marks.size === 0 && missing.length === 0) return [...nodes];
  const read: BrowserNode[] = nodes.map((node) => {
    const kind = node.target === undefined ? undefined : marks.get(node.target);
    return kind ? { ...node, clickable: kind } : node;
  });
  for (const { target, kind, holds } of missing) addAround(read, target, kind, holds);
  return read;
}

/** The outermost elements inside one that the tree has a node for. */
function topmost(
  page: ClickableDocument,
  at: number,
  inTree: ReadonlySet<number | undefined>,
): number[] {
  return page.childrenOf(at).flatMap((child) => {
    const target = page.ids[child];
    return target !== undefined && inTree.has(target) ? [target] : topmost(page, child, inTree);
  });
}

/** Put a node for an element the tree leaves out between what it holds and what holds it. */
function addAround(
  nodes: BrowserNode[],
  target: number,
  clickable: Clickable,
  holds: ReadonlySet<number>,
): void {
  const held = nodes.filter((node) => node.target !== undefined && holds.has(node.target));
  const [first] = held;
  if (!first) return;
  const ids = new Set(held.map((node) => node.id));
  const at = nodes.findIndex((node) => node.childIds.includes(first.id));
  const parent = nodes[at];
  if (!parent) return;
  const childIds = parent.childIds.filter((id) => ids.has(id));
  const id = `${first.id}:row${target}`;
  const added: BrowserNode = {
    id,
    role: "generic",
    name: "",
    ignored: false,
    childIds,
    target,
    properties: {},
    clickable,
    added: true,
  };
  nodes[at] = {
    ...parent,
    childIds: parent.childIds.flatMap((child) =>
      child === first.id ? [id] : ids.has(child) ? [] : [child],
    ),
  };
  nodes.splice(nodes.indexOf(first), 0, added);
}

/** Where a row may be clicked, as one snapshot of its document has it. */
export type RowReading = {
  /** The browser's numbers of the row's own pieces of text, in reading order. */
  text: number[];
  /**
   * Whether a click that lands on an element reaches the row and nothing
   * else: up from the element to the row stands no control, no frame, no
   * other row and no editable part.
   */
  lands: (hit: number) => boolean;
};

/**
 * One element as a click must find it, by the browser's own number for it;
 * nothing once the snapshot no longer holds it. A piece of text takes no
 * click itself: the element that shows it does.
 */
export function rowReading(
  snapshot: PageSnapshot,
  window: PageSize,
  target: number,
): RowReading | undefined {
  for (const page of documentsOf(snapshot, window)) {
    const at = page.ids.indexOf(target);
    if (at < 0) continue;
    let row = page.isText(at) ? page.parentOf(at) : at;
    if (page.isText(at)) while (row >= 0 && !page.takesPointer(row)) row = page.parentOf(row);
    return {
      text: page.ownText(at).flatMap((each) => page.ids[each] ?? []),
      lands: (hit) => {
        for (let up = page.ids.indexOf(hit); up >= 0; up = page.parentOf(up)) {
          if (up === row) return true;
          if (page.pressed(up)) return false;
        }
        return false;
      },
    };
  }
  return undefined;
}

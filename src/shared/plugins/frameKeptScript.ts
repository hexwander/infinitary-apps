/**
 * Trusted bridge code that keeps words typed on a card whose next version has
 * no field for them (outside request #3711; docs/card-authoring.md, "Words a
 * revision has no field for"), spliced into `FRAME_FORM_SCRIPT`, whose helpers
 * and `form` state it reads.
 *
 * A new document is filled from the draft by name. Typed words left over -
 * their question renamed, removed, turned into another kind of control or
 * never named - are drawn at the end of the body, each in a block with the
 * bridge's own Copy (./frameCopyScript.ts), and ride every later draft
 * reading, so the next version, another window and a restart show them too.
 * They are never part of a reading a button or a reply sends.
 *
 * Only a new document looks for leftovers: another window's change can answer
 * a newer version's question while the earlier body is still on screen.
 */
import { FRAME_KEPT_WORDS_ATTRIBUTE } from "./bridge";

export const FRAME_KEPT_SCRIPT = `  // A field whose words a person reads back: never a slider or a color, whose
  // value no one typed, nor a password, which no card shows.
  function holdsWords(control) {
    return takesWords(control) && control.type !== "password";
  }
  function entryWords(entry) {
    return entry && entry.changed === true && Array.isArray(entry.labels) ? entry.labels.join("") : "";
  }
  function starts(name, prefix) {
    return typeof name === "string" && name.indexOf(prefix) === 0;
  }
  function keepWords(text) {
    if (!text.trim()) return;
    var hash = 2166136261;
    for (var i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    form.kept[KEPT + (hash >>> 0).toString(36) + "-" + text.length] = text;
  }
  function wordsEntry(name, text) {
    if (!text.trim()) return { name: name, values: [], changed: false };
    var labels = [];
    for (var i = 0; i < text.length; i += ANSWER_TEXT_MAX) labels.push(text.slice(i, i + ANSWER_TEXT_MAX));
    return { name: name, values: [], labels: labels, changed: true };
  }
  function carry(entry) {
    if (entry.name.length <= NAME_MAX) form.carried[entry.name] = entry;
  }
  function unnamedFields() {
    return Array.prototype.filter.call(document.querySelectorAll("input, textarea"), function (field) {
      return !field.name && !field.hasAttribute("data-inf-write-in-field") && holdsWords(field);
    });
  }
  function noteTyped(field) {
    if (form.filling || form.applying || !field || !field.tagName) return;
    form.typed.add(field);
    questions().forEach(function (group) {
      if (writeInRows(group).some(function (row) { return form.fields.get(row) === field; })) form.wrote[TYPED + "?" + group.name] = true;
    });
  }
  // What the questions' own answers leave out of the draft, brought up to date
  // with the page: words in a field with no name (a preview that stages its
  // settings carries its own), words under a Something else row the answer
  // does not hold whole, and which answers were typed.
  function carryWords(groups, answers) {
    if (Object.keys(form.staged).length === 0) unnamedFields().forEach(function (field, place) {
      if (form.typed.has(field)) carry(wordsEntry(TYPED + "#" + place, field.value));
    });
    groups.forEach(function (group, index) {
      if (group.staged) return;
      var left = "";
      writeInRows(group).forEach(function (row) {
        var field = form.fields.get(row);
        var text = field ? field.value.trim() : "";
        if (!left && text !== writtenOf(row)) left = text;
      });
      var name = TYPED + "?" + group.name;
      if (left) form.wrote[name] = true;
      if (form.wrote[name]) carry(wordsEntry(name, left));
      var answer = answers[index];
      var mark = TYPED_QUESTION + group.name;
      var typed = answer.changed && group.controls.some(holdsWords) && answer.values.join("") !== "";
      if (typed || form.carried[mark]) carry({ name: mark, values: [], changed: typed });
    });
  }
  function keptEntries() {
    var kept = Object.keys(form.kept).map(function (name) { return wordsEntry(name, form.kept[name]); });
    return kept.concat(Object.keys(form.carried).map(function (name) { return form.carried[name]; }));
  }
  function takeKept(answers) {
    answers.forEach(function (entry) {
      if (!entry) return;
      if (starts(entry.name, KEPT)) {
        var text = entryWords(entry);
        if (text) form.kept[entry.name] = text;
      } else if (starts(entry.name, SENT) || starts(entry.name, TYPED_QUESTION) || (starts(entry.name, TYPED) && !form.wrote[entry.name])) form.carried[entry.name] = entry;
    });
  }
  function wasTyped(name) {
    var mark = form.carried[TYPED_QUESTION + name];
    return Boolean(mark && mark.changed);
  }
  // Typed words never go where the person cannot see them: a field of their
  // question's name that is hidden now would send them unseen.
  function hidesWords(group) {
    return wasTyped(group.name) && !group.controls.some(function (control) { return kindOf(control) !== "hidden"; });
  }
  function heldIn(group, text) {
    if (!group || group.staged) return false;
    return group.controls.some(function (control) { return holdsWords(control) && control.value === text; })
      || writeInRows(group).some(function (row) { return typedOf(row) === text; });
  }
  // The words of a new document's draft that no field of it took.
  function keepUnheld(answers) {
    var byName = {};
    questions().forEach(function (group) { byName[group.name] = group; });
    answers.forEach(function (answer) {
      if (!answer || answer.changed !== true || answer.json || answer.skipped || !Array.isArray(answer.values)) return;
      if (typeof answer.name !== "string" || starts(answer.name, OPENED) || answer.name === LAST_QUESTION) return;
      // An option always carries a label, so a value with none was typed.
      var texts = !wasTyped(answer.name) ? [] : answer.values.map(String).filter(function (value, i) { return !answer.labels || answer.labels[i] === ""; });
      var whole = entryWords(form.carried[TYPED + "?" + answer.name]);
      if (typeof answer.written === "string" && whole.indexOf(answer.written) !== 0) texts.push(answer.written);
      var sent = form.carried[SENT + answer.name];
      texts.forEach(function (text) {
        if (sent && Array.isArray(sent.labels) && sent.labels.indexOf(text) >= 0) return;
        if (!heldIn(byName[answer.name], text)) keepWords(text);
      });
    });
    Object.keys(form.carried).forEach(function (name) {
      if (!starts(name, TYPED)) return;
      var text = entryWords(form.carried[name]);
      var group = byName[name.slice(TYPED.length + 1)];
      // A question that still offers the row keeps to its own rules.
      if (!text || (name.charAt(TYPED.length) === "?" && group && writeInRows(group).length > 0)) return;
      keepWords(text);
      carry({ name: name, values: [], changed: false });
    });
    // Another window's draft can fill a field with words this one kept.
    Object.keys(form.kept).forEach(function (name) {
      if (!questions().some(function (group) { return heldIn(group, form.kept[name]); })) return;
      delete form.kept[name];
      carry({ name: name, values: [], changed: false });
    });
  }
  function drawKept() {
    Object.keys(form.kept).forEach(function (name) {
      if (form.keptDrawn[name]) return;
      form.keptDrawn[name] = true;
      if (!form.keptBlock) {
        form.keptBlock = document.createElement("section");
        form.keptBlock.setAttribute("data-inf-kept-words", "");
        var heading = document.createElement("p");
        heading.className = OWN + "-muted";
        heading.id = "inf-kept-words-heading";
        heading.textContent = document.documentElement.getAttribute(${JSON.stringify(FRAME_KEPT_WORDS_ATTRIBUTE)}) || "";
        form.keptBlock.setAttribute("aria-labelledby", heading.id);
        form.keptBlock.appendChild(heading);
        document.body.appendChild(form.keptBlock);
      }
      var block = document.createElement("div");
      block.setAttribute("data-inf-copy", "");
      block.setAttribute("dir", "auto");
      block.textContent = form.kept[name];
      form.keptBlock.appendChild(block);
    });
  }`;

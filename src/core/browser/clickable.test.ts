import { describe, expect, it } from "vitest";
import recorded from "../../../tests/fixtures/clickable-rows/reading.json";
import { hostNodes } from "../../../tests/helpers/typedNamesPage";
import { outlinePage, RefBook } from "./outline";

/**
 * What of a page reads as clickable (docs/task-browser.md, "What a crewmate
 * reads"). Outside issue #2065: a row a page makes clickable without a role
 * or a link had no ref, so nobody could click it. Over what the built-in
 * engine answered the host for one page (tests/fixtures/clickable-rows/
 * reading.json, which holds the page's source): its document, `body` and root
 * listen too, as a page with analytics or React does.
 */

describe("what a page makes clickable", () => {
  it("reads each such row, icon, heading and picture with a ref, and the rest of the page as before", async () => {
    const outline = outlinePage(await hostNodes(recorded), new RefBook(() => 1));
    expect(outline.text.split("\n")).toEqual([
      'heading "Flights to Oslo" (level 1)',
      'clickable "Morning $120" [g1:e1]',
      'clickable "Noon $140" [g1:e2]',
      '  button "Save noon" [g1:e3]',
      // Only a listener tells of these two; a list's item may stack its lines.
      'clickable "Evening $160" [g1:e4]',
      "list",
      '  clickable "Night $90 One stop" [g1:e5]',
      'clickable "Two flights" [g1:e6]',
      '  clickable "Second flight" [g1:e7]',
      'clickable "More flights" [g1:e8]',
      'heading "Bags" [g1:e9] (level 2)',
      'image "Map of Oslo" [g1:e10]',
      'text "Sort by"',
      'clickable "Price" [g1:e11]',
      'text "or"',
      'clickable "Time" [g1:e12]',
      'text ", then by"',
      'clickable "Price" [g1:e13]',
      // The tab's own words are in its middle, where a click on the tab presses them.
      "tablist",
      '  tab "Fares ×" [g1:e14]',
      '    clickable "×" [g1:e15]',
      'heading "About seats" (level 2)',
      '  link "seats" [g1:e16] → https://flights.example/oslo#seats',
      // A listener around several things watches them all: a part of the page, a dialog, a table.
      'heading "Notes" (level 3)',
      'text "Check in early"',
      'dialog "Cookies"',
      '  text "We use cookies"',
      '  button "Accept" [g1:e17]',
      'table "Prices"',
      "  row",
      '    text "Extra"',
      '    text "Price"',
      "  row",
      '    text "Meal"',
      '    text "$12"',
      // It shows the hand and takes no clicks.
      'text "Sold out"',
      // A label and a wrapper say only what the control in them does.
      'checkbox "Window seat" [g1:e18] (not checked)',
      'link "Bag rules" [g1:e19] → https://flights.example/oslo#rules',
      // What one writes in a row is not the row's own words.
      'clickable "Note" [g1:e20]',
      '  text "Aisle, please"',
      // One line of words that listens, over the whole window.
      'text "New fares every hour"',
    ]);
  });
});

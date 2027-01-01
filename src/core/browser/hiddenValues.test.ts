import { describe, expect, it } from "vitest";
import { HEX_DIGITS, madeUpKeys } from "../../../tests/helpers/madeUpKeys";
import { KEY_HIDDEN } from "../keyFormats";
import { HiddenValues } from "./hiddenValues";

/** The values a browser remembers hiding (docs/task-browser.md, "A signed-in page"), on made-up ones only. */

const draw = madeUpKeys(3_882);
const VALUE = draw(24);
const UUID = [8, 4, 4, 4, 12].map((length) => draw(length, HEX_DIGITS)).join("-");

function knowing(...values: string[]): HiddenValues {
  const known = new HiddenValues();
  for (const value of values) known.note(value);
  return known;
}

describe("the values a browser remembers hiding", () => {
  it("hides one wherever it stands whole, in any case, and keeps the rest", () => {
    const known = knowing(VALUE, UUID);
    expect(known.hide(`Copied ${VALUE}, then "${UUID.toUpperCase()}".`)).toBe(
      `Copied ${KEY_HIDDEN}, then "${KEY_HIDDEN}".`,
    );
    expect(known.hideAddress(`https://a.example/v1-${VALUE}.json?id=${UUID}`)).toBe(
      `https://a.example/v1-${KEY_HIDDEN}.json?id=${KEY_HIDDEN}`,
    );
  });

  it("leaves a longer word that only holds one, and a value too short to tell from a number", () => {
    const known = knowing(VALUE, "12345");
    for (const text of [`${VALUE}x`, `x${VALUE}`, "Order 12345", "https://a.example/12345"])
      expect(known.hideAddress(text)).toBe(text);
  });

  it("hides one an address writes escaped, however many times, and keeps the rest as written", () => {
    const known = knowing(UUID);
    const once = UUID.replaceAll("-", "%2D");
    const twice = once.replaceAll("%", "%25");
    for (const written of [once, twice, encodeURIComponent(twice)])
      expect(known.hideAddress(`https://a.example/a%20b/${written}/c%2Fd`)).toBe(
        `https://a.example/a%20b/${KEY_HIDDEN}/c%2Fd`,
      );
  });

  it("prefers the longest value that starts at a place", () => {
    const known = knowing(VALUE, `${VALUE}-${UUID}`);
    expect(known.hide(`${VALUE}-${UUID} ${VALUE}`)).toBe(`${KEY_HIDDEN} ${KEY_HIDDEN}`);
  });

  it("keeps no value it can give back", () => {
    const known = knowing(VALUE);
    const held = Object.values(known)
      .flatMap((part) => (part instanceof Map ? [...part.keys()] : [part]))
      .map(String)
      .join(" ");
    expect(held.toLowerCase()).not.toContain(VALUE.toLowerCase());
  });

  it("forgets its oldest value past the count it keeps, and one seen again is not the oldest", () => {
    const known = knowing("first-value", "second-value");
    known.note("first-value");
    for (let n = 1; n < 20_000; n += 1) known.note(`value-${100_000 + n}`);
    expect(known.hide("first-value second-value value-119999")).toBe(
      `${KEY_HIDDEN} second-value ${KEY_HIDDEN}`,
    );
  });
});

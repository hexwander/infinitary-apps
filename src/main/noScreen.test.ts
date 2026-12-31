import { expect, it } from "vitest";
import { NO_SCREEN_WORDS, unknownWord } from "./noScreen";

// The ask: "On a computer with no screen, a word infinitary does not know lists its commands".
it("reads an unknown word, and neither a plain start nor a link to open", () => {
  expect(unknownWord(["tailscael", "on"])).toBe("tailscael");
  expect(unknownWord(["infinitary://join?x=1"])).toBeNull();
  expect(unknownWord([])).toBeNull();
  expect(unknownWord(null)).toBeNull();
});

it("names the command that lists the others when the window cannot open", () => {
  expect(NO_SCREEN_WORDS().at(-1)).toBe("  infinitary help");
});

import * as m from "@shared/i18n/messages.generated";
import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { fakeBridge } from "./bridge";
import { freshHome, subscribed } from "./freshHome";
import { openSize, openWindow } from "./window";

/**
 * A window its first mate's computer refuses, since this one was added to
 * run work only (docs/view.md, "A computer that cannot control"; outside
 * request #3018: its person never learned that its work had not started). It
 * has no input to carry the notice of a window that controls, so the notice
 * stands at its foot, over Take over when both apply.
 */

const draws = (element: HTMLElement | null | undefined) =>
  element?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ?? false;

test("a window refused control says why its work cannot run, clear of its Take over", async () => {
  const bridge = fakeBridge(subscribed(freshHome()));
  let tried = 0;
  bridge.answer("inf:devices:set-up-work", () => {
    tried++;
    return { ok: true };
  });
  bridge.answer("inf:devices:this-mac", {
    role: "view",
    name: "MacBook Pro",
    address: "192.168.1.20",
    joinedAt: 1,
    contact: "lost",
    readOnly: null,
    heardAt: null,
    caughtUp: 0,
    runsWork: true,
    controlOff: true,
    workSetup: { state: "blocked", reason: "background-off" },
    takeOver: { copyAt: 1_700_000_000_000, goodbye: null, copies: [], ready: true, asked: null },
  });
  await openSize();
  await openWindow(bridge);

  const notice = () => document.querySelector<HTMLElement>("[data-work-setup-notice]");
  await expect.poll(() => draws(notice())).toBe(true);
  expect(notice()?.textContent).toContain(m.viewWorkBackgroundOff({ home: "MacBook Pro" }));
  const offer = document.querySelector<HTMLElement>("[data-control-off-take-over]");
  expect(draws(offer)).toBe(true);
  expect(notice()?.getBoundingClientRect().bottom).toBeLessThan(
    offer?.getBoundingClientRect().top ?? 0,
  );

  const tryAgain = [...(notice()?.querySelectorAll<HTMLElement>("button") ?? [])].find((button) =>
    button.textContent?.startsWith(m.viewWorkTryAgain()),
  );
  tryAgain?.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => tried).toBe(1);
});

// INF-24173, from outside issue 2774: after a first mate moved away, "the person is told" which file
// keeps its old record in place, in a window that has an input and in one that has none.
test.each([false, true])(
  "a window says which file a moved first mate left in place until Try again sets it aside, control off: %s",
  async (controlOff) => {
    const path = "C:\\Users\\sam\\AppData\\Roaming\\Infinitary\\firstmate.db";
    const bridge = fakeBridge(subscribed(freshHome()));
    const mac = {
      role: "view" as const,
      name: "MacBook Pro",
      address: "192.168.1.20",
      joinedAt: 1,
      contact: controlOff ? ("lost" as const) : ("in-reach" as const),
      readOnly: null,
      heardAt: 1,
      caughtUp: 0,
      runsWork: true,
      ...(controlOff ? { controlOff: true as const } : {}),
    };
    let tried = 0;
    bridge.answer("inf:devices:set-record-aside", () => {
      tried++;
      bridge.push("inf:devices:this-mac", mac);
      return { ok: true };
    });
    bridge.answer("inf:devices:this-mac", { ...mac, recordLeft: { path } });
    await openSize();
    await openWindow(bridge);

    const notice = () => document.querySelector<HTMLElement>("[data-record-left-notice]");
    await expect.poll(() => draws(notice())).toBe(true);
    expect(notice()?.textContent).toContain(path);
    notice()?.querySelector<HTMLElement>("button")?.focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => notice()).toBeNull();
    expect(tried).toBe(1);
  },
);

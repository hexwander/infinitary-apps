import type { PlacementRequirements } from "@shared/placement";
import type { WorkShape } from "@shared/routingPolicy";
import { CLOUD } from "@shared/runsIn";
import { expect, it } from "vitest";
import {
  CRITICAL,
  facts,
  fresh,
  ledger,
  macMini,
  opus,
  pickWorld,
  reading,
} from "../../../tests/helpers/automaticPlacementWorld";
import {
  orderPolicyOnlyRoute,
  preparePolicyOnlyRoute,
} from "../../../tests/helpers/policyOnlyRouting";
import type { RoutePreview, Router } from "../routing/router";
import { seedTask } from "../tasks/seedTask";
import type { CloudOffer } from "./cloudOffer";
import { computerChooser } from "./computerChoice";

// Formal verification (bounded check), intent: the approved plan for Automatic with a cloud sandbox.
// Rules: 1. Work goes to a sandbox "only where a direction of yours says so"; a busy computer alone
// never sends it there. 2. A place used last, or only when another is busy, gets work only then
// (outside issue #3586). 3. "A system or chip the task only inherited does not rule the sandbox out;
// one the task or project declared does. A task built on another task is not picked." 4. "A pick
// never changes the task's model." 5. Without the yes, the task starts on a computer, or waits for
// one, and the person is asked. 6. A started task is never moved into a sandbox.
// Bound: every mix of the values below for one task between this computer, a Mac mini and one
// sandbox, through the real comparison and the chat question's reading. The oracle is the rules'
// own words on those values. Not reached: what a real model answers, and the start itself
// (cloudAutomatic.bounded.test.ts).

const TO_CLOUD = "Code-only work runs in a cloud sandbox.";
const OFFERS = [undefined, "ask", "room"] as const satisfies readonly (CloudOffer | undefined)[];
const SAYS = ["use", "last", "aftermini", "none"] as const;
const CAN = ["yes", "no", "unsure"] as const;
const FREE = [true, false] as const;
const WORK: Record<
  string,
  { fits: boolean; shape?: Partial<WorkShape>; project?: PlacementRequirements }
> = {
  plain: { fits: true },
  "declares Linux": { fits: true, project: { systems: ["linux", "macos"] } },
  "declares macOS": { fits: false, project: { systems: ["macos"] } },
  "declares Apple silicon": {
    fits: false,
    shape: { placement_requirements: { chips: ["arm64"] } },
  },
  "declares a program": { fits: false, shape: { placement_requirements: { tools: ["docker"] } } },
  "is a review": { fits: false, shape: { kind: "review" } },
  "is built on another task": {
    fits: false,
    shape: { built_on: { task: "t0", branch: "inf/t0", head: "a".repeat(40) } },
  },
};
/** Which computer serves the better model: neither, or the Mac mini. */
const BETTER = [false, true] as const;

const idle = reading(1);
if (idle.status !== "sampled") throw new Error("The captured reading is missing.");
const ROOM = fresh(idle.memory, idle.cpu);
const answered = (value: string) => ({ outcome: "answered" as const, value, version: "cc-x" });

it("sends a new task to a cloud sandbox exactly where a direction does, it fits, it is allowed and its turn has come", async () => {
  const seen = { cases: 0, cloud: 0, asked: 0 };
  for (const offer of OFFERS)
    for (const says of SAYS)
      for (const can of CAN)
        for (const hereFree of FREE)
          for (const miniFree of FREE)
            for (const better of BETTER)
              for (const [name, { fits, shape, project }] of Object.entries(WORK)) {
                const about = JSON.stringify({
                  offer,
                  says,
                  can,
                  hereFree,
                  miniFree,
                  better,
                  name,
                });
                const wanted: (string | undefined)[] = [];
                const { placementRequirements: _held, ...undeclared } = ledger;
                const repo = {
                  ...undeclared,
                  ...(project ? { placementRequirements: project } : {}),
                };
                const there: RoutePreview = {
                  ...opus,
                  result: {
                    ...opus.result,
                    choice: { provider: "anthropic-claude", id: "claude-fable-5-2" },
                  },
                };
                const w = pickWorld(
                  computerChooser(
                    {
                      allowsUse: () => true,
                      active: () => ({ native: false }),
                      decide: async (_caller, _state, questions) =>
                        Object.fromEntries(
                          Object.keys(questions).map((id) => [
                            id,
                            answered(
                              id === "cansandbox"
                                ? can
                                : id === "dirsandbox"
                                  ? says
                                  : id.startsWith("can")
                                    ? "yes"
                                    : id === "because"
                                      ? "directiona"
                                      : id === "when"
                                        ? "neither"
                                        : "none",
                            ),
                          ]),
                        ),
                    },
                    { applying: () => [{ text: TO_CLOUD }] } as never,
                  ),
                  {
                    repo: () => repo,
                    cloud: {
                      offer: () => offer,
                      wants: (_task, direction) => void wanted.push(direction),
                    },
                    localFacts: async () => ({
                      ...facts,
                      tools: { git: "available", docker: "available" },
                    }),
                    router: {
                      prepare: preparePolicyOnlyRoute,
                      inOrder: orderPolicyOnlyRoute,
                      preview: (
                        _prompt: string,
                        _shape: WorkShape,
                        prepared: { pool?: unknown },
                      ) =>
                        better ? (prepared.pool ? there : { ...opus, preferenceRank: 1 }) : opus,
                      commit: (_id: string, preview: RoutePreview) => preview.result,
                    } as unknown as Router,
                    resources: {
                      onSample: () => () => {},
                      readCurrent: async () => {},
                      readNext: async () => {},
                      snapshot: () => ({
                        computers: [
                          { computerId: null, reading: hereFree ? ROOM : CRITICAL },
                          { computerId: macMini.id, reading: miniFree ? ROOM : CRITICAL },
                        ],
                      }),
                      sampledAt: () => undefined,
                    } as never,
                  },
                );
                try {
                  const own: WorkShape = { kind: "fix", ...shape };
                  const task = seedTask(w.tasks, {
                    id: "links",
                    title: "Repair links in the docs",
                    repoId: ledger.id,
                    status: "queued",
                    shape: own,
                  });
                  const result = await w.start(task, own, repo);
                  const turn =
                    says === "use" ||
                    (says === "last" && !hereFree && !miniFree) ||
                    (says === "aftermini" && !miniFree);
                  const directed = turn && can === "yes" && fits && !better;
                  const placed = w.tasks.get("links")?.placement?.snapshot;
                  const sent = directed && offer === "room";
                  expect(placed?.computerId === CLOUD, about).toBe(sent);
                  expect(
                    result && "computerId" in result && result.computerId === CLOUD,
                    about,
                  ).toBe(sent);
                  if (sent) {
                    seen.cloud++;
                    expect(placed, about).toMatchObject({
                      model: opus.result.choice,
                      picked: { direction: "Code-only work runs in a cloud sandbox" },
                    });
                  } else {
                    const asks = directed && offer === "ask";
                    if (asks) seen.asked++;
                    expect(wanted.at(-1), about).toBe(asks ? TO_CLOUD : undefined);
                    expect(result, about).toBeDefined();
                  }
                  expect(
                    await w.placement.moveTarget(task, [{ computerId: macMini.id, roomFor: 2 }]),
                    about,
                  ).not.toMatchObject({ computerId: CLOUD });
                  seen.cases++;
                } finally {
                  w.dispose();
                  w.db.close();
                }
              }
  expect(seen).toEqual({ cases: 2016, cloud: 14, asked: 14 });
}, 120_000);

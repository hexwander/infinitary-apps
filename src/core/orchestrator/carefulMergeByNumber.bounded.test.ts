/**
 * The maintainer's choice on outside issue #3705, "Build it and close the
 * gap", the rule in docs/forge.md, "A requested merge":
 *
 * A Careful task never merges a pull request named by its number without the
 * person's click, unless live proof is accepted at that version or the person
 * waived it. Every other merge keeps the answer it had.
 *
 * A bounded check of the real merge gate and task record: every care, setting,
 * asker and way a merge names its pull request, with each state of the proof.
 */
import type { MergeReview } from "@shared/mergeReview";
import type { Rigor } from "@shared/repos";
import { expect, it } from "vitest";
import { fakeCrewmate, setup } from "../../../tests/helpers/crewHarness";
import {
  approve,
  askGap,
  head as HEAD,
  later as OTHER,
  plan,
  review,
  run,
} from "../../../tests/helpers/keyboardCloseValidation";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedDelivery } from "../../../tests/helpers/taskDelivery";
import type { TaskDelivery } from "../storage/taskRecords";
import { seedTask } from "../tasks/seedTask";
import { seedProject } from "../workspace/seedProject";
import { type MergeActor, mergeGate } from "./settleRefusals";

const waived = (until: "version" | "task", head: string, hold: "proof" | "checks" = "proof") => ({
  override: { words: "Merge it without the live proof.", holds: [hold], until, head, at: 1 },
});
/** Each state of the proof, and whether it lets a Careful task merge by number at HEAD. */
const PROOF: Record<string, [Partial<TaskDelivery>, boolean]> = {
  "nothing recorded": [{}, false],
  "planned, not run": [{ liveValidation: plan() }, false],
  "run, not read": [{ liveValidation: run(plan()) }, false],
  accepted: [{ liveValidation: review(run(plan())) }, true],
  "accepted at another version": [{ liveValidation: review(run(plan(), OTHER), OTHER) }, false],
  "a gap asked": [{ liveValidation: review(askGap(run(plan(), HEAD, true))) }, false],
  "a gap accepted": [
    { liveValidation: approve(review(askGap(run(plan(), HEAD, true))), "no-device") },
    true,
  ],
  "waived for the task": [waived("task", OTHER), true],
  "waived for this version": [waived("version", HEAD), true],
  "waived for another version": [waived("version", OTHER), false],
  "another hold waived": [waived("task", HEAD, "checks"), false],
};

const NAMED: MergeReview = {
  id: "mr36",
  kind: "github",
  host: "github.com",
  owner: "octo",
  name: "meter",
  number: 36,
  headSha: HEAD,
  base: "main",
  branch: "tmp/real-change",
  method: "squash",
  title: "fix: the meter",
  at: 1,
};
/** Each way a merge says which pull request it sends, and whether that is one named by its number. */
const MERGES = [
  { name: "a card naming a review", scope: { review: NAMED.id }, selected: false, byNumber: true },
  { name: "a kept one", scope: { review: NAMED.id, head: HEAD }, selected: false, byNumber: true },
  { name: "the card's own change", scope: { review: undefined }, selected: true, byNumber: false },
  { name: "the selected change", scope: undefined, selected: true, byNumber: true },
  { name: "the selected at a head", scope: { head: HEAD }, selected: true, byNumber: true },
  { name: "the task's own change", scope: undefined, selected: false, byNumber: false },
];

it("merges a Careful task's pull request by number only on a click, accepted proof or a waiver", () => {
  const h = setup(fakeCrewmate());
  seedProject(h.db, {
    id: "meter",
    name: "meter",
    path: scratchDir("infinitary-careful-merge-"),
    origin: "https://github.com/octo/meter.git",
    delivery: "direct-pr",
  });
  let cases = 0;
  for (const rigor of ["quick", "standard", "reviewed"] satisfies Rigor[])
    for (const [state, [delivery, passes]] of Object.entries(PROOF))
      for (const merge of MERGES) {
        const id = `meter-${cases}`;
        seedTask(h.tasks, { id, title: "Fix", status: "idle", repoId: "meter", branch: id });
        h.tasks.updateFields(id, { policies: { rigor } }, "firstmate");
        seedDelivery(h.tasks, id, {
          ...delivery,
          headSha: HEAD,
          mergeReviews: [NAMED],
          ...(merge.selected ? { checkTarget: NAMED } : {}),
        });
        const record = h.tasks.get(id);
        if (!record) throw new Error(`No task ${id}`);
        // A direction's answer at this version also merges without asking, for the app alone.
        for (const allowed of ["asks first", "merges by itself", "a direction"] as const)
          for (const actor of ["captain", "firstmate", "app"] satisfies MergeActor[]) {
            const directed = allowed === "a direction";
            const refused = mergeGate(
              {
                tasks: h.tasks,
                repos: h.repos,
                cards: h.supervisor.cards,
                taskDelivery: () => "direct-pr",
                taskAutonomy: () => allowed === "merges by itself",
                mergeDecision: () =>
                  directed
                    ? {
                        row: 1,
                        version: "merge1",
                        stateSha: "",
                        contextSha: "",
                        head: HEAD,
                        choice: "merge:d:d-meter",
                        direction: { id: "d-meter", revision: 1, words: "Merge meter fixes" },
                      }
                    : undefined,
              },
              record,
              "merge-pr",
              actor,
              undefined,
              directed ? { ...merge.scope, decision: 1 } : merge.scope,
            );
            const permitted = directed ? actor === "app" : allowed === "merges by itself";
            const held = rigor === "reviewed" && merge.byNumber && !passes;
            const at = `${rigor}, ${state}, ${merge.name}, ${allowed}, ${actor}`;
            expect(!refused, at).toBe(actor === "captain" || (permitted && !held));
            if (refused && permitted) expect(refused.text, at).toContain("live proof is not");
            cases++;
          }
      }
  expect(cases).toBe(3 * 11 * 6 * 9);
});

import { describe, expect, it, vi } from "vitest";
import {
  fakeCrewmate,
  fakeCrewTimersEachTest,
  intentOf,
  setup,
  tick,
} from "../../../tests/helpers/crewHarness";
import { NO_CLOUD_SANDBOX } from "../../../tests/helpers/noCloudSandbox";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { seedProject } from "../workspace/seedProject";
import type { CopyRun } from "../workspace/taskClone";
import { QUIET_CARD_MS } from "./crewWatch";

// INF-25173's goal: "Stopping or closing a task while its copy is being made ends the copy and
// removes the partial folder", and "While it copies, the task says so".

fakeCrewTimersEachTest();

const CAPTAIN = { actor: "captain", via: "shell", decision: null } as const;

type Step = "its clone" | "the copy into its sandbox";

/** A cloud task whose start is at `step`, copying until `finish` or the end of its run. */
async function copying(step: Step) {
  const crewmate = fakeCrewmate({ model: { provider: "openai-codex", id: "gpt-6.1-sol" } });
  let finish = () => {};
  let holds = true;
  const copy = async (at: Step, run: CopyRun | undefined) => {
    if (at !== step || !holds) return;
    await run?.during?.(
      () =>
        new Promise<void>((resolve, reject) => {
          finish = resolve;
          run.signal?.addEventListener("abort", () => reject(run.signal?.reason));
        }),
    );
  };
  const close = vi.fn(async () => {});
  const h = setup(crewmate, {
    environments: {
      ...NO_CLOUD_SANDBOX,
      refusal: async () => undefined,
      open: async ({ run }) => {
        await copy("the copy into its sandbox", run);
        return { name: "E2B", enter: "/enter", size: { cpus: 2, memoryMiB: 4096 } };
      },
      close,
    },
  });
  const made = vi.mocked(h.workspace.createTaskWorktree).getMockImplementation();
  vi.mocked(h.workspace.createTaskWorktree).mockImplementation((async (...args: unknown[]) => {
    await copy("its clone", args[6] as CopyRun);
    return made?.(args[0] as string);
  }) as never);
  seedProject(h.db, {
    id: "tides",
    name: "Tides",
    path: scratchDir("copy-run-"),
    delivery: "local-only",
  });
  h.repos.configure("tides", { runsIn: "cloud" });
  const { taskId, started } = await h.supervisor.intake.commission({
    title: "Chart the tides",
    intent: intentOf("chart the tides"),
    repoId: "tides",
  });
  const ended = started?.catch(() => undefined);
  await vi.waitFor(() => expect(h.tasks.starts.copying(taskId)).toBe(true));
  return {
    ...h,
    crewmate,
    close,
    taskId,
    ended,
    record: () => h.tasks.get(taskId),
    finish: () => finish(),
    /** Every later copy ends at once. */
    letGo: () => {
      holds = false;
    },
  };
}

describe.each<Step>(["its clone", "the copy into its sandbox"])("while %s is made", (step) => {
  it("the task reads as copying and never as quiet, and its silence counts from the copy's end", async () => {
    const h = await copying(step);
    const quiet = () =>
      h.tasks.timeline(h.taskId).filter((event) => event.text.includes("quiet")).length;
    await vi.advanceTimersByTimeAsync(2 * QUIET_CARD_MS);
    h.supervisor.watch.checkQuietTasks(Date.now());
    await tick();
    expect(quiet()).toBe(0);
    expect(h.supervisor.facts.crewStatus(h.taskId)[0]?.gate).toContain("copying its project");

    h.finish();
    await h.ended;
    expect(h.tasks.starts.copying(h.taskId)).toBe(false);
    await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(1));
    h.supervisor.watch.checkQuietTasks(Date.now());
    await tick();
    expect(quiet()).toBe(0);
  });

  it.each(["stop", "move to the backlog"] as const)(
    "a %s ends it, keeps nothing of it, and a later start copies again",
    async (how) => {
      const h = await copying(step);
      if (how === "stop") await h.supervisor.sessions.interruptCrewmate(h.taskId, "interrupt");
      else h.supervisor.hostOps.moveToBacklog(h.taskId, CAPTAIN);
      await h.ended;
      expect(h.tasks.starts.copying(h.taskId)).toBe(false);
      expect(h.record()).toMatchObject({
        status: "open",
        startPolicy: "on-request",
        backlogSince: null,
        worktreeDir: "",
      });
      expect(h.tasks.starts.stoppedByCaptain(h.record() as never)).toBe(how !== "stop");
      expect(h.sessionSpecs).toHaveLength(0);
      expect(h.close).toHaveBeenCalledWith(h.taskId);
      expect(h.workspace.removeTaskWorktree).toHaveBeenCalledTimes(step === "its clone" ? 0 : 1);

      h.letGo();
      await h.supervisor.starts.startQueuedNow(h.taskId);
      await vi.waitFor(() => expect(h.crewmate.promptCalls).toHaveLength(1));
      expect(h.record()?.status).toBe("active");
    },
  );

  it.each(["cancel", "close"] as const)("a %s ends it and keeps nothing of it", async (how) => {
    const h = await copying(step);
    if (how === "cancel") await h.supervisor.sessions.interruptCrewmate(h.taskId, "cancel");
    else
      await h.supervisor.settling.closing.closeTask(h.taskId, {
        status: "dropped",
        reason: "discarded",
        actor: "captain",
      });
    await h.ended;
    expect(h.tasks.starts.copying(h.taskId)).toBe(false);
    expect(h.record()?.status).toBe("dropped");
    expect(h.sessionSpecs).toHaveLength(0);
    expect(h.workspace.removeTaskWorktree).toHaveBeenCalledTimes(step === "its clone" ? 0 : 1);
  });
});

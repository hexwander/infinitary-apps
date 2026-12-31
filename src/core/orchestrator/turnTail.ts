import { said } from "@shared/i18n/said";
import type { ReportDeclaration } from "../tasks/taskTurns";
import { installSaid } from "../workspace/installText";
import { syncTaskClone } from "../workspace/taskClone";
import type { DependencyInstall } from "../workspace/workspaceService";
import type { CrewCore } from "./crewCore";
import type { TaskRuntime } from "./crewRuntime";
import { checkBackAskOnce } from "./jobWakes";

/**
 * The turn is over, wherever it goes idle: a build whose browser stopped
 * during it stops now (docs/task-browser.md, "Starting a page again"),
 * and a waiting client counts from here (`letGoIdleClients`).
 */
export function turnEnded(core: CrewCore, taskId: string): void {
  const task = core.tasks.get(taskId);
  if (task) task.turnEndedAt = core.now();
  core.options.browsers?.turn?.(taskId, false);
  // A clone's commits are read in the project's repository once its crewmate rests.
  void syncTaskClone(core.options.tasks.get(taskId)?.worktreeDir ?? "")
    .then((apart) => {
      if (task && apart && task.branchApartAt !== apart.tip) {
        const words = said("crewmateCloneBranchApart", { branch: apart.branch });
        core.unsaved.attempt(taskId, "branch-line", () =>
          core.options.tasks.note(taskId, words, { news: true }),
        );
      }
      if (task) task.branchApartAt = apart?.tip;
    })
    .catch((caught) =>
      console.warn(`[crew] the commits of ${taskId}'s clone did not come home:`, caught),
    );
}

/**
 * Whether the turn ends with a background job running and nothing said of when its crewmate
 * looks again (INF-1244): the ladder asks about it later (`TimedWaits.askAboutJob`), once per
 * job. A turn that hands the task to the captain or ends it leaves nothing to ask.
 */
export function leavesJobUnsaid(
  core: CrewCore,
  task: TaskRuntime,
  declared: ReportDeclaration | undefined,
): boolean {
  if (declared?.checkBack || declared?.wait || declared?.finished) return false;
  if (core.bypassesSupervision(task.id)) return false;
  const running =
    core.options.hasRunningJobs?.(task.id) === true ||
    core.starts.clientJobStart(task.id) !== undefined;
  const job = running ? core.starts.oldestJob(task.id) : undefined;
  return job !== undefined && !core.options.inbox.woken(task.id, checkBackAskOnce(job));
}

/** Puts on the timeline how the install before a crewmate's first turn went. */
export function noteInstall(core: CrewCore, taskId: string, install: DependencyInstall): void {
  if (install.outcome === "skipped" || !core.options.tasks.get(taskId)) return;
  // A failed install is news: the crewmate's first turn runs without it.
  core.unsaved.attempt(taskId, "install-line", () => {
    core.options.tasks.note(taskId, installSaid(install), {
      news: install.outcome === "failed",
      data: {
        install: install.outcome,
        ms: install.ms,
        ...(install.outcome === "failed" ? { error: install.error } : {}),
      },
    });
  });
}

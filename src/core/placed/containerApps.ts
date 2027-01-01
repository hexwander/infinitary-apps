import {
  CONTAINER_APPS_ORDER,
  CONTAINER_RUNTIMES,
  type ContainerRuntime,
  containerAppOrders,
  type GuestsToo,
  isGuest,
  type RuntimeFact,
} from "@shared/runsIn";
import { contractChange, listsChange } from "../connection/contractChanges";
import { FACT_MS } from "../environments/runtimeFacts";
import { runsInChange } from "./placedSpecs";
import type { WorkDevices } from "./workDevices";

/** A computer that says how its container apps are when asked (`container-app-states.md`). */
export const CONTAINER_APP_STATES = contractChange("container-app-states");

/** Longer than a computer gives its slowest app (`FACT_MS`), so one that hangs is still said to be stopped. */
const ANSWER_MS = FACT_MS + 5_000;

/** How each container app of this computer is now, and each virtual machine app its asker knows. */
export function containerAppsHere(
  fact: (runtime: ContainerRuntime) => Promise<RuntimeFact>,
  more: GuestsToo | undefined,
): Promise<RuntimeFact[]> {
  const asked = CONTAINER_RUNTIMES.filter((runtime) => {
    if (runtime === "lima") return more?.lima;
    return more || !isGuest(runtime);
  });
  return Promise.all(asked.map((runtime) => fact(runtime)));
}

/**
 * How the container apps of one computer are now, for a project's Runs in:
 * a null id is the home. The answer is null where that computer cannot say: out
 * of reach, from before the change, or late. Settings then marks nothing, since
 * the start asks again and refuses by itself.
 */
export async function containerAppsOf(
  deviceId: string | null,
  options: {
    /** Which virtual machine apps the asker knows. */
    more?: GuestsToo | undefined;
    fact: (runtime: ContainerRuntime) => Promise<RuntimeFact>;
    work: Pick<WorkDevices, "ask" | "inReach" | "version">;
    timeoutMs?: number;
  },
): Promise<RuntimeFact[] | null> {
  const { more, fact, work, timeoutMs = ANSWER_MS } = options;
  if (deviceId === null) return containerAppsHere(fact, more);
  if (
    !work.inReach(deviceId) ||
    !listsChange(work.version(deviceId)?.changes, CONTAINER_APP_STATES)
  )
    return null;
  const knows = (runtime: ContainerRuntime) =>
    listsChange(work.version(deviceId)?.changes, runsInChange(runtime));
  const guests: GuestsToo | undefined =
    more && knows("tart-linux")
      ? { guests: true, ...(more.lima && knows("lima") && { lima: true }) }
      : undefined;
  let limit: NodeJS.Timeout | undefined;
  const answer = await Promise.race([
    work.ask(deviceId, CONTAINER_APPS_ORDER, guests ? [guests] : []).catch(() => null),
    new Promise<null>((done) => {
      limit = setTimeout(() => done(null), timeoutMs);
    }),
  ]);
  clearTimeout(limit);
  return containerAppOrders[CONTAINER_APPS_ORDER].response.nullable().catch(null).parse(answer);
}

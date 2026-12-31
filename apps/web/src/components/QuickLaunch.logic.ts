import { scopeProjectRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import { availableScratchWorkspaceRoot } from "@t3tools/client-runtime/operations/projects";
import {
  isPickableProjectMember,
  selectGroupDefaultProject,
} from "@t3tools/client-runtime/state/project-grouping";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import type { EnvironmentPresentation } from "../state/environments";

type ProjectGroup = Pick<
  SidebarProjectSnapshot,
  "projectKey" | "memberProjectRefs" | "memberProjects" | "isScratch"
>;
type Machine = Pick<EnvironmentPresentation, "environmentId"> & {
  readonly connection: Pick<EnvironmentPresentation["connection"], "phase">;
};
type Thread = Pick<
  EnvironmentThreadShell,
  | "environmentId"
  | "projectId"
  | "runtime"
  | "worktreePath"
  | "updatedAt"
  | "latestUserMessageAt"
  | "latestRun"
  | "settledAt"
  | "archivedAt"
  | "deletedAt"
>;

function sameProject(a: ScopedProjectRef, b: ScopedProjectRef) {
  return a.environmentId === b.environmentId && a.projectId === b.projectId;
}

export function defaultQuickLaunchProject(
  groups: readonly ProjectGroup[],
  projectKey: string | null | undefined,
  current: ScopedProjectRef | null,
  recent: ScopedProjectRef | null,
  preferredEnvironmentId?: EnvironmentId | null,
): string | null | undefined {
  if (projectKey === null) return null;
  if (projectKey !== undefined) {
    const group = groups.find(
      (group) =>
        group.projectKey === projectKey ||
        group.memberProjectRefs.some((ref) => scopedProjectKey(ref) === projectKey),
    );
    return group?.isScratch ? null : group?.projectKey;
  }
  const hasEnvironment = (group: ProjectGroup | undefined): group is ProjectGroup =>
    group !== undefined &&
    !group.isScratch &&
    (preferredEnvironmentId == null ||
      group.memberProjectRefs.some((member) => member.environmentId === preferredEnvironmentId));
  const groupFor = (ref: ScopedProjectRef | null) =>
    ref
      ? groups.find((group) => group.memberProjectRefs.some((member) => sameProject(member, ref)))
      : undefined;
  if (preferredEnvironmentId != null) {
    const currentGroup = groupFor(current);
    if (hasEnvironment(currentGroup)) return currentGroup.projectKey;
    const recentGroup = groupFor(recent);
    if (hasEnvironment(recentGroup)) return recentGroup.projectKey;
    const firstOnMachine = groups.find((group) => hasEnvironment(group));
    return firstOnMachine?.projectKey ?? null;
  }
  const group = groupFor(current) ?? groupFor(recent) ?? groups[0];
  return group && !group.isScratch ? group.projectKey : null;
}

export function quickLaunchScratchMachines<
  T extends Machine & {
    readonly serverConfig: Parameters<typeof availableScratchWorkspaceRoot>[1];
  },
>(machines: readonly T[], writable: ReadonlySet<EnvironmentId>) {
  return machines
    .filter(({ connection }) => connection.phase === "connected")
    .map((machine) => ({
      machine,
      project: undefined,
      unavailable:
        writable.has(machine.environmentId) &&
        availableScratchWorkspaceRoot(machine.connection.phase, machine.serverConfig) !== null
          ? null
          : ("unavailable" as const),
    }));
}

export function defaultQuickLaunchScratchMachine(
  machines: readonly { machine: Machine; unavailable: "unavailable" | null }[],
  current: EnvironmentId | null,
  primary: EnvironmentId | null,
): EnvironmentId | null {
  const available = machines
    .filter(({ unavailable }) => unavailable === null)
    .map(({ machine }) => machine.environmentId);
  return (
    available.find((id) => id === current) ??
    available.find((id) => id === primary) ??
    available[0] ??
    null
  );
}

export function quickLaunchMachines<T extends Machine>(
  group: ProjectGroup | undefined,
  machines: readonly T[],
  preferred: ScopedProjectRef | null,
) {
  return machines.flatMap((machine) => {
    const copies =
      group?.memberProjects.filter(
        (project) =>
          project.environmentId === machine.environmentId && isPickableProjectMember(project),
      ) ?? [];
    const project =
      copies.find(
        ({ environmentId, id }) =>
          preferred?.environmentId === environmentId && preferred.projectId === id,
      ) ?? selectGroupDefaultProject(copies);
    const unavailable = machine.connection.phase !== "connected" ? "offline" : null;
    return project ? [{ machine, project, unavailable } as const] : [];
  });
}

export function defaultQuickLaunchMachine(
  group: ProjectGroup | undefined,
  machines: ReturnType<typeof quickLaunchMachines>,
  threads: readonly Thread[],
  current: ScopedProjectRef | null,
  preferredEnvironmentId?: EnvironmentId | null,
): EnvironmentId | null {
  const available = machines.filter((entry) => entry.unavailable === null);
  if (
    preferredEnvironmentId != null &&
    available.some(({ machine }) => machine.environmentId === preferredEnvironmentId)
  ) {
    return preferredEnvironmentId;
  }
  if (
    current &&
    group?.memberProjectRefs.some((member) => sameProject(member, current)) &&
    available.some(({ machine }) => machine.environmentId === current.environmentId)
  ) {
    return current.environmentId;
  }
  let mostRecent: { environmentId: EnvironmentId; at: string } | null = null;
  for (const thread of threads) {
    if (
      thread.deletedAt ||
      thread.archivedAt ||
      !group?.memberProjectRefs.some((ref) => sameProject(ref, thread)) ||
      !available.some(({ machine }) => machine.environmentId === thread.environmentId)
    )
      continue;
    const at = resolveThreadActivityTimestamp(thread);
    if (at && (mostRecent === null || at > mostRecent.at))
      mostRecent = { environmentId: thread.environmentId, at };
  }
  return mostRecent?.environmentId ?? available[0]?.machine.environmentId ?? null;
}

export function shouldShowQuickLaunchMachines(
  machines: ReturnType<typeof quickLaunchMachines>,
  totalEnvironmentCount = 1,
) {
  return totalEnvironmentCount > 1 ? machines.length > 0 : machines.length > 1;
}

export function activeQuickLaunchProjectKeys(
  groups: readonly ProjectGroup[],
  threads: readonly Thread[],
) {
  const active = new Set(
    threads
      .filter((thread) => !thread.archivedAt && !thread.deletedAt && !thread.settledAt)
      .map((thread) => scopedProjectKey(thread)),
  );
  return new Set(
    groups
      .filter((group) => group.memberProjectRefs.some((ref) => active.has(scopedProjectKey(ref))))
      .map((group) => group.projectKey),
  );
}

export function countQuickLaunchRootConflicts(
  project: EnvironmentProject,
  threads: readonly Thread[],
): number {
  const ref = scopeProjectRef(project.environmentId, project.id);
  return threads.filter(
    (thread) =>
      sameProject(ref, thread) &&
      !thread.archivedAt &&
      !thread.deletedAt &&
      thread.worktreePath === null &&
      thread.runtime?.status === "running",
  ).length;
}

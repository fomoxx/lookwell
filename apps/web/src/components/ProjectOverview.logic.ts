import { sortWorkingThreadsBySend } from "@t3tools/client-runtime/state/thread-inbox";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { movedThreadCopyKeys } from "@t3tools/client-runtime/state/threads";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
  resolveThreadListStatus,
  type ThreadListStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  resolveThreadWorkingStartedAt,
  threadRuntimeIsActive,
} from "@t3tools/client-runtime/state/models";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import {
  effectiveSnoozed,
  isThreadWokeUnseen,
  threadWokeAt,
} from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  resolveThreadActivityTimestamp,
  toSortableTimestamp,
} from "@t3tools/client-runtime/state/thread-sort";
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { isThreadHiddenByTagFilter } from "../threadRoutes";
import {
  LEGACY_PROJECT_CWD_PREFERENCE_PREFIX,
  legacyProjectCwdPreferenceKey,
} from "../uiStateStore";
import {
  groupSidebarThreadsByProject,
  isSidebarWaiting,
  orderItemsByPreferredIds,
  resolveThreadLastVisitedAt,
  sortPinnedThreadsForSidebar,
} from "./Sidebar.logic";

export type OverviewCategory =
  | "input"
  | "approval"
  | "request"
  | "limited"
  | "failed"
  | "woke"
  | "review"
  | "followup"
  | "running"
  | "idle";

function overviewCategory(input: {
  status: ThreadListStatus;
  waiting: boolean;
  running: boolean;
  woke: boolean;
  unreadCompletion: boolean;
  hasCompletedRun: boolean;
  seenFailed: boolean;
}): { readonly category: OverviewCategory; readonly seen: boolean } {
  if (!input.waiting) {
    return { category: input.running ? "running" : "idle", seen: true };
  }
  switch (input.status) {
    case "input":
    case "approval":
    case "request":
    case "limited":
    case "failed":
      return { category: input.status, seen: false };
    case "ready":
      if (input.seenFailed) return { category: "failed", seen: true };
      if (input.woke) return { category: "woke", seen: false };
      if (input.unreadCompletion) return { category: "review", seen: false };
      if (input.hasCompletedRun) return { category: "followup", seen: true };
      return { category: "review", seen: false };
    default:
      return { category: "review", seen: false };
  }
}

interface OverviewThreadActivityInput {
  threads: readonly EnvironmentThreadShell[];
  delegatedUnderParent: ReadonlySet<string>;
  localVisits: Readonly<Record<string, string>>;
  now: string;
}

function overviewThreadActivity(
  thread: EnvironmentThreadShell,
  lastVisitedAt: string | undefined,
  now: string,
  running: boolean,
) {
  const resolvedLastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, lastVisitedAt);
  const status = resolveThreadListRowStatus({
    ...thread,
    lastVisitedAt: resolvedLastVisitedAt,
  });
  const snoozed = effectiveSnoozed(thread, { now });
  const wokeAt = threadWokeAt(thread, { now });
  const woke =
    !snoozed &&
    isThreadWokeUnseen({
      wokeAt,
      settled: false,
      lastVisitedAt: resolvedLastVisitedAt,
      latestRunCompletedAt: thread.latestRun?.completedAt ?? null,
    });
  const hasCompletedRun =
    thread.latestRun?.status === "completed" &&
    thread.latestRun.completedAt != null &&
    !thread.source.latestRunBackgroundWake;
  const unreadCompletion =
    hasCompletedRun && hasUnseenCompletion({ ...thread, lastVisitedAt: resolvedLastVisitedAt });
  const seenFailed =
    status === "ready" &&
    !running &&
    resolveThreadListStatus(thread) === "failed" &&
    thread.latestRun?.status === "failed";
  const waiting =
    !snoozed && isSidebarWaiting(status, !running && (woke || hasCompletedRun || seenFailed));
  return {
    waiting,
    snoozedUntil: snoozed ? thread.snoozedUntil : null,
    wokeAt: woke ? wokeAt : null,
    ...overviewCategory({
      status,
      waiting,
      running: running && !snoozed,
      woke,
      unreadCompletion,
      hasCompletedRun,
      seenFailed,
    }),
  };
}

export function findRecentOverviewThread(
  recentThreads: readonly ScopedThreadRef[],
  hiddenKeys: ReadonlySet<string>,
  isUnavailable: (ref: ScopedThreadRef) => boolean,
) {
  return recentThreads.find(
    (ref) => !isThreadHiddenByTagFilter(ref, hiddenKeys) && !isUnavailable(ref),
  );
}

export function findLastVisitedThread(
  threads: readonly EnvironmentThreadShell[],
  localVisits: Readonly<Record<string, string>>,
  hiddenKeys: ReadonlySet<string>,
) {
  let lastVisit = Number.NEGATIVE_INFINITY;
  let lastThread: ScopedThreadRef | undefined;
  for (const thread of threads) {
    if (thread.deletedAt !== null || thread.archivedAt !== null) continue;
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    if (isThreadHiddenByTagFilter(ref, hiddenKeys)) continue;
    const visitedAt = resolveThreadLastVisitedAt(
      thread.lastVisitedAt,
      localVisits[scopedThreadKey(ref)],
    );
    const visit = toSortableTimestamp(visitedAt);
    if (visit !== null && visit > lastVisit) {
      lastVisit = visit;
      lastThread = ref;
    }
  }
  return lastThread;
}

export type ProjectOverviewData = ReturnType<typeof buildProjectOverview>;
export type OverviewEntry = ProjectOverviewData["threads"][number];

function overviewActivityTimestamp(thread: OverviewEntry["thread"]): string {
  return resolveThreadActivityTimestamp(thread) ?? thread.createdAt;
}

export function overviewRunningTimestamp(thread: OverviewEntry["thread"]): string | null {
  const startedAt = resolveThreadWorkingStartedAt(thread);
  if (startedAt !== null) return startedAt;
  const run = thread.latestRun;
  if (!run) return null;
  const pendingWork = thread.pendingBackgroundTasks.filter(
    ({ runId }) => runId === undefined || runId === run.runId,
  );
  return run.completedAt === null || backgroundWorkHoldsCompletion(pendingWork)
    ? (run.startedAt ?? run.requestedAt)
    : null;
}

export interface OverviewPageFilter {
  readonly environmentId?: EnvironmentId | null;
}

export function overviewPageRows(overview: ProjectOverviewData, filter: OverviewPageFilter = {}) {
  const machineId = filter.environmentId ?? null;
  const projects = new Map<OverviewEntry, string>();
  for (const { group, threads } of overview.tabs) {
    for (const entry of threads) projects.set(entry, group.displayName);
  }
  const waiting: Array<{ entry: OverviewEntry; project: string | undefined }> = [];
  const running: typeof waiting = [];
  const later: Array<(typeof waiting)[number] & { until: string }> = [];
  let totalCount = 0;
  for (const entry of overview.threads) {
    if (machineId !== null && entry.environmentId !== machineId) continue;
    totalCount++;
    if (entry.snoozedUntil)
      later.push({ entry, project: projects.get(entry), until: entry.snoozedUntil });
    else if (entry.waiting) waiting.push({ entry, project: projects.get(entry) });
    else if (entry.category === "running") running.push({ entry, project: projects.get(entry) });
  }

  waiting.sort(
    (left, right) =>
      Date.parse(overviewWaitingSince(right.entry)) - Date.parse(overviewWaitingSince(left.entry)),
  );
  running.sort(
    (left, right) =>
      Date.parse(overviewLastSignal(right.entry.thread)) -
      Date.parse(overviewLastSignal(left.entry.thread)),
  );

  later.sort((left, right) => Date.parse(left.until) - Date.parse(right.until));
  return { waiting, running, later, totalCount };
}

export function rememberOverviewProjectOrder(
  preferredIds: string[],
  groups: readonly SidebarProjectSnapshot[],
  visibleGroups?: ReadonlySet<string>,
): string[] {
  const legacyIds = new Map<string, string>();
  if (preferredIds.some((id) => id.startsWith(LEGACY_PROJECT_CWD_PREFERENCE_PREFIX))) {
    for (const group of groups) {
      for (const member of group.memberProjects) {
        const legacyId = legacyProjectCwdPreferenceKey(member.workspaceRoot);
        if (!legacyIds.has(legacyId)) legacyIds.set(legacyId, member.physicalProjectKey);
      }
    }
  }
  const ids = new Set(preferredIds.map((id) => legacyIds.get(id) ?? id));
  for (const group of groups) {
    if (!visibleGroups?.has(group.projectKey)) continue;
    for (const member of group.memberProjects) ids.add(member.physicalProjectKey);
  }
  const order = [...ids];
  return order.length === preferredIds.length &&
    order.every((id, index) => id === preferredIds[index])
    ? preferredIds
    : order;
}

export function buildProjectOverview(
  input: OverviewThreadActivityInput & {
    groups: readonly SidebarProjectSnapshot[];
    projectOrder: string[];
    connectedEnvironmentIds: readonly EnvironmentId[];
  },
) {
  const fallback = [
    ...pickableProjectGroups(input.groups),
    ...input.groups.filter((group) => group.archived),
  ];
  const groups = orderItemsByPreferredIds({
    items: fallback,
    preferredIds: rememberOverviewProjectOrder(input.projectOrder, fallback),
    getId: (group) => group.projectKey,
    getPreferenceIds: (group) => group.memberProjects.map((member) => member.physicalProjectKey),
  });
  const live = input.threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      thread.deletedAt === null &&
      thread.settledOverride !== "settled",
  );
  const listed = new Set(
    filterVisibleThreadListThreads(live, { delegatedUnderParent: input.delegatedUnderParent }),
  );
  const movedCopies = movedThreadCopyKeys(live);
  const visible = live.filter(
    (thread) =>
      listed.has(thread) ||
      !movedCopies.has(threadKey({ environmentId: thread.environmentId, threadId: thread.id })),
  );
  const connected = new Set(input.connectedEnvironmentIds);
  const ordered = [
    ...sortPinnedThreadsForSidebar(visible.filter((thread) => thread.pinnedAt !== null)),
    ...sortWorkingThreadsBySend(visible.filter((thread) => thread.pinnedAt === null)),
  ];
  let waitingCount = 0;
  const countsByEnvironment = new Map<EnvironmentId, { running: number; waiting: number }>();
  const entries = ordered.flatMap((thread) => {
    const isListed = listed.has(thread);
    const running =
      thread.remoteWorking === true ||
      threadRuntimeIsActive(thread.runtime) ||
      backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks);
    if (!isListed && !running) return [];
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(ref);
    const activity = overviewThreadActivity(thread, input.localVisits[key], input.now, running);
    if (!isListed && activity.waiting) return [];
    const counts = countsByEnvironment.get(thread.environmentId) ?? { running: 0, waiting: 0 };
    if (activity.waiting) {
      counts.waiting++;
      waitingCount++;
    }
    if (activity.category === "running") counts.running++;
    countsByEnvironment.set(thread.environmentId, counts);
    return [
      {
        environmentId: thread.environmentId,
        projectId: thread.projectId,
        key,
        ref,
        thread,
        offline: !connected.has(thread.environmentId),
        ...activity,
      },
    ];
  });
  const tabs = groupSidebarThreadsByProject(groups, entries, () => false).map((folder) => ({
    ...folder,
    waitingCount: folder.threads.filter((thread) => thread.waiting).length,
  }));
  const grouped = new Set(tabs.flatMap((tab) => tab.threads));
  const threads = [
    ...tabs.flatMap((tab) => tab.threads),
    ...entries.filter((entry) => !grouped.has(entry)),
  ];
  const visibleGroupKeys = new Set(tabs.map((tab) => tab.group.projectKey));
  for (const group of groups) {
    if (group.pinned && !group.archived) visibleGroupKeys.add(group.projectKey);
  }
  return {
    groups,
    tabs,
    threads,
    visibleGroupKeys,
    waitingCount,
    countsByEnvironment,
  };
}

export const OVERVIEW_QUIET_AFTER_MS = 15 * 60_000;

export function overviewWaitingSince(entry: OverviewEntry): string {
  if (entry.wokeAt) return entry.wokeAt;
  const { thread } = entry;
  const request = thread.source.pendingRuntimeRequest;
  switch (entry.category) {
    case "input":
    case "approval":
      return request
        ? DateTime.formatIso(request.createdAt)
        : (thread.pendingUserInputAt ?? overviewActivityTimestamp(thread));
    case "review":
    case "followup":
    case "failed":
    case "limited":
      return thread.latestRun?.completedAt ?? overviewActivityTimestamp(thread);
    default:
      return overviewActivityTimestamp(thread);
  }
}

/** Latest sign of life while running; the shell has no per-event clock, so this is a lower bound. */
export function overviewLastSignal(thread: OverviewEntry["thread"]): string {
  const message = thread.source.latestVisibleMessage;
  let latest = thread.updatedAt;
  for (const candidate of [
    message ? DateTime.formatIso(message.updatedAt) : null,
    overviewRunningTimestamp(thread),
  ]) {
    if (candidate && (Date.parse(candidate) || 0) > (Date.parse(latest) || 0)) latest = candidate;
  }
  return latest;
}

export function overviewDeckStats(rows: ReturnType<typeof overviewPageRows>, now: number) {
  const elapsed = (iso: string | null) => overviewElapsedMs(iso, now);
  const waits = rows.waiting.map(({ entry }) => elapsed(overviewWaitingSince(entry)));
  const runs = rows.running.map(({ entry }) =>
    elapsed(overviewRunningTimestamp(entry.thread) ?? overviewActivityTimestamp(entry.thread)),
  );
  return {
    longestWaitMs: waits.length > 0 ? Math.max(...waits) : null,
    averageWaitMs:
      waits.length > 0 ? waits.reduce((sum, value) => sum + value, 0) / waits.length : null,
    longestRunMs: runs.length > 0 ? Math.max(...runs) : null,
  };
}

export function overviewElapsedMs(since: string | null, now: number): number {
  const at = since ? Date.parse(since) : Number.NaN;
  return Number.isFinite(at) ? Math.max(0, now - at) : 0;
}

export type OverviewPeriod = 1 | 7 | 30;
export type OverviewDimension = "project" | "model" | "machine";
export type OverviewRows = ReturnType<typeof overviewPageRows>;

export function overviewWaitKind(entry: OverviewEntry) {
  switch (entry.category) {
    case "input":
    case "request":
      return "reply";
    case "approval":
      return "approval";
    case "limited":
    case "failed":
      return "error";
    default:
      return "review";
  }
}

export function overviewWaitAge(entry: OverviewEntry, now: number) {
  const minutes = overviewElapsedMs(overviewWaitingSince(entry), now) / 60_000;
  return minutes < 15 ? "recent" : minutes < 60 ? "hour" : minutes < 1440 ? "day" : "older";
}

export type OverviewWaitFilter = ReturnType<typeof overviewWaitKind | typeof overviewWaitAge>;

// Keep hourly charts on the same rolling window without requesting usage on every minute tick.
export function overviewHourlyEnd(now: number) {
  const step = 5 * 60_000;
  return (Math.floor(now / step) + 1) * step;
}

export function overviewActivity(input: {
  threads: readonly EnvironmentThreadShell[];
  delegatedUnderParent: ReadonlySet<string>;
  environmentId: EnvironmentId | null;
  now: number;
  period: OverviewPeriod;
}) {
  const today = new Date(input.now);
  const hourly = input.period === 1;
  // The clock is rounded down to the minute. Include results received during that minute.
  const end = hourly ? overviewHourlyEnd(input.now) : input.now + 60_000;
  const points = Array.from({ length: hourly ? 24 : input.period }, (_, i) => ({
    start: hourly
      ? end - (24 - i) * 3_600_000
      : new Date(
          today.getFullYear(),
          today.getMonth(),
          today.getDate() + i + 1 - input.period,
        ).getTime(),
    created: 0,
    completed: 0,
    failed: 0,
  }));
  const bucket = (at: string) => {
    const time = Date.parse(at);
    if (time >= end || time < points[0]!.start) return undefined;
    return points.findLast((point) => point.start <= time);
  };
  const listed = filterVisibleThreadListThreads(
    input.threads.filter((thread) => thread.deletedAt === null),
    { delegatedUnderParent: input.delegatedUnderParent },
  );
  const completed: EnvironmentThreadShell[] = [];
  for (const thread of listed) {
    if (input.environmentId !== null && thread.environmentId !== input.environmentId) continue;
    const created = bucket(thread.createdAt);
    if (created) created.created++;
    const run = thread.latestRun;
    if (
      !run?.completedAt ||
      (run.status !== "completed" && run.status !== "failed") ||
      thread.source.latestRunBackgroundWake ||
      thread.remoteWorking ||
      threadRuntimeIsActive(thread.runtime) ||
      backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks)
    )
      continue;
    const point = bucket(run.completedAt);
    if (!point) continue;
    point[run.status]++;
    if (run.status === "completed") completed.push(thread);
  }
  return { points, completed };
}

export function overviewBreakdown(
  rows: Pick<OverviewRows, "waiting" | "running">,
  completed: readonly EnvironmentThreadShell[],
  groups: readonly SidebarProjectSnapshot[],
  machines: ReadonlyMap<EnvironmentId, string>,
  dimension: OverviewDimension,
) {
  const projectKeys = new Map<string, SidebarProjectSnapshot>();
  if (dimension === "project") {
    for (const group of groups) {
      for (const ref of group.memberProjectRefs) {
        projectKeys.set(`${ref.environmentId}:${ref.projectId}`, group);
      }
    }
  }
  const totals = new Map<
    string,
    { key: string; name: string; waiting: number; running: number; completed: number }
  >();
  function add(thread: EnvironmentThreadShell, metric: "waiting" | "running" | "completed") {
    const id = thread.environmentId;
    const project =
      dimension === "project" ? projectKeys.get(`${id}:${thread.projectId}`) : undefined;
    const key =
      dimension === "machine"
        ? id
        : dimension === "model"
          ? thread.modelSelection.model
          : (project?.projectKey ?? "");
    let row = totals.get(key);
    if (!row) {
      const name =
        dimension === "machine" ? (machines.get(id) ?? id) : (project?.displayName ?? key);
      row = { key, name, waiting: 0, running: 0, completed: 0 };
      totals.set(key, row);
    }
    row[metric]++;
  }
  for (const { entry } of rows.waiting) add(entry.thread, "waiting");
  for (const { entry } of rows.running) add(entry.thread, "running");
  for (const thread of completed) add(thread, "completed");
  return [...totals.values()].sort(
    (a, b) =>
      b.waiting - a.waiting ||
      b.running - a.running ||
      b.completed - a.completed ||
      a.name.localeCompare(b.name),
  );
}

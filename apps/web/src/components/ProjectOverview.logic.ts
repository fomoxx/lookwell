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
    ...overviewCategory({
      status,
      waiting,
      running,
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

export function overviewActivityTimestamp(thread: OverviewEntry["thread"]): string {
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

function waitingUrgencyTier(entry: Pick<OverviewEntry, "category" | "seen">): number {
  switch (entry.category) {
    case "approval":
    case "input":
    case "request":
      return 0;
    case "limited":
      return 1;
    case "failed":
      return entry.seen ? 3 : 1;
    case "review":
    case "woke":
      return 2;
    case "followup":
    default:
      return 4;
  }
}

export function overviewPageRows(overview: ProjectOverviewData, filter: OverviewPageFilter = {}) {
  const machineId = filter.environmentId ?? null;
  const matchesMachine = (entry: OverviewEntry) =>
    machineId === null || entry.environmentId === machineId;
  const grouped = new Set<OverviewEntry>();
  for (const tab of overview.tabs) {
    for (const entry of tab.threads) grouped.add(entry);
  }
  const waiting: Array<{ entry: OverviewEntry; project: string | undefined }> = [];
  const running: typeof waiting = [];
  const projectRows = (entries: readonly OverviewEntry[], project?: string) => {
    let runningCount = 0;
    let waitingCount = 0;
    const idle: Array<{ entry: OverviewEntry; activity: number }> = [];
    for (const entry of entries) {
      if (!matchesMachine(entry)) continue;
      if (entry.waiting) {
        waiting.push({ entry, project });
        waitingCount++;
      } else if (entry.category === "running") {
        running.push({ entry, project });
        runningCount++;
      } else {
        idle.push({ entry, activity: Date.parse(overviewActivityTimestamp(entry.thread)) || 0 });
      }
    }
    idle.sort((left, right) => right.activity - left.activity);
    return {
      entries: idle.map(({ entry }) => entry),
      running: runningCount,
      waiting: waitingCount,
    };
  };
  const projects = overview.tabs.flatMap((tab) => {
    if (
      machineId !== null &&
      !tab.group.memberProjectRefs.some((ref) => ref.environmentId === machineId) &&
      !tab.threads.some((entry) => entry.environmentId === machineId)
    ) {
      return [];
    }
    return [
      {
        group: tab.group,
        ...projectRows(tab.threads, tab.group.displayName),
      },
    ];
  });
  const ungrouped = projectRows(overview.threads.filter((entry) => !grouped.has(entry)));

  waiting.sort((left, right) => {
    const tierDiff = waitingUrgencyTier(left.entry) - waitingUrgencyTier(right.entry);
    if (tierDiff !== 0) return tierDiff;
    const leftAt = Date.parse(overviewActivityTimestamp(left.entry.thread)) || 0;
    const rightAt = Date.parse(overviewActivityTimestamp(right.entry.thread)) || 0;
    return rightAt - leftAt;
  });
  running.sort((left, right) => {
    const leftAt =
      Date.parse(
        overviewRunningTimestamp(left.entry.thread) ?? overviewActivityTimestamp(left.entry.thread),
      ) || 0;
    const rightAt =
      Date.parse(
        overviewRunningTimestamp(right.entry.thread) ??
          overviewActivityTimestamp(right.entry.thread),
      ) || 0;
    return rightAt - leftAt;
  });

  const totalCount =
    waiting.length +
    running.length +
    projects.reduce((sum, project) => sum + project.entries.length, 0) +
    ungrouped.entries.length;

  return {
    waiting,
    running,
    projects,
    ungrouped,
    totalCount,
  };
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
const OVERVIEW_EXCERPT_LIMIT = 220;

export function overviewExcerpt(thread: OverviewEntry["thread"]): string | null {
  const text = thread.source.latestVisibleMessage?.text;
  if (!text) return null;
  const plain = text
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/\*+|`+|~~|__/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return null;
  return plain.length > OVERVIEW_EXCERPT_LIMIT
    ? `${plain.slice(0, OVERVIEW_EXCERPT_LIMIT).trimEnd()}…`
    : plain;
}

export function overviewWaitingSince(entry: Pick<OverviewEntry, "category" | "thread">): string {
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

export function overviewDeckStats(
  rows: ReturnType<typeof overviewPageRows>,
  entries: readonly OverviewEntry[],
  now: number,
) {
  const elapsed = (iso: string | null) => overviewElapsedMs(iso, now);
  const waits = rows.waiting.map(({ entry }) => elapsed(overviewWaitingSince(entry)));
  const runs = rows.running.map(({ entry }) =>
    elapsed(overviewRunningTimestamp(entry.thread) ?? overviewActivityTimestamp(entry.thread)),
  );
  const today = new Date(now).toDateString();
  const finishedToday = entries.filter((entry) => {
    const completedAt = entry.thread.latestRun?.completedAt;
    return (
      entry.category !== "running" &&
      completedAt != null &&
      new Date(completedAt).toDateString() === today
    );
  }).length;
  return {
    longestWaitMs: waits.length > 0 ? Math.max(...waits) : null,
    averageWaitMs:
      waits.length > 0 ? waits.reduce((sum, value) => sum + value, 0) / waits.length : null,
    longestRunMs: runs.length > 0 ? Math.max(...runs) : null,
    finishedToday,
  };
}

export function overviewElapsedMs(since: string | null, now: number): number {
  const at = since ? Date.parse(since) : Number.NaN;
  return Number.isFinite(at) ? Math.max(0, now - at) : 0;
}

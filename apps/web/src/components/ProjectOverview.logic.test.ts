import { describe, expect, it } from "vite-plus/test";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { asLaunchingThread } from "@t3tools/client-runtime/state/thread-inbox";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { NO_HIDDEN_THREADS } from "@t3tools/client-runtime/state/threads";

import { buildSidebarProjectSnapshots } from "../sidebarProjectGrouping";
import { makeThreadFixture } from "../test-fixtures";
import {
  legacyProjectCwdPreferenceKey,
  parsePersistedState,
  reorderProjects,
} from "../uiStateStore";
import {
  buildProjectOverview,
  findLastVisitedThread,
  findRecentOverviewThread,
  overviewActivity,
  overviewBreakdown,
  overviewWaitKind,
  overviewPageRows,
  overviewRhythm,
  overviewRunningTimestamp,
  rememberOverviewProjectOrder,
} from "./ProjectOverview.logic";

describe("project overview", () => {
  it("keeps the sidebar's project and thread order across environments and omits moved-only tabs", () => {
    const primary = EnvironmentId.make("primary");
    const remote = EnvironmentId.make("remote");
    const offline = EnvironmentId.make("offline");
    const now = "2026-11-01T12:00:00.000Z";
    const project = (name: string, environmentId = primary) => ({
      id: ProjectId.make(name),
      title: name,
      workspaceRoot: `/repos/${name}`,
      repositoryIdentity: null,
      defaultModelSelection: null,
      createdAt: now,
      updatedAt: now,
      scripts: [],
      environmentId,
    });
    const alpha = project("alpha");
    const beta = project("beta", remote);
    const gamma = project("gamma", offline);
    const moved = project("moved");
    const thread = (
      owner: ReturnType<typeof project>,
      id: string,
      overrides: Parameters<typeof makeThreadFixture>[0] = {},
    ) =>
      makeThreadFixture({
        environmentId: owner.environmentId,
        projectId: owner.id,
        id: ThreadId.make(id),
        hasPendingApprovals: true,
        ...overrides,
      });
    const activity = {
      threads: [
        thread(alpha, "active"),
        thread(alpha, "pinned", { pinnedAt: now }),
        asLaunchingThread(thread(alpha, "running", { hasPendingApprovals: false })),
        thread(alpha, "idle", { hasPendingApprovals: false }),
        thread(alpha, "newer-idle", { hasPendingApprovals: false, updatedAt: now }),
        thread(beta, "parent", {
          hasPendingApprovals: false,
          latestRun: {
            runId: RunId.make("parent-run"),
            status: "completed",
            requestedAt: "2026-11-01T11:40:00.000Z",
            startedAt: "2026-11-01T11:42:00.000Z",
            completedAt: now,
            assistantMessageId: null,
          },
          pendingBackgroundTasks: [
            { kind: "subagent", taskId: "delegate", runId: RunId.make("parent-run") },
          ],
        }),
        thread(beta, "same", { hasPendingApprovals: false, pendingGuestMessageCount: 1 }),
        asLaunchingThread(thread(beta, "worker", { hasPendingApprovals: false })),
        thread(gamma, "same"),
        thread(moved, "settled", { settledOverride: "settled" }),
        thread(moved, "archived", { archivedAt: now }),
      ],
      delegatedUnderParent: new Set([
        threadKey({ environmentId: remote, threadId: ThreadId.make("worker") }),
      ]),
      localVisits: {},
      now,
    };
    const result = buildProjectOverview({
      ...activity,
      projectOrder: [],
      groups: buildSidebarProjectSnapshots({
        projects: [beta, alpha, gamma, moved],
        groupScratchProjects: true,
        settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
        resolveEnvironmentLabel: () => null,
        primaryEnvironmentId: primary,
      }),
      connectedEnvironmentIds: [primary, remote],
    });

    expect(result.tabs.map(({ group }) => group.displayName)).toEqual(["beta", "alpha", "gamma"]);
    expect(result.tabs.map(({ waitingCount }) => waitingCount)).toEqual([1, 2, 1]);
    expect(result.threads.map(({ key }) => key)).toEqual([
      "remote:parent",
      "remote:same",
      "remote:worker",
      "primary:pinned",
      "primary:active",
      "primary:idle",
      "primary:newer-idle",
      "primary:running",
      "offline:same",
    ]);
    expect(result.waitingCount).toBe(4);
    expect(result.countsByEnvironment).toEqual(
      new Map([
        [primary, { running: 1, waiting: 2 }],
        [remote, { running: 2, waiting: 1 }],
        [offline, { running: 0, waiting: 1 }],
      ]),
    );
    expect(result.threads.at(-1)).toMatchObject({ offline: true, waiting: true });
    const rows = overviewPageRows(result, {}, Date.parse(now));
    expect(rows.waiting.map(({ entry, project }) => [project, entry.key])).toEqual([
      ["beta", "remote:same"],
      ["alpha", "primary:pinned"],
      ["alpha", "primary:active"],
      ["gamma", "offline:same"],
    ]);
    // The two that went quiet lead the one that was just heard from.
    expect(rows.running.map(({ entry, project }) => [project, entry.key])).toEqual([
      ["beta", "remote:worker"],
      ["alpha", "primary:running"],
      ["beta", "remote:parent"],
    ]);
    expect(overviewRunningTimestamp(rows.running[2]!.entry.thread)).toBe(
      "2026-11-01T11:42:00.000Z",
    );
    expect(rows.totalCount).toBe(9);
  });

  it("keeps persisted positions across activity, appends new tabs, and hides missing ones", () => {
    const environmentId = EnvironmentId.make("local");
    const now = "2026-11-01T12:00:00.000Z";
    const projects = ["alpha", "beta", "gamma"].map((name) => ({
      id: ProjectId.make(name),
      title: name,
      workspaceRoot: `/repos/${name}`,
      repositoryIdentity: null,
      defaultModelSelection: null,
      createdAt: now,
      updatedAt: now,
      scripts: [],
      environmentId,
    }));
    const groups = buildSidebarProjectSnapshots({
      projects,
      settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
      resolveEnvironmentLabel: () => null,
      primaryEnvironmentId: environmentId,
    });
    const alpha = groups[0]!;
    const beta = groups[1]!;
    const gamma = groups[2]!;
    const alphaId = alpha.memberProjects[0]!.physicalProjectKey;
    const betaId = beta.memberProjects[0]!.physicalProjectKey;
    const gammaId = gamma.memberProjects[0]!.physicalProjectKey;
    const threads = projects.map((project) =>
      makeThreadFixture({
        id: ThreadId.make(`${project.id}-thread`),
        projectId: project.id,
        environmentId,
        createdAt: now,
        hasPendingApprovals: true,
      }),
    );
    const delegatedUnderParent = new Set<string>();
    const show = (projectOrder: string[], currentThreads: typeof threads, currentGroups = groups) =>
      buildProjectOverview({
        groups: currentGroups,
        projectOrder,
        threads: currentThreads,
        connectedEnvironmentIds: [environmentId],
        delegatedUnderParent,
        localVisits: {},
        now,
      });
    const labels = (overview: ReturnType<typeof show>) =>
      overview.tabs.map(({ group }) => group.displayName);
    const remember = (order: string[], overview: ReturnType<typeof show>) =>
      rememberOverviewProjectOrder(order, overview.groups, overview.visibleGroupKeys);

    const legacy = [legacyProjectCwdPreferenceKey(alpha.workspaceRoot)];
    const first = show(legacy, threads.slice(0, 2));
    const saved = remember(legacy, first);
    expect(saved).toEqual([alphaId, betaId]);

    const active = [
      threads[0]!,
      { ...threads[1]!, latestUserAuthoredMessageAt: "2026-11-01T10:00:00.000Z" },
      { ...threads[2]!, latestUserAuthoredMessageAt: "2026-11-02T00:00:00.000Z" },
    ];
    const newProject = show(saved, active);
    expect(labels(newProject)).toEqual(["alpha", "beta", "gamma"]);
    const appended = remember(saved, newProject);
    expect(appended).toEqual([alphaId, betaId, gammaId]);

    const moved = reorderProjects(
      parsePersistedState({ projectOrder: appended }),
      newProject.groups,
      2,
      0,
    );
    expect(labels(show(moved.projectOrder, active))).toEqual(["gamma", "alpha", "beta"]);
    const removed = show(moved.projectOrder, active.slice(0, 2), [alpha, beta]);
    expect(labels(removed)).toEqual(["alpha", "beta"]);
    expect(remember(moved.projectOrder, removed)).toBe(moved.projectOrder);
  });
});

describe("findRecentOverviewThread", () => {
  const environmentId = EnvironmentId.make("local");
  const atlas = { environmentId, threadId: ThreadId.make("atlas") };
  const birch = { environmentId, threadId: ThreadId.make("birch") };
  const removed = { environmentId, threadId: ThreadId.make("removed") };

  it("skips hidden and known unavailable entries in recency order", () => {
    const hidden = new Set([threadKey(atlas)]);
    expect(
      findRecentOverviewThread([atlas, removed, birch], hidden, (ref) => ref === removed),
    ).toBe(birch);
    expect(
      findRecentOverviewThread([atlas, removed], hidden, (ref) => ref === removed),
    ).toBeUndefined();
  });

  it("uses the newest recorded thread even when the current shell omits it", () => {
    const offShell = { environmentId, threadId: ThreadId.make("older-settled") };
    expect(findRecentOverviewThread([offShell, birch], NO_HIDDEN_THREADS, () => false)).toBe(
      offShell,
    );
  });
});

describe("findLastVisitedThread", () => {
  const local = EnvironmentId.make("local");
  const remote = EnvironmentId.make("remote");
  const id = ThreadId.make("same-id");
  const earlier = "2026-11-01T12:00:00.000Z";
  const later = "2026-11-02T12:00:00.000Z";
  const localThread = makeThreadFixture({ id, environmentId: local, lastVisitedAt: earlier });
  const remoteThread = makeThreadFixture({
    id,
    environmentId: remote,
    projectId: ProjectId.make("another-project"),
    lastVisitedAt: later,
    settledOverride: "settled",
  });

  it("picks the latest visible visit across projects and environments", () => {
    const removedAt = "2026-11-03T12:00:00.000Z";
    const hidden = { ...remoteThread, id: ThreadId.make("hidden"), lastVisitedAt: removedAt };
    expect(
      findLastVisitedThread(
        [
          remoteThread,
          localThread,
          {
            ...remoteThread,
            id: ThreadId.make("archived"),
            archivedAt: removedAt,
            lastVisitedAt: removedAt,
          },
          {
            ...remoteThread,
            id: ThreadId.make("deleted"),
            deletedAt: removedAt,
            lastVisitedAt: removedAt,
          },
          { ...localThread, id: ThreadId.make("unvisited"), lastVisitedAt: null },
          hidden,
        ],
        {},
        new Set([threadKey({ environmentId: hidden.environmentId, threadId: hidden.id })]),
      ),
    ).toEqual({ environmentId: remote, threadId: id });
  });

  it("uses local visits for older servers and keeps an explicit server watermark", () => {
    const localVisits = { "local:same-id": later, "remote:same-id": later };
    const { lastVisitedAt: _lastVisitedAt, ...legacyThread } = localThread;
    expect(
      findLastVisitedThread(
        [{ ...remoteThread, lastVisitedAt: null }, legacyThread],
        localVisits,
        NO_HIDDEN_THREADS,
      ),
    ).toEqual({ environmentId: local, threadId: id });
    expect(
      findLastVisitedThread(
        [{ ...remoteThread, lastVisitedAt: null }],
        localVisits,
        NO_HIDDEN_THREADS,
      ),
    ).toBeUndefined();
  });
});

describe("overviewPageRows filtering and unread completion", () => {
  it("filters by machine across projects and keeps read results waiting, newest first", () => {
    const primary = EnvironmentId.make("primary");
    const remote = EnvironmentId.make("remote");
    const now = "2026-11-02T12:00:00.000Z";
    const project = (name: string, environmentId: EnvironmentId, id = name) => ({
      id: ProjectId.make(id),
      title: name,
      workspaceRoot: `/repos/${name}`,
      repositoryIdentity: {
        canonicalKey: `github.com/example/${name}`,
        locator: {
          source: "git-remote" as const,
          remoteName: "origin",
          remoteUrl: `https://github.com/example/${name}.git`,
        },
        rootPath: `/repos/${name}`,
      },
      defaultModelSelection: null,
      createdAt: now,
      updatedAt: now,
      scripts: [],
      environmentId,
    });
    const alphaPrimary = project("alpha", primary);
    const alphaRemote = project("alpha", remote, "alpha-remote");
    const betaRemote = project("beta", remote);
    const groups = buildSidebarProjectSnapshots({
      projects: [alphaPrimary, alphaRemote, betaRemote],
      settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
      resolveEnvironmentLabel: () => null,
      primaryEnvironmentId: primary,
    });
    const completedUnread = makeThreadFixture({
      environmentId: primary,
      projectId: alphaPrimary.id,
      id: ThreadId.make("completed-unread"),
      runtime: null,
      lastVisitedAt: "2026-11-02T10:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-1"),
        status: "completed",
        requestedAt: "2026-11-02T10:05:00.000Z",
        startedAt: "2026-11-02T10:06:00.000Z",
        completedAt: "2026-11-02T11:30:00.000Z",
        assistantMessageId: null,
      },
    });
    const completedRead = makeThreadFixture({
      environmentId: primary,
      projectId: alphaPrimary.id,
      id: ThreadId.make("completed-read"),
      runtime: null,
      lastVisitedAt: "2026-11-02T11:45:00.000Z",
      latestRun: {
        runId: RunId.make("r-2"),
        status: "completed",
        requestedAt: "2026-11-02T10:05:00.000Z",
        startedAt: "2026-11-02T10:06:00.000Z",
        completedAt: "2026-11-02T11:25:00.000Z",
        assistantMessageId: null,
      },
    });
    const failed = makeThreadFixture({
      environmentId: remote,
      projectId: alphaRemote.id,
      id: ThreadId.make("failed"),
      updatedAt: "2026-11-02T11:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-failed"),
        status: "failed",
        requestedAt: "2026-11-02T10:50:00.000Z",
        startedAt: "2026-11-02T10:51:00.000Z",
        completedAt: "2026-11-02T11:00:00.000Z",
        assistantMessageId: null,
      },
      runtime: {
        status: "failed",
        activeRunId: null,
        providerInstanceId: completedUnread.providerInstanceId,
        providerName: null,
        lastError: "boom",
        updatedAt: "2026-11-02T11:00:00.000Z",
      },
    });
    const seenFailed = makeThreadFixture({
      environmentId: remote,
      projectId: alphaRemote.id,
      id: ThreadId.make("seen-failed"),
      updatedAt: "2026-11-02T10:40:00.000Z",
      lastVisitedAt: "2026-11-02T10:45:00.000Z",
      latestRun: {
        runId: RunId.make("r-seen-failed"),
        status: "failed",
        requestedAt: "2026-11-02T10:30:00.000Z",
        startedAt: "2026-11-02T10:31:00.000Z",
        completedAt: "2026-11-02T10:40:00.000Z",
        assistantMessageId: null,
      },
      runtime: {
        status: "failed",
        activeRunId: null,
        providerInstanceId: completedUnread.providerInstanceId,
        providerName: null,
        lastError: "seen error",
        updatedAt: "2026-11-02T10:40:00.000Z",
      },
    });
    const woke = makeThreadFixture({
      environmentId: primary,
      projectId: alphaPrimary.id,
      id: ThreadId.make("woke"),
      runtime: null,
      snoozedAt: "2026-11-02T09:00:00.000Z",
      snoozedUntil: "2026-11-02T11:00:00.000Z",
      lastVisitedAt: "2026-11-02T10:00:00.000Z",
      updatedAt: "2026-11-02T09:00:00.000Z",
    });
    const snoozed = makeThreadFixture({
      environmentId: primary,
      projectId: alphaPrimary.id,
      id: ThreadId.make("snoozed"),
      runtime: null,
      snoozedAt: "2026-11-02T09:00:00.000Z",
      snoozedUntil: "2026-11-02T13:00:00.000Z",
      latestRun: {
        runId: RunId.make("r-snoozed"),
        status: "completed",
        requestedAt: "2026-11-02T08:00:00.000Z",
        startedAt: "2026-11-02T08:01:00.000Z",
        completedAt: "2026-11-02T08:10:00.000Z",
        assistantMessageId: null,
      },
    });
    const idleThread = makeThreadFixture({
      environmentId: primary,
      projectId: alphaPrimary.id,
      id: ThreadId.make("idle"),
      runtime: null,
      updatedAt: "2026-11-02T08:00:00.000Z",
    });
    const settled = makeThreadFixture({
      environmentId: primary,
      projectId: alphaPrimary.id,
      id: ThreadId.make("settled"),
      runtime: null,
      settledOverride: "settled",
      latestRun: {
        runId: RunId.make("r-settled"),
        status: "completed",
        requestedAt: "2026-11-02T08:00:00.000Z",
        startedAt: "2026-11-02T08:01:00.000Z",
        completedAt: "2026-11-02T08:10:00.000Z",
        assistantMessageId: null,
      },
    });
    const blocked = makeThreadFixture({
      environmentId: remote,
      projectId: betaRemote.id,
      id: ThreadId.make("blocked"),
      runtime: null,
      hasPendingUserInput: true,
      updatedAt: "2026-11-02T09:00:00.000Z",
    });

    const overview = buildProjectOverview({
      groups,
      projectOrder: [],
      threads: [
        completedUnread,
        completedRead,
        failed,
        seenFailed,
        woke,
        {
          ...snoozed,
          id: ThreadId.make("manual"),
          snoozedUntil: "9999-12-31T23:59:59.000Z",
          remoteWorking: true,
        },
        snoozed,
        idleThread,
        settled,
        blocked,
      ],
      connectedEnvironmentIds: [primary, remote],
      delegatedUnderParent: new Set(),
      localVisits: {},
      now,
    });

    const allRows = overviewPageRows(overview, {}, Date.parse(now));
    expect(allRows.waiting.map(({ entry }) => [entry.key, entry.category, entry.seen])).toEqual([
      ["primary:completed-unread", "review", false],
      ["primary:completed-read", "followup", true],
      ["remote:failed", "failed", false],
      ["primary:woke", "woke", false],
      ["remote:seen-failed", "failed", true],
      ["remote:blocked", "input", false],
    ]);
    expect(allRows.later.map(({ entry }) => entry.key)).toEqual([
      "primary:snoozed",
      "primary:manual",
    ]);
    expect(allRows.running).toHaveLength(0);
    expect(allRows.totalCount).toBe(9);

    const primaryOnly = overviewPageRows(overview, { environmentId: primary }, Date.parse(now));
    expect(primaryOnly.waiting.map(({ entry }) => entry.key)).toEqual([
      "primary:completed-unread",
      "primary:completed-read",
      "primary:woke",
    ]);
    expect(primaryOnly.totalCount).toBe(6);

    const remoteOnly = overviewPageRows(overview, { environmentId: remote }, Date.parse(now));
    expect(remoteOnly.waiting.map(({ entry }) => entry.key)).toEqual([
      "remote:failed",
      "remote:seen-failed",
      "remote:blocked",
    ]);
    expect(remoteOnly.totalCount).toBe(3);
    expect(remoteOnly.later).toHaveLength(0);

    const input = {
      threads: [completedRead, completedUnread, failed, seenFailed, settled, blocked],
      delegatedUnderParent: new Set<string>(),
      environmentId: null,
      period: 7 as const,
      now: Date.parse(now),
    };
    const weekly = overviewActivity(input);
    expect(weekly.completed).toHaveLength(3);
    expect(weekly.points.reduce((sum, point) => sum + point.failed, 0)).toBe(2);
    const projects = overviewBreakdown(allRows, weekly.completed, groups, new Map(), "project");
    expect(projects.map(({ name, waiting, completed }) => [name, waiting, completed])).toEqual([
      ["alpha", 5, 3],
      ["beta", 1, 0],
    ]);
    expect(overviewActivity({ ...input, environmentId: remote }).completed).toHaveLength(0);
    expect(
      overviewActivity({ ...input, now: Date.parse("2026-11-10T12:00:00Z") }).completed,
    ).toHaveLength(0);
    const hourly = overviewActivity({ ...input, period: 1 });
    expect(hourly.points).toHaveLength(24);
    expect(hourly.points.at(-1)?.completed).toBe(2);

    // The rhythm counts the same finishes, on the weekday and hour they fell.
    const rhythm = overviewRhythm({ ...input, days: 7 });
    const finished = (row: (typeof rhythm)[number]) =>
      row.hours.reduce((sum, hour) => sum + hour.finished, 0);
    expect(rhythm).toHaveLength(7);
    expect(rhythm.reduce((sum, row) => sum + finished(row), 0)).toBe(5);
    const completedAt = new Date(settled.latestRun!.completedAt!);
    expect(rhythm.at(-1)!.hours[completedAt.getHours()]!.finished).toBeGreaterThan(0);
    expect(allRows.waiting.map(({ entry }) => overviewWaitKind(entry))).toEqual([
      "review",
      "review",
      "error",
      "review",
      "error",
      "reply",
    ]);
  });
});

import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { asLaunchingThread } from "@t3tools/client-runtime/state/thread-inbox";
import { EnvironmentId, ProjectId, RunId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { collectLimitPools, type LimitAccount } from "@t3tools/shared/usageLimits";
import { expect, it } from "vite-plus/test";

import { buildSidebarProjectSnapshots } from "../../sidebarProjectGrouping";
import { makeThreadFixture } from "../../test-fixtures";
import { buildProjectOverview, overviewPageRows } from "../ProjectOverview.logic";
import { buildFleetLanes, FLEET_PAST_MS, fleetPosition } from "./fleetTimeline.logic";
import { buildGateLanes, messageExcerpt, resolveQueueSelection } from "./queue.logic";
import { projectQuotaEmpty, readQuota } from "./quota.logic";

const NOW = Date.parse("2026-11-02T12:00:00.000Z");
const HOUR = 3_600_000;
const iso = (hours: number) => new Date(NOW + hours * HOUR).toISOString();

function pool(windows: LimitAccount["limits"]["windows"], driver = "claudeAgent") {
  const account = {
    key: "account",
    driver: ProviderDriverKind.make(driver),
    displayName: null,
    email: undefined,
    plan: undefined,
    accentColor: undefined,
    environments: [],
    sourceLabel: null,
    redeem: null,
    limits: { checkedAt: iso(0), windows },
  } as unknown as LimitAccount;
  return collectLimitPools([account], NOW)[0]!;
}

it.each([
  // Half the week gone with 80% spent: the last 20% goes in an eighth of the week.
  { name: "burning too fast", used: 80, resetsIn: 84, emptyIn: 21 },
  { name: "on pace", used: 52, resetsIn: 84, emptyIn: null },
  { name: "ahead of the clock", used: 20, resetsIn: 84, emptyIn: null },
  { name: "already spent", used: 100, resetsIn: 84, emptyIn: 0 },
  { name: "barely started", used: 9, resetsIn: 167, emptyIn: null },
])("projects when a weekly quota runs dry: $name", ({ used, resetsIn, emptyIn }) => {
  const window = pool([
    {
      id: "seven_day",
      kind: "weekly",
      label: "Weekly",
      usedPercent: used,
      resetsAt: iso(resetsIn),
      windowDurationMins: 7 * 24 * 60,
    },
  ]).windows[0]!;
  const emptyAt = projectQuotaEmpty(window, NOW);
  if (emptyIn === null) expect(emptyAt).toBeNull();
  else expect((emptyAt! - NOW) / HOUR).toBeCloseTo(emptyIn, 0);
});

it("leads with the weekly limit but warns when the session window is the one running out", () => {
  const quota = readQuota(
    pool([
      { id: "five_hour", kind: "session", label: "Session", usedPercent: 97, resetsAt: iso(2) },
      { id: "seven_day", kind: "weekly", label: "Weekly", usedPercent: 30, resetsAt: iso(80) },
    ]),
    NOW,
  )!;
  expect(quota.primary.id).toBe("seven_day");
  expect(quota.session?.id).toBe("five_hour");
  expect(quota.tone).toBe("ok");
  expect(quota.sessionAlert).toBe("critical");
});

it("draws each open thread once, from its run to now, and keeps finished runs in the window", () => {
  const environmentId = EnvironmentId.make("local");
  const run = (id: string, startedAt: string, completedAt: string) => ({
    runId: RunId.make(id),
    status: "completed" as const,
    requestedAt: startedAt,
    startedAt,
    completedAt,
    assistantMessageId: null,
  });
  const thread = (id: string, overrides: Parameters<typeof makeThreadFixture>[0]) =>
    makeThreadFixture({ environmentId, id: ThreadId.make(id), runtime: null, ...overrides });
  const threads = [
    thread("waiting", {
      latestRun: run("waiting", iso(-3), iso(-2)),
      lastVisitedAt: iso(-3),
    }),
    asLaunchingThread(thread("running", {})),
    thread("settled", {
      settledOverride: "settled",
      latestRun: run("settled", iso(-6), iso(-5)),
    }),
    thread("too-old", {
      settledOverride: "settled",
      latestRun: run("too-old", iso(-40), iso(-39)),
    }),
    thread("later", {
      latestRun: run("later", iso(-4), iso(-3.5)),
      snoozedAt: iso(-3),
      snoozedUntil: iso(2),
      lastVisitedAt: iso(-3),
    }),
  ];
  const delegatedUnderParent = new Set<string>();
  const overview = buildProjectOverview({
    groups: [],
    projectOrder: [],
    threads,
    connectedEnvironmentIds: [environmentId],
    delegatedUnderParent,
    localVisits: {},
    now: iso(0),
  });
  const lane = buildFleetLanes({
    threads,
    delegatedUnderParent,
    rows: overviewPageRows(overview, {}, NOW),
    now: NOW,
  }).get(environmentId)!;
  const key = (id: string) => scopedThreadKey(scopeThreadRef(environmentId, ThreadId.make(id)));
  const spans = lane.tracks.flat();
  expect(spans.map((span) => span.key).toSorted()).toEqual(
    ["later", "running", "settled", "waiting"].map(key).toSorted(),
  );
  expect(spans.find((span) => span.key === key("waiting"))).toMatchObject({
    state: "waiting",
    startedAt: NOW - 3 * HOUR,
    endedAt: NOW - 2 * HOUR,
    waitKind: "review",
  });
  expect(lane.wakes.map((wake) => [wake.key, wake.at])).toEqual([[key("later"), NOW + 2 * HOUR]]);
  // Open work holds the first tracks, and overlapping spans never share one.
  expect(lane.tracks[0]!.some((span) => span.state !== "completed")).toBe(true);
  expect(fleetPosition(NOW - FLEET_PAST_MS, NOW)).toBe(0);
});

const line = [
  { key: "a1", laneKey: "a" },
  { key: "a2", laneKey: "a" },
  { key: "b1", laneKey: "b" },
];
it.each([
  { name: "starts at the head", from: { key: null, waitingIndex: 0, laneKey: null }, to: "a1" },
  {
    name: "stays while a new ask arrives above",
    from: { key: "b1", waitingIndex: 0, laneKey: "b" },
    to: "b1",
  },
  {
    name: "hands over to the next in the same project",
    from: { key: "gone", waitingIndex: 1, laneKey: "a" },
    to: "a2",
  },
  {
    name: "finishes the project before it moves to another",
    from: { key: "gone", waitingIndex: 2, laneKey: "a" },
    to: "a2",
  },
  {
    name: "moves on once the project is clear",
    from: { key: "gone", waitingIndex: 2, laneKey: "c" },
    to: "b1",
  },
])("resolves the thread the keys act on: $name", ({ from, to }) => {
  expect(resolveQueueSelection(from, line).key).toBe(to);
});

it("gives a project its line while an agent works or something waits there", () => {
  const environmentId = EnvironmentId.make("env");
  const project = (name: string) => ({
    id: ProjectId.make(name),
    title: name,
    workspaceRoot: `/repo/${name}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: iso(-90),
    updatedAt: iso(-90),
    scripts: [],
    environmentId,
  });
  const groups = buildSidebarProjectSnapshots({
    projects: ["busy", "done", "dormant"].map(project),
    groupScratchProjects: true,
    settings: { sidebarProjectGroupingMode: "repository", sidebarProjectGroupingOverrides: {} },
    resolveEnvironmentLabel: () => null,
    primaryEnvironmentId: environmentId,
  });
  const thread = (projectId: string, id: string, extra: object) =>
    makeThreadFixture({
      id: ThreadId.make(id),
      environmentId,
      projectId: ProjectId.make(projectId),
      runtime: null,
      createdAt: iso(-90),
      updatedAt: iso(-90),
      ...extra,
    });
  const settled = (at: number) => ({ settledOverride: "settled" as const, settledAt: iso(at) });
  const today = -(new Date(NOW).getHours() / 2);
  const threads = [
    thread("busy", "result", {
      latestRun: {
        runId: RunId.make("result"),
        status: "completed" as const,
        requestedAt: iso(-3),
        startedAt: iso(-3),
        completedAt: iso(-2),
        assistantMessageId: null,
      },
    }),
    thread("busy", "question", { hasPendingUserInput: true }),
    thread("done", "today", settled(today)),
    thread("done", "yesterday", settled(-30)),
    thread("dormant", "last-week", settled(-170)),
    asLaunchingThread(thread("nowhere", "stray", {})),
  ];
  const delegatedUnderParent = new Set<string>();
  const overview = buildProjectOverview({
    groups,
    projectOrder: [],
    threads,
    connectedEnvironmentIds: [environmentId],
    delegatedUnderParent,
    localVisits: {},
    now: iso(0),
  });
  const { lanes, settledToday } = buildGateLanes({
    groups: overview.groups,
    rows: overviewPageRows(overview, {}, NOW),
    threads,
    delegatedUnderParent,
    environmentId: null,
    now: NOW,
  });
  expect(
    lanes.map(({ group, waiting, running }) => [
      group?.displayName ?? null,
      waiting.map(({ entry }) => entry.thread.id),
      running.length,
    ]),
  ).toEqual([
    // The agent standing still comes before the finished one.
    ["busy", ["question", "result"], 0],
    [null, [], 1],
  ]);
  // "done" has no line, but what was settled there today still counts.
  expect(settledToday).toBe(1);
});

it("puts a message on one plain line", () => {
  expect(
    messageExcerpt(
      "## Done\n\nI fixed **two** bugs in `src/a.ts`:\n\n- [the parser](https://x.test)\n1. retries\n\n```ts\nconst a = 1;\n```\nShip it.",
    ),
  ).toBe("Done I fixed two bugs in src/a.ts: the parser retries Ship it.");
});

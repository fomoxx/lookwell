import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { type OverviewRows, overviewWaitKind } from "../ProjectOverview.logic";

type WaitingRow = OverviewRows["waiting"][number];

/** Splits the waiting threads by what they cost: agents standing still, then finished work. */
export function queueBays(waiting: readonly WaitingRow[]) {
  const blocked: WaitingRow[] = [];
  const ready: WaitingRow[] = [];
  for (const row of waiting) {
    (overviewWaitKind(row.entry) === "review" ? ready : blocked).push(row);
  }
  return { blocked, ready };
}

/** One project's line through the gate. */
export interface GateLane {
  readonly key: string;
  /** Null for threads that belong to no project. */
  readonly group: SidebarProjectSnapshot | null;
  /** Blocked threads first, then finished ones. */
  readonly waiting: readonly WaitingRow[];
  readonly running: OverviewRows["running"];
  readonly later: OverviewRows["later"];
  /** When the threads settled today were settled, oldest first. */
  readonly released: readonly number[];
}

/**
 * A line per project where an agent works or something waits for the user, in the order of the
 * project tabs, so a line keeps its place while its threads come and go.
 */
export function buildGateLanes(input: {
  readonly groups: readonly SidebarProjectSnapshot[];
  readonly rows: OverviewRows;
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly environmentId: EnvironmentId | null;
  readonly now: number;
}): { readonly lanes: GateLane[]; readonly settledToday: number } {
  const laneOf = new Map<string, string>();
  for (const { projectKey, memberProjectRefs } of input.groups) {
    for (const ref of memberProjectRefs) {
      laneOf.set(`${ref.environmentId}:${ref.projectId}`, projectKey);
    }
  }
  const keyOf = (thread: Pick<EnvironmentThreadShell, "environmentId" | "projectId">) =>
    laneOf.get(`${thread.environmentId}:${thread.projectId}`) ?? "";
  const split = <Row extends WaitingRow>(rows: readonly Row[]) => {
    const lanes = new Map<string, Row[]>();
    for (const row of rows) {
      const key = keyOf(row.entry);
      const lane = lanes.get(key);
      if (lane) lane.push(row);
      else lanes.set(key, [row]);
    }
    return lanes;
  };
  const { blocked, ready } = queueBays(input.rows.waiting);
  const waiting = split([...blocked, ...ready]);
  const running = split(input.rows.running);
  const later = split(input.rows.later);

  const midnight = new Date(input.now).setHours(0, 0, 0, 0);
  const released = new Map<string, number[]>();
  for (const thread of filterVisibleThreadListThreads(
    input.threads.filter(
      (thread) =>
        thread.deletedAt === null &&
        thread.settledOverride === "settled" &&
        (input.environmentId === null || thread.environmentId === input.environmentId),
    ),
    { delegatedUnderParent: input.delegatedUnderParent },
  )) {
    const at = thread.settledAt ? Date.parse(thread.settledAt) : Number.NaN;
    if (!(at >= midnight)) continue;
    const key = keyOf(thread);
    released.set(key, [...(released.get(key) ?? []), at]);
  }

  const groups = new Map(input.groups.map((group) => [group.projectKey, group]));
  const lanes = [...groups.keys(), ""].flatMap((key) => {
    const lane: GateLane = {
      key,
      group: groups.get(key) ?? null,
      waiting: waiting.get(key) ?? [],
      running: running.get(key) ?? [],
      later: later.get(key) ?? [],
      released: (released.get(key) ?? []).toSorted((left, right) => left - right),
    };
    return lane.waiting.length + lane.running.length === 0 ? [] : [lane];
  });
  // Counted over all projects: settling the last thread of one takes its line away.
  return { lanes, settledToday: [...released.values()].reduce((sum, at) => sum + at.length, 0) };
}

export interface QueueSelection {
  readonly key: string | null;
  /** Where the thread stood in line. */
  readonly waitingIndex: number;
  readonly laneKey: string | null;
}

export const NO_SELECTION: QueueSelection = { key: null, waitingIndex: 0, laneKey: null };

/**
 * The thread the keys act on. One that stops waiting (answered, settled, put off, here or on
 * another device) hands over to the next in its own project, and only then to another project.
 */
export function resolveQueueSelection(
  selection: QueueSelection,
  waiting: readonly { readonly key: string; readonly laneKey: string }[],
): QueueSelection {
  const at = (index: number): QueueSelection => ({ ...waiting[index]!, waitingIndex: index });
  const index = waiting.findIndex(({ key }) => key === selection.key);
  if (index !== -1) return at(index);
  if (waiting.length === 0) return NO_SELECTION;
  const next = Math.min(selection.waitingIndex, waiting.length - 1);
  if (waiting[next]!.laneKey === selection.laneKey) return at(next);
  const sameLane = waiting.findLastIndex(({ laneKey }) => laneKey === selection.laneKey);
  return at(sameLane === -1 ? next : sameLane);
}

const EXCERPT_LENGTH = 240;

/** The start of a message as one plain line. Cheap on purpose: every card on the gate has one. */
export function messageExcerpt(markdown: string): string {
  return markdown
    .slice(0, EXCERPT_LENGTH * 4)
    .replace(/```[\s\S]*?(```|$)/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, "")
    .replace(/(\*\*|__|`)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, EXCERPT_LENGTH);
}

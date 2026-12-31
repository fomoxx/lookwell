import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  OVERVIEW_QUIET_AFTER_MS,
  overviewLastSignal,
  overviewRunningTimestamp,
  overviewWaitKind,
  overviewWaitingSince,
  type OverviewRows,
} from "../ProjectOverview.logic";

const HOUR_MS = 3_600_000;
export const FLEET_PAST_MS = 15 * HOUR_MS;
export const FLEET_FUTURE_MS = 9 * HOUR_MS;
const FLEET_TICK_MS = 3 * HOUR_MS;
/** Bars that end within this of each other share no track, so neighbours keep a visible gap. */
const TRACK_GAP_MS = 6 * 60_000;
const MAX_TRACKS = 11;

type FleetWaitKind = ReturnType<typeof overviewWaitKind>;

export interface FleetSpan {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  readonly title: string;
  readonly state: "running" | "quiet" | "waiting" | "completed" | "failed" | "stopped";
  /** Null when nothing says when the work began; the wait alone is drawn. */
  readonly startedAt: number | null;
  readonly endedAt: number;
  /** Set while the thread still waits on the user; its tail runs from `endedAt` to now. */
  readonly waitKind: FleetWaitKind | null;
}

export interface FleetWake {
  readonly key: string;
  readonly ref: ScopedThreadRef;
  readonly title: string;
  readonly at: number;
}

interface FleetLane {
  readonly tracks: ReadonlyArray<ReadonlyArray<FleetSpan>>;
  readonly wakes: readonly FleetWake[];
}

/** 0 at the window's start, 1 at its end; NOW sits where the past meets the future. */
export function fleetPosition(at: number, now: number): number {
  return (at - (now - FLEET_PAST_MS)) / (FLEET_PAST_MS + FLEET_FUTURE_MS);
}

/** Every third hour of the wall clock inside the window. */
export function fleetTicks(now: number): readonly number[] {
  const first = new Date(now - FLEET_PAST_MS);
  first.setHours(Math.ceil((first.getHours() + 0.001) / 3) * 3, 0, 0, 0);
  const ticks: number[] = [];
  for (let at = first.getTime(); at < now + FLEET_FUTURE_MS; at += FLEET_TICK_MS) ticks.push(at);
  return ticks;
}

const isOpen = (span: FleetSpan) =>
  span.state === "running" || span.state === "quiet" || span.waitKind !== null;

function packTracks(spans: readonly FleetSpan[], now: number): FleetSpan[][] {
  const extent = (span: FleetSpan) => ({
    start: span.startedAt ?? span.endedAt,
    end: isOpen(span) ? now : span.endedAt,
  });
  const tracks: FleetSpan[][] = [];
  // Open work first, so what is live or waiting always holds the top tracks.
  const ordered = spans.toSorted(
    (left, right) => Number(isOpen(right)) - Number(isOpen(left)) || right.endedAt - left.endedAt,
  );
  for (const span of ordered) {
    const { start, end } = extent(span);
    const free = tracks.find((track) =>
      track.every((other) => {
        const taken = extent(other);
        return end + TRACK_GAP_MS < taken.start || taken.end + TRACK_GAP_MS < start;
      }),
    );
    if (free) free.push(span);
    else if (tracks.length < MAX_TRACKS) tracks.push([span]);
    else tracks.at(-1)!.push(span);
  }
  return tracks;
}

/** Each machine's latest runs, open waits and scheduled wakes, from the shells already loaded. */
export function buildFleetLanes(input: {
  readonly threads: readonly EnvironmentThreadShell[];
  readonly delegatedUnderParent: ReadonlySet<string>;
  readonly rows: Pick<OverviewRows, "waiting" | "running" | "later">;
  readonly now: number;
}): ReadonlyMap<EnvironmentId, FleetLane> {
  const { now } = input;
  const from = now - FLEET_PAST_MS;
  const spans = new Map<EnvironmentId, FleetSpan[]>();
  const wakes = new Map<EnvironmentId, FleetWake[]>();
  const open = new Set<string>();
  const add = (id: EnvironmentId, span: FleetSpan) => {
    const list = spans.get(id);
    if (list) list.push(span);
    else spans.set(id, [span]);
  };
  const parse = (iso: string | null | undefined) => {
    const at = iso ? Date.parse(iso) : Number.NaN;
    return Number.isFinite(at) ? at : null;
  };

  for (const { entry } of input.rows.running) {
    open.add(entry.key);
    const quiet = now - (parse(overviewLastSignal(entry.thread)) ?? now) >= OVERVIEW_QUIET_AFTER_MS;
    add(entry.environmentId, {
      key: entry.key,
      ref: entry.ref,
      title: entry.thread.title,
      state: quiet ? "quiet" : "running",
      startedAt: parse(overviewRunningTimestamp(entry.thread)) ?? now,
      endedAt: now,
      waitKind: null,
    });
  }
  for (const { entry } of input.rows.waiting) {
    open.add(entry.key);
    const endedAt = Math.min(now, parse(overviewWaitingSince(entry)) ?? now);
    const startedAt = parse(
      entry.thread.latestRun?.startedAt ?? entry.thread.latestRun?.requestedAt,
    );
    add(entry.environmentId, {
      key: entry.key,
      ref: entry.ref,
      title: entry.thread.title,
      state: "waiting",
      startedAt: startedAt !== null && startedAt <= endedAt ? startedAt : null,
      endedAt,
      waitKind: overviewWaitKind(entry),
    });
  }
  for (const { entry, until } of input.rows.later) {
    const at = parse(until);
    if (at === null || isIndefiniteSnooze(until)) continue;
    const list = wakes.get(entry.environmentId) ?? [];
    list.push({ key: entry.key, ref: entry.ref, title: entry.thread.title, at });
    wakes.set(entry.environmentId, list);
  }

  const listed = filterVisibleThreadListThreads(
    input.threads.filter((thread) => thread.deletedAt === null),
    { delegatedUnderParent: input.delegatedUnderParent },
  );
  for (const thread of listed) {
    const run = thread.latestRun;
    const endedAt = parse(run?.completedAt);
    if (!run || endedAt === null || endedAt < from || endedAt > now + 60_000) continue;
    if (
      thread.source.latestRunBackgroundWake ||
      thread.remoteWorking ||
      threadRuntimeIsActive(thread.runtime) ||
      backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks)
    )
      continue;
    const ref = scopeThreadRef(thread.environmentId, thread.id);
    const key = scopedThreadKey(ref);
    if (open.has(key)) continue;
    const startedAt = parse(run.startedAt ?? run.requestedAt);
    add(thread.environmentId, {
      key,
      ref,
      title: thread.title,
      state:
        run.status === "completed" ? "completed" : run.status === "failed" ? "failed" : "stopped",
      startedAt: startedAt !== null && startedAt <= endedAt ? startedAt : endedAt,
      endedAt,
      waitKind: null,
    });
  }

  const lanes = new Map<EnvironmentId, FleetLane>();
  for (const id of new Set([...spans.keys(), ...wakes.keys()])) {
    lanes.set(id, {
      tracks: packTracks(spans.get(id) ?? [], now),
      wakes: (wakes.get(id) ?? []).toSorted((left, right) => left.at - right.at),
    });
  }
  return lanes;
}

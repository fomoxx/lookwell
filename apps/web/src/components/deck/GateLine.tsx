import { useGT, useMessages } from "gt-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { ProjectFavicon } from "../ProjectFavicon";
import {
  OVERVIEW_QUIET_AFTER_MS,
  overviewElapsedMs,
  type OverviewEntry,
  overviewLastSignal,
  overviewRunningTimestamp,
  overviewWaitKind,
} from "../ProjectOverview.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { deckDuration } from "./deckDuration";
import { LineStrip } from "./LineStrip";
import { ModelIcon } from "./ModelIcon";
import type { GateLane } from "./queue.logic";
import {
  DECK_STATUS_LABELS,
  type DeckStatus,
  DeckStatusGlyph,
  WAIT_TYPE_STYLE,
} from "./statusLanguage";
import { ThreadLink } from "./ThreadLink";
import { useWakeLabel } from "./wakeLabel";

/**
 * The lines share one set of columns, so the widest project name sets the width for all of them:
 * project, who is working (where there is room), the strip of threads, the gate, what went through.
 */
export const GATE_GRID =
  "grid grid-cols-[minmax(0,1fr)_1.625rem] @3xl/overview:grid-cols-[fit-content(14rem)_minmax(0,1fr)_1.625rem_auto] @5xl/overview:grid-cols-[fit-content(18rem)_minmax(11rem,1fr)_minmax(24rem,2.6fr)_1.625rem_auto]";
const GATE_ROW = "col-span-full grid grid-cols-subgrid";

const SHOWN_TICKS = 14;

export function useDeckStatus(
  entry: OverviewEntry,
  now: number,
): { status: DeckStatus; label: string } {
  const m = useMessages();
  const gt = useGT();
  if (entry.snoozedUntil) return { status: "later", label: gt`Revisit later` };
  if (entry.category === "running" || entry.category === "idle") {
    const quiet =
      overviewElapsedMs(overviewLastSignal(entry.thread), now) >= OVERVIEW_QUIET_AFTER_MS;
    return quiet
      ? { status: "quiet", label: gt`Gone quiet` }
      : { status: "running", label: gt`In progress` };
  }
  return { status: entry.category, label: m(DECK_STATUS_LABELS[entry.category]) };
}

/** A thread that asks nothing right now: working, or put off until later. */
function MiniCard({
  entry,
  now,
  onOpen,
  className,
}: {
  entry: OverviewEntry;
  now: number;
  onOpen: (entry: OverviewEntry) => void;
  className?: string;
}) {
  const m = useMessages();
  const { status, label } = useDeckStatus(entry, now);
  const wake = useWakeLabel(entry.snoozedUntil ?? new Date(now).toISOString(), now);
  const since =
    status === "quiet" ? overviewLastSignal(entry.thread) : overviewRunningTimestamp(entry.thread);
  const time =
    status === "later" ? wake : since ? deckDuration(overviewElapsedMs(since, now), m) : null;
  return (
    <ThreadLink
      entry={entry}
      onOpen={onOpen}
      data-flip={entry.key}
      data-queue-thread={entry.key}
      aria-label={`${entry.thread.title}, ${label}`}
      className={cn(
        "flex min-w-0 shrink-0 flex-col justify-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 outline-none hover:border-foreground/25 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        className,
      )}
    >
      <span
        className={cn(
          "flex min-w-0 items-center gap-1.5 text-2xs whitespace-nowrap",
          status === "quiet" ? "text-warning-foreground" : "text-muted-foreground",
        )}
      >
        <DeckStatusGlyph status={status} />
        <span className="font-medium">{label}</span>
        {time ? <span className="truncate tabular-nums">{time}</span> : null}
        <ModelIcon entry={entry} className="ms-auto" />
      </span>
      <SharedTooltipTrigger
        label={entry.thread.title}
        render={<span dir="auto" className="truncate text-xs" />}
      >
        {entry.thread.title}
      </SharedTooltipTrigger>
    </ThreadLink>
  );
}

/** One block per thread let through today; the ones from this visit are green. */
function Released({ released, openedAt }: { released: readonly number[]; openedAt: number }) {
  const gt = useGT();
  const count = released.length;
  return (
    <SharedTooltipTrigger
      label={gt`Settled today: ${{ count }}`}
      render={<span className="flex h-5 items-center gap-0.75" />}
    >
      {released.slice(-SHOWN_TICKS).map((at, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- blocks are interchangeable
          key={index}
          aria-hidden
          className={cn(
            "h-3.25 w-1.25 rounded-xs",
            at >= openedAt ? "bg-success motion-safe:animate-step-in" : "bg-foreground/30",
          )}
        />
      ))}
      <span className={cn("text-2xs text-muted-foreground tabular-nums", count > 0 && "ms-1.5")}>
        {count}
      </span>
    </SharedTooltipTrigger>
  );
}

export function GateHeader({
  lanes,
  settledToday,
}: {
  lanes: readonly GateLane[];
  settledToday: number;
}) {
  const gt = useGT();
  const sum = (count: (lane: GateLane) => number) =>
    lanes.reduce((total, lane) => total + count(lane), 0);
  const cell = (label: string, count: number, className?: string) => (
    <span className={cn("flex items-baseline gap-1.5 whitespace-nowrap", className)}>
      {label}
      <b className="font-semibold text-foreground tabular-nums">{count}</b>
    </span>
  );
  return (
    <div
      aria-hidden
      className={cn(
        GATE_ROW,
        "hidden pb-1.5 text-xs font-medium text-muted-foreground @5xl/overview:grid",
      )}
    >
      <span className="ps-4.5">{gt`Project`}</span>
      {cell(
        gt`In progress`,
        sum((lane) => lane.running.length),
      )}
      {cell(
        gt`Stopped at you`,
        sum((lane) => lane.waiting.length),
      )}
      <span />
      {cell(gt`Settled today`, settledToday, "ps-2.5")}
    </div>
  );
}

/**
 * One project, read left to right: who is working, what stopped at the user, what went through.
 * `children` are the cards of the waiting threads, the most pressing one first.
 */
export function GateLine({
  lane,
  digit,
  now,
  openedAt,
  onOpen,
  children,
}: {
  lane: GateLane;
  digit: number | undefined;
  now: number;
  openedAt: number;
  onOpen: (entry: OverviewEntry) => void;
  children: ReactNode;
}) {
  const gt = useGT();
  const { group, waiting, running, later, released } = lane;
  const name = group?.displayName ?? gt`No project`;
  // The light shows what holds this project up.
  const holding = waiting[0]?.entry;
  const light = !holding
    ? null
    : holding.category === "followup"
      ? "bg-muted-foreground"
      : WAIT_TYPE_STYLE[overviewWaitKind(holding)].fill;
  return (
    <li
      data-queue-lane={lane.key}
      aria-label={gt`${{ project: name }}: ${{ waiting: waiting.length }} waiting, ${{ running: running.length }} running`}
      className={cn(GATE_ROW, "min-h-20 border-t border-border/70")}
    >
      <div className="col-start-1 flex min-w-0 items-center gap-2 pt-2.5 @3xl/overview:py-2.5 @3xl/overview:pe-4">
        <span
          aria-hidden
          className="w-2.5 shrink-0 text-center text-3xs text-muted-foreground/70 tabular-nums pointer-coarse:hidden"
        >
          {digit}
        </span>
        {group?.memberProjects[0] ? (
          <ProjectFavicon
            project={group.memberProjects[0]}
            fallbackProjects={group.memberProjects.slice(1)}
            monogramTitle={group.displayName}
            className="size-5"
          />
        ) : null}
        <span dir="auto" className="min-w-0 text-sm font-semibold wrap-anywhere">
          {name}
        </span>
      </div>
      <div
        data-queue-sideways=""
        className="relative hidden min-w-0 flex-col justify-center gap-1.5 py-2 pe-3 before:absolute before:inset-x-0 before:top-1/2 before:border-t before:border-dashed before:border-border @5xl/overview:flex"
      >
        {running.map(({ entry }) => (
          <MiniCard key={entry.key} entry={entry} now={now} onOpen={onOpen} className="relative" />
        ))}
      </div>
      <div
        data-queue-sideways=""
        className="col-start-1 flex min-w-0 @3xl/overview:col-start-2 @5xl/overview:col-start-3"
      >
        <LineStrip>
          {children}
          {waiting.length === 0 ? (
            <p
              className={cn(
                "flex min-w-24 flex-1 items-center justify-center text-xs text-muted-foreground",
                running.length > 0 && "hidden @5xl/overview:flex",
              )}
            >
              {gt`All clear`}
            </p>
          ) : null}
          {/* Without room for a column of their own, the working threads follow the waiting ones. */}
          {running.map(({ entry }) => (
            <MiniCard
              key={entry.key}
              entry={entry}
              now={now}
              onOpen={onOpen}
              className="w-48 @5xl/overview:hidden"
            />
          ))}
          {later.map(({ entry }) => (
            <MiniCard key={entry.key} entry={entry} now={now} onOpen={onOpen} className="w-48" />
          ))}
        </LineStrip>
      </div>
      <div
        aria-hidden
        className="relative col-start-2 row-span-2 row-start-1 @3xl/overview:col-start-3 @3xl/overview:row-span-1 @5xl/overview:col-start-4"
      >
        <span
          className={cn(
            "absolute inset-y-0 start-1/2 w-0.5 -translate-x-1/2 rtl:translate-x-1/2",
            light ?? "bg-border",
          )}
        />
        <span
          className={cn(
            "absolute start-1/2 top-1/2 size-3.5 -translate-1/2 rounded-full ring-4 ring-background rtl:translate-x-1/2",
            light ?? "border-2 border-muted-foreground/50 bg-background",
          )}
        />
      </div>
      <div className="hidden min-w-0 items-center ps-2.5 @3xl/overview:flex">
        <Released released={released} openedAt={openedAt} />
      </div>
    </li>
  );
}

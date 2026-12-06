import { useAtomValue } from "@effect/atom-react";
import { Link, useRouter } from "@tanstack/react-router";
import { formatWorkingDurationLabel } from "@t3tools/client-runtime/state/models";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";
import { msg, T, useGT, useMessages, plural, part, type Msg } from "gt-react";
import { CheckIcon, GitBranchIcon, PlusIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useNowMinute } from "../hooks/useNowMinute";
import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { useThreadActions } from "../hooks/useThreadActions";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { openCommandPalette } from "../commandPaletteBus";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { resolveThreadActionProjectRef, startNewThreadFromContext } from "../lib/chatThreadActions";
import { buildSidebarProjectPickerEntries } from "../sidebarProjectGrouping";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { useAllEnvironmentShellsBootstrapped, useServerConfigs } from "../state/entities";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../state/environments";
import { machineResourceReadingsAtom } from "../state/machineStatus";
import { displayedMachineSample, isMachineUsageHigh } from "../state/machineStatus.logic";
import { useEnvironmentScopeDenied } from "../state/session";
import { buildThreadRouteParams } from "../threadRoutes";
import { formatRelativeTime } from "../timestampFormat";
import {
  MachineDot,
  MachinePercentage,
  MachineTrend,
  OfflineMachineLabel,
} from "./MachineStatusMetrics";
import { NoProjectsPrompt } from "./NoProjectsHero";
import { PullRequestGlyph } from "./pullRequest/pullRequestIcons";
import {
  OVERVIEW_QUIET_AFTER_MS,
  overviewActivityTimestamp,
  overviewDeckStats,
  overviewElapsedMs,
  overviewExcerpt,
  overviewLastSignal,
  overviewPageRows,
  overviewRunningTimestamp,
  overviewWaitingSince,
  type OverviewCategory,
  type OverviewEntry,
} from "./ProjectOverview.logic";
import { ProjectTabBar } from "./ProjectTabBar";
import {
  readOverviewScroll,
  registerOverviewSurface,
  rememberOverviewScroll,
} from "./projectOverviewNavigation";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { SidebarInset, useSidebar } from "./ui/sidebar";

const ACTION_LABELS = {
  input: msg`Your reply needed`,
  approval: msg`Your approval needed`,
  request: msg`Guest request`,
  limited: msg`Usage limit reached`,
  failed: msg({ context: "thread status in the overview" })`Error`,
  woke: msg({ context: "thread status in the overview: woke from snooze" })`Woke`,
  review: msg({ context: "unread completed thread status in the overview" })`Completed`,
  followup: msg({ context: "opened unsettled thread status in the overview" })`Follow up`,
} satisfies Record<Exclude<OverviewCategory, "idle" | "running">, string | Msg>;

const STATUS_DOTS = {
  input: "bg-indigo-500 dark:bg-indigo-300",
  approval: "bg-warning",
  request: "bg-sky-500 dark:bg-sky-300",
  limited: "bg-warning",
  failed: "bg-destructive",
  woke: "bg-warning",
  review: "bg-success",
  followup: "border border-warning bg-transparent",
  running: "bg-success",
  idle: "bg-muted-foreground/50",
} satisfies Record<OverviewCategory, string>;

const THREAD_LINK_CLASS =
  "min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

type OverviewData = ReturnType<typeof useSidebarOverview>;

function OverviewRowTime({ entry }: { entry: OverviewEntry }) {
  const gt = useGT();
  const m = useMessages();
  const minute = useNowMinute();
  const { category, thread } = entry;
  const isCompletion = category === "review" || category === "followup";
  const timestamp =
    category === "running"
      ? overviewRunningTimestamp(thread)
      : isCompletion
        ? thread.latestRun?.completedAt
        : overviewActivityTimestamp(thread);
  if (!timestamp) return null;
  const now = Date.parse(`${minute}:00.000Z`);
  const elapsed = now - Date.parse(timestamp);
  const relative = category === "running" ? null : formatRelativeTime(timestamp, now, m);
  const duration =
    category === "running" ? formatWorkingDurationLabel(elapsed, m) : relative?.value;
  if (!duration) return null;
  const description =
    category === "running"
      ? elapsed < 60_000
        ? gt`Just started`
        : gt`Running for ${{ duration }}`
      : isCompletion
        ? gt`Completed ${{ duration: relative?.label }}`
        : gt`Last active ${{ duration: relative?.label }}`;
  return (
    <time
      dateTime={timestamp}
      className="shrink-0 whitespace-nowrap text-2xs text-muted-foreground tabular-nums"
    >
      {category === "running" ? (
        description
      ) : (
        <>
          <span aria-hidden>{duration}</span>
          <span className="sr-only">{description}</span>
        </>
      )}
    </time>
  );
}

function OverviewStatusDot({ category, seen }: { category: OverviewCategory; seen?: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        category === "failed" && seen ? "bg-destructive/65" : STATUS_DOTS[category],
      )}
    />
  );
}

function OverviewThreadMachine({ machine, offline }: { machine: string; offline: boolean }) {
  const gt = useGT();
  return (
    <span className="flex min-w-0 max-w-[40%] items-center gap-1 text-2xs text-muted-foreground">
      <span dir="auto" className="truncate">
        {machine}
      </span>
      {offline ? (
        <span className="shrink-0 rounded-sm bg-muted px-1">
          <span aria-hidden>{gt`Offline`}</span>
          <span className="sr-only">{gt`Offline, status as of last connection`}</span>
        </span>
      ) : null}
    </span>
  );
}

function OverviewIdleRow({
  entry,
  machine,
  showMachine,
  compact,
}: {
  entry: OverviewEntry;
  machine: string;
  showMachine: boolean;
  compact?: boolean;
}) {
  return (
    <li className="flex min-w-0 px-1 focus-within:bg-sidebar-row-hover hover:bg-sidebar-row-hover">
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(entry.ref)}
        preload={false}
        className={cn(
          THREAD_LINK_CLASS,
          "flex items-center gap-2 px-1.5 text-xs",
          compact ? "h-7" : "h-8 px-2",
        )}
      >
        <OverviewStatusDot category={entry.category} />
        <SharedTooltipTrigger
          label={entry.thread.title}
          render={
            <span dir="auto" className="min-w-0 flex-1 truncate">
              {entry.thread.title}
            </span>
          }
        />
        {showMachine ? <OverviewThreadMachine machine={machine} offline={entry.offline} /> : null}
        <OverviewRowTime entry={entry} />
      </Link>
    </li>
  );
}

function useOverviewNow() {
  const minute = useNowMinute();
  return Date.parse(`${minute}:00.000Z`);
}

function DeckStat({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail?: string | null;
  tone?: "warning" | "success" | "destructive" | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-lg border border-border bg-background px-3 py-2">
      <dt className="truncate text-2xs font-medium text-muted-foreground uppercase tracking-wide">
        {label}
      </dt>
      <dd
        className={cn(
          "truncate text-xl font-semibold tabular-nums leading-tight",
          tone === "warning" && "text-warning-foreground",
          tone === "success" && "text-success-foreground",
          tone === "destructive" && "text-destructive",
        )}
      >
        {value}
      </dd>
      <dd className="h-4 truncate text-2xs text-muted-foreground tabular-nums">{detail ?? ""}</dd>
    </div>
  );
}

function DeckSection({
  headingId,
  title,
  count,
  tone,
  footer,
  children,
  className,
}: {
  headingId: string;
  title: string;
  count: number;
  tone: "warning" | "success" | "muted";
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background",
        className,
      )}
    >
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-border bg-muted/40 px-3">
        <h2 id={headingId} className="text-xs font-semibold">
          {title}
        </h2>
        {count > 0 ? (
          <span
            className={cn(
              "text-xs font-medium tabular-nums",
              tone === "warning" && "text-warning-foreground",
              tone === "success" && "text-success-foreground",
              tone === "muted" && "text-muted-foreground",
            )}
          >
            {count}
          </span>
        ) : null}
        {footer ? <div className="ms-auto min-w-0">{footer}</div> : null}
      </div>
      {children}
    </section>
  );
}

function OverviewThreadContext({
  entry,
  project,
  machine,
  showMachine,
}: {
  entry: OverviewEntry;
  project: string | undefined;
  machine: string;
  showMachine: boolean;
}) {
  const gt = useGT();
  const { thread } = entry;
  const pullRequest = thread.pullRequests[0];
  return (
    <>
      <span dir="auto" className="min-w-0 truncate">
        {project ?? gt`No project`}
      </span>
      {showMachine ? <OverviewThreadMachine machine={machine} offline={entry.offline} /> : null}
      {thread.branch ? (
        <span className="flex min-w-0 max-w-[30%] items-center gap-0.5">
          <GitBranchIcon aria-hidden className="size-3 shrink-0" />
          <span dir="ltr" className="truncate font-mono">
            {thread.branch}
          </span>
        </span>
      ) : null}
      {pullRequest ? (
        <span className="flex shrink-0 items-center gap-0.5">
          <PullRequestGlyph.pullRequest aria-hidden className="size-3" />
          <span className="tabular-nums">#{pullRequest.number}</span>
        </span>
      ) : null}
    </>
  );
}

function OverviewWaitingRow({
  entry,
  project,
  machine,
  showMachine,
  supportsSettlement,
  onSettle,
}: {
  entry: OverviewEntry;
  project: string | undefined;
  machine: string;
  showMachine: boolean;
  supportsSettlement: boolean;
  onSettle: (ref: OverviewEntry["ref"]) => Promise<unknown>;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useOverviewNow();
  const [settling, setSettling] = useState(false);
  const triageDenied = useEnvironmentScopeDenied(
    entry.environmentId,
    AuthOrchestrationOperateScope,
  );
  const { thread, category, seen } = entry;
  const canSettle = supportsSettlement && !triageDenied;
  const errorDetail =
    category === "failed" || category === "limited" ? thread.runtime?.lastError : null;
  const excerpt = errorDetail ?? overviewExcerpt(thread);
  const waitedMs = overviewElapsedMs(overviewWaitingSince(entry), now);
  const waited = formatWorkingDurationLabel(waitedMs, m);
  const settle = () => {
    if (!canSettle || settling) return;
    setSettling(true);
    void onSettle(entry.ref).finally(() => setSettling(false));
  };
  const statusLabel =
    category === "running" || category === "idle" ? null : m(ACTION_LABELS[category]);
  return (
    <li className="group/overview-row flex min-w-0 items-start hover:bg-sidebar-row-hover focus-within:bg-sidebar-row-hover">
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(entry.ref)}
        preload={false}
        data-overview-waiting-row=""
        onKeyDown={(event) => {
          if (event.key !== "e" || event.metaKey || event.ctrlKey || event.altKey) return;
          event.preventDefault();
          settle();
        }}
        className="block min-w-0 flex-1 px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-2">
          <OverviewStatusDot category={category} seen={seen} />
          <SharedTooltipTrigger
            label={thread.title}
            render={
              <span
                dir="auto"
                className={cn(
                  "min-w-0 flex-1 truncate text-xs",
                  seen ? "font-normal text-foreground/90" : "font-medium text-foreground",
                )}
              >
                {thread.title}
              </span>
            }
          />
          {statusLabel ? (
            <span
              className={cn(
                "shrink-0 text-2xs",
                category === "failed"
                  ? cn("text-destructive", !seen && "font-medium")
                  : category === "review"
                    ? "font-medium text-success-foreground"
                    : category === "followup"
                      ? "text-muted-foreground"
                      : "font-medium text-warning-foreground",
              )}
            >
              {statusLabel}
            </span>
          ) : null}
          <span
            className={cn(
              "shrink-0 whitespace-nowrap text-2xs tabular-nums",
              waitedMs >= OVERVIEW_QUIET_AFTER_MS * 2
                ? "font-medium text-warning-foreground"
                : "text-muted-foreground",
            )}
          >
            <span aria-hidden>{waited}</span>
            <span className="sr-only">{gt`Waiting for ${{ duration: waited }}`}</span>
          </span>
        </div>
        {excerpt ? (
          <p
            dir="auto"
            className={cn(
              "mt-0.5 line-clamp-2 ps-3.5 text-2xs leading-relaxed break-words",
              errorDetail ? "text-destructive/90" : "text-muted-foreground",
            )}
          >
            {excerpt}
          </p>
        ) : null}
        <div className="mt-0.5 flex min-w-0 items-center gap-2 ps-3.5 text-2xs text-muted-foreground/80">
          <OverviewThreadContext
            entry={entry}
            project={project}
            machine={machine}
            showMachine={showMachine}
          />
        </div>
      </Link>
      {canSettle ? (
        <div className="shrink-0 pe-2 pt-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/overview-row:opacity-100 sm:group-focus-within/overview-row:opacity-100">
          <SharedTooltipTrigger
            label={gt`Settle thread`}
            render={
              <Button
                variant="ghost-muted"
                size="icon-micro"
                disabled={settling}
                aria-label={gt`Settle ${{ thread: thread.title }}`}
                onClick={settle}
              />
            }
          >
            <CheckIcon aria-hidden />
          </SharedTooltipTrigger>
        </div>
      ) : null}
    </li>
  );
}

function OverviewRunningRow({
  entry,
  project,
  machine,
  showMachine,
  longestMs,
}: {
  entry: OverviewEntry;
  project: string | undefined;
  machine: string;
  showMachine: boolean;
  longestMs: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useOverviewNow();
  const { thread } = entry;
  const startedAt = overviewRunningTimestamp(thread) ?? overviewActivityTimestamp(thread);
  const elapsedMs = overviewElapsedMs(startedAt, now);
  const quietMs = overviewElapsedMs(overviewLastSignal(thread), now);
  const quiet = quietMs >= OVERVIEW_QUIET_AFTER_MS;
  const quietLabel = formatWorkingDurationLabel(quietMs, m);
  const excerpt = overviewExcerpt(thread);
  const share = longestMs > 0 ? Math.max(0.04, elapsedMs / longestMs) : 1;
  return (
    <li className="flex min-w-0 hover:bg-sidebar-row-hover focus-within:bg-sidebar-row-hover">
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(entry.ref)}
        preload={false}
        className="block min-w-0 flex-1 px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-2">
          <OverviewStatusDot category="running" />
          <SharedTooltipTrigger
            label={thread.title}
            render={
              <span dir="auto" className="min-w-0 flex-1 truncate text-xs font-medium">
                {thread.title}
              </span>
            }
          />
          {quiet ? (
            <span className="flex shrink-0 items-center gap-0.5 text-2xs font-medium text-warning-foreground">
              <TriangleAlertIcon aria-hidden className="size-3" />
              {gt`Quiet ${{ duration: quietLabel }}`}
            </span>
          ) : null}
          <OverviewRowTime entry={entry} />
        </div>
        <div className="mt-1 ms-3.5 h-1 overflow-hidden rounded-full bg-muted">
          <div
            aria-hidden
            className={cn("h-full rounded-full", quiet ? "bg-warning/70" : "bg-success/60")}
            style={{ width: `${Math.min(100, share * 100)}%` }}
          />
        </div>
        {excerpt ? (
          <p dir="auto" className="mt-1 truncate ps-3.5 text-2xs text-muted-foreground">
            {excerpt}
          </p>
        ) : null}
        <div className="mt-0.5 flex min-w-0 items-center gap-2 ps-3.5 text-2xs text-muted-foreground/80">
          <OverviewThreadContext
            entry={entry}
            project={project}
            machine={machine}
            showMachine={showMachine}
          />
        </div>
      </Link>
    </li>
  );
}

function OverviewMachineRow({
  environmentId,
  label,
  connected,
  running,
  waiting,
  selected,
  onSelect,
}: {
  environmentId: EnvironmentId;
  label: string;
  connected: boolean;
  running: number;
  waiting: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const gt = useGT();
  const readings = useAtomValue(machineResourceReadingsAtom(environmentId));
  const latest = displayedMachineSample(readings, connected);
  // Readings are sampled only while the desktop status bar shows, so narrow screens skip the trend clock.
  const { isMobile } = useSidebar();
  return (
    <li
      className={cn(
        "flex min-w-0 items-center",
        selected ? "bg-sidebar-row-active/60" : "hover:bg-sidebar-row-hover",
      )}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={label}
        onClick={onSelect}
        className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1 px-3 py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-1.5 text-xs">
          <MachineDot connected={connected} />
          <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
            {label}
          </span>
          <span className="flex shrink-0 items-center gap-2 text-2xs tabular-nums">
            {running > 0 ? (
              <span className="font-medium text-success-foreground">
                {gt`Running ${{ count: running }}`}
              </span>
            ) : null}
            {waiting > 0 ? (
              <span className="font-medium text-warning-foreground">
                {gt`${{ count: waiting }} waiting`}
              </span>
            ) : null}
            {running === 0 && waiting === 0 ? (
              <span className="text-muted-foreground">{gt`Idle`}</span>
            ) : null}
          </span>
        </div>
        {connected ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 ps-3 text-2xs text-muted-foreground tabular-nums">
            {(["cpu", "memory"] as const).map((metric) => {
              const value = latest?.[metric] ?? null;
              return (
                <span key={metric} className="flex items-center gap-1.5">
                  <span className="w-7">{metric === "cpu" ? gt`CPU` : gt`RAM`}</span>
                  {isMobile ? null : (
                    <MachineTrend
                      samples={readings.samples}
                      metric={metric}
                      compact
                      warning={isMachineUsageHigh(value)}
                    />
                  )}
                  <MachinePercentage value={value} />
                </span>
              );
            })}
          </div>
        ) : (
          <div className="ps-3 text-2xs text-muted-foreground">
            <OfflineMachineLabel environmentId={environmentId} compact />
          </div>
        )}
      </button>
    </li>
  );
}

function ProjectMix({
  waiting,
  running,
  idle,
}: {
  waiting: number;
  running: number;
  idle: number;
}) {
  const total = waiting + running + idle;
  if (total === 0) return <div className="h-1.5 w-full rounded-full bg-muted" />;
  return (
    <div aria-hidden className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div className="bg-warning" style={{ width: `${(waiting / total) * 100}%` }} />
      <div className="bg-success/70" style={{ width: `${(running / total) * 100}%` }} />
      <div className="bg-muted-foreground/30" style={{ width: `${(idle / total) * 100}%` }} />
    </div>
  );
}

function OverviewProjectRow({
  group,
  entries,
  running,
  waiting,
  machines,
  connected,
  showMachineInRows,
  expanded,
  onToggleExpanded,
  onNewThread,
}: {
  onNewThread: (group: SidebarProjectSnapshot | undefined, shiftKey: boolean) => void;
  group?: SidebarProjectSnapshot;
  entries: readonly OverviewEntry[];
  running: number;
  waiting: number;
  machines: ReadonlyMap<EnvironmentId, string>;
  connected: ReadonlySet<EnvironmentId>;
  showMachineInRows: boolean;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useOverviewNow();
  const headingId = useId();
  const title = group?.displayName ?? gt`No project`;
  const environmentIds = [
    ...new Set(group?.memberProjectRefs.map(({ environmentId }) => environmentId)),
  ];
  const lastActive = entries[0] ? overviewActivityTimestamp(entries[0].thread) : null;
  const lastActiveLabel = lastActive ? formatRelativeTime(lastActive, now, m)?.value : null;
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <div className="grid min-w-0 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-3 px-3 py-2 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
        <div className="min-w-0">
          <h3 id={headingId} dir="auto" className="truncate text-xs font-semibold">
            {title}
          </h3>
          <div className="flex min-w-0 items-center gap-2 overflow-hidden text-2xs text-muted-foreground">
            {environmentIds.length > 0 ? (
              environmentIds.map((id) => {
                const online = connected.has(id);
                return (
                  <span key={id} className="flex min-w-0 items-center gap-1 whitespace-nowrap">
                    <MachineDot connected={online} />
                    <span dir="auto" className="truncate">
                      {machines.get(id) ?? id}
                    </span>
                    <span className="sr-only">{online ? gt`Online` : gt`Offline`}</span>
                  </span>
                );
              })
            ) : (
              <span>{gt`No machine`}</span>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <ProjectMix waiting={waiting} running={running} idle={entries.length} />
          <div className="flex gap-2 text-2xs tabular-nums">
            <span
              className={
                waiting > 0 ? "font-medium text-warning-foreground" : "text-muted-foreground"
              }
            >
              {gt`${{ count: waiting }} waiting`}
            </span>
            <span
              className={
                running > 0 ? "font-medium text-success-foreground" : "text-muted-foreground"
              }
            >
              {gt`Running ${{ count: running }}`}
            </span>
          </div>
        </div>
        <div className="hidden min-w-0 text-2xs text-muted-foreground sm:block">
          {entries.length > 0 ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={onToggleExpanded}
              className="cursor-pointer truncate rounded-sm font-medium outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            >
              {expanded ? gt`Show fewer` : gt`View all ${{ count: entries.length }} threads`}
            </button>
          ) : (
            <span>
              {running > 0 || waiting > 0 ? (
                gt`All threads are listed above`
              ) : (
                <T>No threads yet</T>
              )}
            </span>
          )}
          {lastActiveLabel ? <div className="tabular-nums">{lastActiveLabel}</div> : null}
        </div>
        {!group?.archived ? (
          <Button
            variant="ghost-muted"
            size="icon-micro"
            aria-label={group ? gt`New thread in ${{ project: title }}` : gt`New thread`}
            onClick={(event) => onNewThread(group, event.shiftKey)}
          >
            <PlusIcon aria-hidden />
          </Button>
        ) : (
          <span />
        )}
      </div>
      {expanded && entries.length > 0 ? (
        <ul className="border-t border-border/60 bg-muted/20 py-1 ps-3">
          {entries.map((entry) => (
            <OverviewIdleRow
              key={entry.key}
              entry={entry}
              machine={machines.get(entry.environmentId) ?? entry.environmentId}
              showMachine={showMachineInRows}
              compact
            />
          ))}
        </ul>
      ) : null}
    </section>
  );
}

/** The sidebar's New thread rules: one project starts there, several open the project picker. */
function useOverviewNewThread(
  groups: readonly SidebarProjectSnapshot[],
  selectedMachineId: EnvironmentId | null,
) {
  const context = useHandleNewThread();
  return (group: SidebarProjectSnapshot | undefined, shiftKey: boolean) => {
    const actionContext = {
      activeDraftThread: context.activeDraftThread,
      activeThread: context.activeThread ?? undefined,
      defaultProjectRef: context.defaultProjectRef,
      handleNewThread: context.handleNewThread,
    };
    if (group) {
      const onMachine = selectedMachineId
        ? group.memberProjectRefs.find((ref) => ref.environmentId === selectedMachineId)
        : undefined;
      const [entry] = buildSidebarProjectPickerEntries({
        groups: [group],
        preferredProjectRef: onMachine ?? resolveThreadActionProjectRef(actionContext),
      });
      const target = entry?.targetProject ?? group;
      void context.handleNewThread(scopeProjectRef(target.environmentId, target.id));
      return;
    }
    const pickable = pickableProjectGroups(groups).length;
    if (shiftKey || pickable <= 1) {
      void startNewThreadFromContext(actionContext).then((started) => {
        if (!started) openCommandPalette({ open: "new-thread-in" });
      });
      return;
    }
    openCommandPalette({ open: "new-thread-in" });
  };
}

function focusWaitingRow(container: HTMLElement | null, step: 1 | -1) {
  if (!container) return;
  const rows = [...container.querySelectorAll<HTMLElement>("[data-overview-waiting-row]")];
  if (rows.length === 0) return;
  const index = rows.findIndex((row) => row === document.activeElement);
  const next = index === -1 ? (step === 1 ? 0 : rows.length - 1) : index + step;
  rows[Math.min(rows.length - 1, Math.max(0, next))]?.focus();
}

function isTypingTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  );
}

function OverviewContent({ overview }: { overview: OverviewData }) {
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const now = useOverviewNow();
  const waitingHeadingId = useId();
  const runningHeadingId = useId();
  const machinesHeadingId = useId();
  const projectsHeadingId = useId();
  const environments = useEnvironmentIdentities();
  const connected = new Set(useConnectedEnvironmentIds());
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const serverConfigs = useServerConfigs();
  const { settleThread } = useThreadActions();
  const machines = new Map(environments.map(({ environmentId, label }) => [environmentId, label]));
  const { selectedMachineId, selectMachine, expandedProjectKeys, toggleProjectExpanded } = overview;
  const rows = overviewPageRows(overview, { environmentId: selectedMachineId });
  const startNewThread = useOverviewNewThread(overview.groups, selectedMachineId);
  const { waiting, running, projects, ungrouped, totalCount } = rows;
  const stats = overviewDeckStats(
    rows,
    selectedMachineId === null
      ? overview.threads
      : overview.threads.filter((entry) => entry.environmentId === selectedMachineId),
    now,
  );
  const scopeKey = selectedMachineId ?? "all";
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const waitingListRef = useRef<HTMLUListElement | null>(null);
  const previousScopeKeyRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores overview scroll on route entry and resets to top when machine filter changes
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    if (previousScopeKeyRef.current === null) {
      container.scrollTop = readOverviewScroll(router, scopeKey);
    } else if (previousScopeKeyRef.current !== scopeKey) {
      container.scrollTop = 0;
      rememberOverviewScroll(router, 0, scopeKey);
    }
    previousScopeKeyRef.current = scopeKey;
  }, [router, scopeKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- j/k must reach the queue while focus rests on the page body, which React handlers never see
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key !== "j" && event.key !== "k") return;
      if (isTypingTarget(event.target)) return;
      const list = waitingListRef.current;
      if (!list) return;
      const inside = event.target instanceof Node && list.contains(event.target);
      if (!inside && event.target !== document.body) return;
      event.preventDefault();
      focusWaitingRow(list, event.key === "j" ? 1 : -1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeMachineLabel =
    selectedMachineId !== null ? (machines.get(selectedMachineId) ?? selectedMachineId) : null;
  const showMachineInRows = selectedMachineId === null && environments.length > 1;
  const onlineCount = environments.filter(({ environmentId }) =>
    connected.has(environmentId),
  ).length;
  const duration = (ms: number | null) => (ms === null ? null : formatWorkingDurationLabel(ms, m));
  const longestWait = duration(stats.longestWaitMs);
  const longestRun = duration(stats.longestRunMs);

  return (
    <div
      ref={scrollContainerRef}
      onScroll={(event) => rememberOverviewScroll(router, event.currentTarget.scrollTop, scopeKey)}
      className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain [scrollbar-gutter:stable]"
    >
      <div className="w-full px-4 py-3 lg:px-5">
        <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="truncate text-lg font-semibold tracking-tight">{gt`Overview`}</h1>
            <span className="text-xs text-muted-foreground tabular-nums">
              {gt`${plural({ count: totalCount }, { one: part`${{ count: totalCount }} thread`, other: part`${{ count: totalCount }} threads` })}`}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {selectedMachineId !== null && activeMachineLabel !== null ? (
              <Button
                variant="outline"
                size="xs"
                aria-label={gt`Clear machine filter: ${{ machine: activeMachineLabel }}`}
                onClick={() => selectMachine(null)}
              >
                <MachineDot connected={connected.has(selectedMachineId)} />
                <span className="max-w-32 truncate">{activeMachineLabel}</span>
                <XIcon aria-hidden />
              </Button>
            ) : null}
            <Button
              variant="secondary"
              size="xs"
              onClick={(event) => startNewThread(undefined, event.shiftKey)}
            >
              <PlusIcon aria-hidden />
              {gt`New thread`}
            </Button>
          </div>
        </header>

        <dl className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          <DeckStat
            label={gt`Waiting for you`}
            value={String(waiting.length)}
            detail={longestWait ? gt`Longest ${{ duration: longestWait }}` : null}
            tone={waiting.length > 0 ? "warning" : undefined}
          />
          <DeckStat
            label={gt`In progress`}
            value={String(running.length)}
            detail={longestRun ? gt`Longest ${{ duration: longestRun }}` : null}
            tone={running.length > 0 ? "success" : undefined}
          />
          <DeckStat
            label={gt`Average wait`}
            value={duration(stats.averageWaitMs) ?? "0"}
            detail={gt`Agents waiting on you`}
          />
          <DeckStat
            label={gt`Finished today`}
            value={String(stats.finishedToday)}
            detail={gt`Latest run per thread`}
          />
          <DeckStat
            label={gt`Machines`}
            value={`${onlineCount}/${environments.length}`}
            detail={onlineCount < environments.length ? gt`Some machines offline` : gt`All online`}
            tone={onlineCount < environments.length ? "destructive" : undefined}
          />
        </dl>

        <div className="mb-4 grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <DeckSection
            headingId={waitingHeadingId}
            title={gt`Waiting for you`}
            count={waiting.length}
            tone="warning"
            footer={
              waiting.length > 0 ? (
                <span className="hidden truncate text-2xs text-muted-foreground sm:inline">
                  {gt`J/K to move · Enter to open · E to settle`}
                </span>
              ) : null
            }
          >
            {waiting.length > 0 ? (
              <ul ref={waitingListRef} className="divide-y divide-border">
                {waiting.map(({ entry, project }) => (
                  <OverviewWaitingRow
                    key={entry.key}
                    entry={entry}
                    project={project}
                    machine={machines.get(entry.environmentId) ?? entry.environmentId}
                    showMachine={showMachineInRows || entry.offline}
                    supportsSettlement={serverConfigs.has(entry.environmentId)}
                    onSettle={settleThread}
                  />
                ))}
              </ul>
            ) : (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                {gt`Nothing waiting for you`}
              </p>
            )}
          </DeckSection>

          <div className="flex min-w-0 flex-col gap-3">
            {environments.length > 0 ? (
              <DeckSection
                headingId={machinesHeadingId}
                title={gt`Machines`}
                count={environments.length}
                tone="muted"
              >
                <ul className="divide-y divide-border">
                  {environments.map(({ environmentId, label }) => {
                    const counts = overview.countsByEnvironment.get(environmentId);
                    const selected = selectedMachineId === environmentId;
                    return (
                      <OverviewMachineRow
                        key={environmentId}
                        environmentId={environmentId}
                        label={label}
                        connected={connected.has(environmentId)}
                        running={counts?.running ?? 0}
                        waiting={counts?.waiting ?? 0}
                        selected={selected}
                        onSelect={() => selectMachine(selected ? null : environmentId)}
                      />
                    );
                  })}
                </ul>
              </DeckSection>
            ) : null}

            <DeckSection
              headingId={runningHeadingId}
              title={gt`In progress`}
              count={running.length}
              tone="success"
            >
              {running.length > 0 ? (
                <ul className="divide-y divide-border">
                  {running.map(({ entry, project }) => (
                    <OverviewRunningRow
                      key={entry.key}
                      entry={entry}
                      project={project}
                      machine={machines.get(entry.environmentId) ?? entry.environmentId}
                      showMachine={showMachineInRows || entry.offline}
                      longestMs={stats.longestRunMs ?? 0}
                    />
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-3 text-xs text-muted-foreground">{gt`No threads running`}</p>
              )}
            </DeckSection>
          </div>
        </div>

        {projects.length > 0 || ungrouped.entries.length > 0 ? (
          <DeckSection
            headingId={projectsHeadingId}
            title={gt`Projects`}
            count={projects.length}
            tone="muted"
          >
            <div className="divide-y divide-border">
              {projects.map(
                ({ group, entries, running: projectRunning, waiting: projectWaiting }) => (
                  <OverviewProjectRow
                    key={group.projectKey}
                    group={group}
                    entries={entries}
                    running={projectRunning}
                    waiting={projectWaiting}
                    machines={machines}
                    connected={connected}
                    showMachineInRows={showMachineInRows}
                    expanded={expandedProjectKeys.has(group.projectKey)}
                    onToggleExpanded={() => toggleProjectExpanded(group.projectKey)}
                    onNewThread={startNewThread}
                  />
                ),
              )}
              {ungrouped.entries.length > 0 ? (
                <OverviewProjectRow
                  {...ungrouped}
                  machines={machines}
                  connected={connected}
                  showMachineInRows={showMachineInRows}
                  expanded={expandedProjectKeys.has("__ungrouped__")}
                  onToggleExpanded={() => toggleProjectExpanded("__ungrouped__")}
                  onNewThread={startNewThread}
                />
              ) : null}
            </div>
          </DeckSection>
        ) : null}

        {bootstrapped && overview.groups.length === 0 ? <NoProjectsPrompt /> : null}
      </div>
    </div>
  );
}

export function ProjectOverviewPage() {
  const gt = useGT();
  const overview = useSidebarOverview();
  const contentArea = workspaceAreaProps("home", 1, gt`Overview`);

  return (
    <SidebarInset
      {...contentArea}
      ref={registerOverviewSurface}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <ProjectTabBar overview={overview} />
      <OverviewContent overview={overview} />
    </SidebarInset>
  );
}

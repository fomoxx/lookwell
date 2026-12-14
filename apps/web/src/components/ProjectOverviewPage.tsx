import { useAtomValue } from "@effect/atom-react";
import { Link, useRouter } from "@tanstack/react-router";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  canSnooze,
  isIndefiniteSnooze,
  snoozeWakeLabel,
} from "@t3tools/client-runtime/state/thread-settled";
import { formatWorkingDurationLabel } from "@t3tools/client-runtime/state/models";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { msg, useGT, useMessages, plural, part, type Msg } from "gt-react";
import {
  AlarmClockIcon,
  ClockIcon,
  ChevronDownIcon,
  LockKeyholeIcon,
  PencilIcon,
  Undo2Icon,
  ChartSplineIcon,
  MessageCircleQuestionIcon,
  ShieldCheckIcon,
  MailQuestionMarkIcon,
  ClockAlertIcon,
  CircleAlertIcon,
  BellRingIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  ActivityIcon,
  CpuIcon,
  CheckIcon,
  GitBranchIcon,
  PlusIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useFormattingLocale } from "../i18n/I18nProvider";
import { useClientSettings } from "../hooks/useSettings";
import { ThreadSnoozeMenu } from "./ThreadSnoozeMenu";
import { stackedThreadToast, toastManager } from "./ui/toast";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useNowMinute } from "../hooks/useNowMinute";
import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { useThreadActions } from "../hooks/useThreadActions";
import type { MessageResolver } from "../i18n/messages";
import { cn } from "../lib/utils";
import { workspaceAreaProps } from "../lib/workspaceFocus";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { openCommandPalette } from "../commandPaletteBus";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { useAllEnvironmentShellsBootstrapped, useServerConfigs } from "../state/entities";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../state/environments";
import { machineResourceReadingsAtom } from "../state/machineStatus";
import { displayedMachineSample } from "../state/machineStatus.logic";
import { useEnvironmentScopeDenied } from "../state/session";
import { buildThreadRouteParams } from "../threadRoutes";
import { formatRelativeElapsed, formatShortTimestamp } from "../timestampFormat";
import { MachineDot, MachinePercentage, OfflineMachineLabel } from "./MachineStatusMetrics";
import { LauncherMotionToggle } from "./OverviewLauncher";
import { ChartControls, OverviewCharts, WAIT_LABELS } from "./OverviewCharts";
import { NoProjectsPrompt } from "./NoProjectsHero";
import { PullRequestGlyph } from "./pullRequest/pullRequestIcons";
import {
  OVERVIEW_QUIET_AFTER_MS,
  overviewDeckStats,
  overviewElapsedMs,
  overviewLastSignal,
  overviewPageRows,
  overviewRunningTimestamp,
  overviewWaitingSince,
  overviewWaitKind,
  overviewWaitAge,
  type OverviewPeriod,
  type OverviewWaitFilter,
  type OverviewCategory,
  type OverviewEntry,
} from "./ProjectOverview.logic";
import { ProjectTabBar } from "./ProjectTabBar";
import {
  readOverviewScroll,
  registerOverviewSurface,
  rememberOverviewScroll,
} from "./projectOverviewNavigation";
import { Kbd } from "./ui/kbd";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { SidebarInset } from "./ui/sidebar";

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

const STATUS_MARKS = {
  input: [MessageCircleQuestionIcon, "text-info-foreground"],
  approval: [ShieldCheckIcon, "text-warning-foreground"],
  request: [MailQuestionMarkIcon, "text-info-foreground"],
  limited: [ClockAlertIcon, "text-destructive"],
  failed: [CircleAlertIcon, "text-destructive"],
  woke: [BellRingIcon, "text-success-foreground"],
  review: [CircleCheckIcon, "text-success-foreground"],
  followup: [CircleDashedIcon, "text-muted-foreground"],
  running: [ActivityIcon, "text-success-foreground"],
} as const;

type OverviewData = ReturnType<typeof useSidebarOverview>;

function OverviewRunningTime({ entry }: { entry: OverviewEntry }) {
  const gt = useGT();
  const m = useMessages();
  const now = useOverviewNow();
  const timestamp = overviewRunningTimestamp(entry.thread);
  if (!timestamp) return null;
  const elapsed = now - Date.parse(timestamp);
  const duration = formatWorkingDurationLabel(elapsed, m);
  return (
    <time
      dateTime={timestamp}
      className="shrink-0 whitespace-nowrap text-2xs text-muted-foreground tabular-nums"
    >
      {elapsed < 60_000 ? gt`Just started` : gt`Running for ${{ duration }}`}
    </time>
  );
}

function OverviewStatusMark({ category }: { category: OverviewCategory }) {
  if (category === "idle")
    return <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-muted-foreground/50" />;
  const [Icon, tone] = STATUS_MARKS[category];
  return <Icon aria-hidden className={cn("size-3.5 shrink-0", tone)} />;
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

function useOverviewNow() {
  const minute = useNowMinute();
  return Date.parse(`${minute}:00.000Z`);
}

function overviewDuration(ms: number, m: MessageResolver) {
  if (ms < 60_000) return `<${formatWorkingDurationLabel(60_000, m)}`;
  if (ms >= 86_400_000) return formatRelativeElapsed(ms, m).value;
  return formatWorkingDurationLabel(ms, m);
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
  tone: "waiting" | "running" | "later";
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-background",
        className,
      )}
    >
      <div
        className={cn(
          "flex min-h-9 shrink-0 items-center gap-2 px-3",
          tone === "later" ? "bg-info/5" : "bg-muted/30",
          !collapsed && "border-b border-border",
        )}
      >
        <h2 className="min-w-0 shrink-0">
          <button
            type="button"
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
            className="flex cursor-pointer items-center gap-1.5 rounded-sm py-1 text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            {tone === "later" ? (
              <AlarmClockIcon aria-hidden className="size-3.5 text-(--overview-ink)" />
            ) : null}
            <span id={headingId}>{title}</span>
            <span
              aria-hidden
              className={cn(
                "rounded-md px-1.5 text-2xs font-medium tabular-nums",
                count ? "bg-info/10 text-(--overview-ink)" : "text-muted-foreground",
              )}
            >
              {count}
            </span>
            <ChevronDownIcon
              aria-hidden
              className={cn(
                "size-3 text-muted-foreground",
                collapsed && "-rotate-90 rtl:rotate-90",
              )}
            />
          </button>
        </h2>
        {footer ? <div className="ms-auto min-w-0">{footer}</div> : null}
      </div>
      {collapsed ? null : children}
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
      <span className="flex max-w-[36%] min-w-0 items-center gap-1">
        <CpuIcon aria-hidden className="size-3 shrink-0" />
        <SharedTooltipTrigger
          label={thread.modelSelection.model}
          render={
            <span dir="auto" className="truncate">
              {thread.modelSelection.model}
            </span>
          }
        />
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

type OverviewActions = Pick<
  ReturnType<typeof useThreadActions>,
  "settleThread" | "snoozeThread" | "unsnoozeThread"
>;

function useOverviewTriage(entry: OverviewEntry, supported: boolean, actions: OverviewActions) {
  const gt = useGT();
  const m = useMessages();
  const [busy, setBusy] = useState(false);
  const denied = useEnvironmentScopeDenied(entry.environmentId, AuthOrchestrationOperateScope);
  const enabled = supported && !denied;
  const now = useOverviewNow();
  const allowSnooze = enabled && canSnooze(entry.thread, { now: new Date(now).toISOString() });
  const run = async (title: string, action: () => Promise<AtomCommandResult<unknown, unknown>>) => {
    if (!enabled || busy) return;
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    }
  };
  return {
    enabled,
    allowSnooze,
    busy,
    settle: () => void run(gt`Failed to settle thread`, () => actions.settleThread(entry.ref)),
    snooze: (until: string) =>
      void run(gt`Failed to snooze thread`, () => actions.snoozeThread(entry.ref, until)),
    wake: () => void run(gt`Failed to wake thread`, () => actions.unsnoozeThread(entry.ref)),
  };
}

function OverviewLaterRow({
  entry,
  until,
  project,
  machine,
  showMachine,
  supported,
  actions,
}: {
  entry: OverviewEntry;
  until: string;
  project: string | undefined;
  machine: string;
  showMachine: boolean;
  supported: boolean;
  actions: OverviewActions;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useOverviewNow();
  const locale = useFormattingLocale();
  const format = useClientSettings((settings) => settings.timestampFormat);
  const { enabled, allowSnooze, busy, snooze, wake } = useOverviewTriage(entry, supported, actions);
  const manual = isIndefiniteSnooze(until);
  const date = new Date(until);
  const today = new Date(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(today.getDate() + 1);
  const day =
    date.toDateString() === today.toDateString()
      ? m(msg("Today"))
      : date.toDateString() === tomorrow.toDateString()
        ? m(msg("Tomorrow"))
        : date.toLocaleDateString(locale, {
            month: "short",
            day: "numeric",
            ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
          });
  const title = entry.thread.title;
  return (
    <li
      data-overview-later-row=""
      className="group/later flex min-w-0 items-center gap-1 pe-2 hover:bg-sidebar-row-hover focus-within:bg-sidebar-row-hover"
    >
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(entry.ref)}
        preload={false}
        className="relative flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span
          aria-hidden
          className="absolute inset-y-0 start-[15px] w-px bg-border group-first/later:top-1/2 group-last/later:bottom-1/2"
        />
        <span
          aria-hidden
          className={cn(
            "relative size-[7px] shrink-0 rounded-full border border-muted-foreground/60 bg-background ring-2 ring-background",
            !manual && "border-(--overview-ink) bg-(--overview-ink)/75",
          )}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <SharedTooltipTrigger
              label={title}
              render={
                <span dir="auto" className="min-w-0 flex-1 truncate text-xs font-medium">
                  {title}
                </span>
              }
            />
            {manual ? (
              <span className="shrink-0 text-2xs text-muted-foreground">{gt`Manual wake`}</span>
            ) : (
              <time
                dateTime={until}
                className="shrink-0 text-2xs tabular-nums text-(--overview-ink)"
              >
                {day} {formatShortTimestamp(until, format, locale)}
              </time>
            )}
          </span>
          <span className="flex min-w-0 items-center gap-2 text-2xs text-muted-foreground">
            <OverviewThreadContext
              entry={entry}
              project={project}
              machine={machine}
              showMachine={showMachine}
            />
          </span>
        </span>
      </Link>
      {enabled ? (
        <div className="flex items-center gap-0.5 pointer-coarse:gap-4">
          {allowSnooze ? (
            <ThreadSnoozeMenu
              environmentId={entry.environmentId}
              label={gt`Reschedule wake`}
              disabled={busy}
              onSnooze={snooze}
            >
              <PencilIcon aria-hidden />
            </ThreadSnoozeMenu>
          ) : null}
          <SharedTooltipTrigger
            label={gt`Wake now`}
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                disabled={busy}
                aria-label={gt`Wake now`}
                onClick={wake}
              />
            }
          >
            <Undo2Icon aria-hidden />
          </SharedTooltipTrigger>
        </div>
      ) : null}
    </li>
  );
}

function OverviewWaitingRow({
  entry,
  project,
  machine,
  showMachine,
  shortcut,
  supported,
  actions,
}: {
  entry: OverviewEntry;
  project: string | undefined;
  machine: string;
  showMachine: boolean;
  shortcut: number | undefined;
  supported: boolean;
  actions: OverviewActions;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useOverviewNow();
  const { enabled, allowSnooze, busy, settle, snooze } = useOverviewTriage(
    entry,
    supported,
    actions,
  );
  const { thread, category } = entry;
  const waitedMs = overviewElapsedMs(overviewWaitingSince(entry), now);
  const waited = overviewDuration(waitedMs, m);
  const statusLabel =
    category === "running" || category === "idle" ? null : m(ACTION_LABELS[category]);
  return (
    <li className="flex min-w-0 items-center hover:bg-sidebar-row-hover focus-within:bg-sidebar-row-hover">
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(entry.ref)}
        preload={false}
        data-overview-waiting-row=""
        aria-keyshortcuts={shortcut ? String(shortcut) : undefined}
        onKeyDown={(event) => {
          if (
            event.key !== "e" ||
            event.repeat ||
            event.nativeEvent.isComposing ||
            event.metaKey ||
            event.ctrlKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          settle();
        }}
        className="block min-w-0 flex-1 ps-3 pe-1 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex items-center gap-2">
          <span aria-hidden className="hidden w-5 shrink-0 @xl/overview:block">
            {shortcut ? <Kbd>{shortcut}</Kbd> : null}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <OverviewStatusMark category={category} />
              <SharedTooltipTrigger
                label={thread.title}
                render={
                  <span
                    dir="auto"
                    className={cn(
                      "min-w-0 flex-1 truncate text-sm",
                      entry.seen ? "font-normal text-foreground/90" : "font-medium",
                    )}
                  >
                    {thread.title}
                  </span>
                }
              />
              {statusLabel ? (
                <span
                  className={cn(
                    "max-w-1/3 truncate rounded-md px-1.5 py-0.5 text-2xs font-medium",
                    category === "failed" || category === "limited"
                      ? "text-destructive bg-destructive/10"
                      : category === "review"
                        ? "text-success-foreground bg-success/10"
                        : category === "followup"
                          ? "text-muted-foreground"
                          : category === "input" || category === "request"
                            ? "text-info-foreground bg-info/10"
                            : "text-warning-foreground bg-warning/10",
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
            <div className="mt-0.5 flex min-w-0 items-center gap-2 ps-5.5 text-2xs text-muted-foreground">
              <OverviewThreadContext
                entry={entry}
                project={project}
                machine={machine}
                showMachine={showMachine}
              />
            </div>
          </div>
        </div>
      </Link>
      {enabled ? (
        <div className="flex shrink-0 items-center gap-0.5 pe-2 pointer-coarse:gap-4">
          {allowSnooze ? (
            <ThreadSnoozeMenu
              environmentId={entry.environmentId}
              label={gt`Revisit later`}
              shortcut="S"
              disabled={busy}
              onSnooze={snooze}
            >
              <ClockIcon aria-hidden />
            </ThreadSnoozeMenu>
          ) : (
            <SharedTooltipTrigger
              label={gt`This thread can't be snoozed right now.`}
              render={
                <span className="flex size-6 items-center justify-center text-muted-foreground/60" />
              }
            >
              <LockKeyholeIcon aria-hidden className="size-3" />
            </SharedTooltipTrigger>
          )}
          <SharedTooltipTrigger
            label={gt`Settle thread`}
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                disabled={busy}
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
}: {
  entry: OverviewEntry;
  project: string | undefined;
  machine: string;
  showMachine: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useOverviewNow();
  const { thread } = entry;
  const quietMs = overviewElapsedMs(overviewLastSignal(thread), now);
  const quiet = quietMs >= OVERVIEW_QUIET_AFTER_MS;
  const quietLabel = formatWorkingDurationLabel(quietMs, m);
  return (
    <li className="flex min-w-0 hover:bg-sidebar-row-hover focus-within:bg-sidebar-row-hover">
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(entry.ref)}
        preload={false}
        className="block min-w-0 flex-1 px-3 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex min-w-0 items-center gap-2">
          <OverviewStatusMark category="running" />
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
          <OverviewRunningTime entry={entry} />
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-2 ps-5.5 text-2xs text-muted-foreground">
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

function MachineLoad({
  environmentId,
  connected,
}: {
  environmentId: EnvironmentId;
  connected: boolean;
}) {
  const gt = useGT();
  const readings = useAtomValue(machineResourceReadingsAtom(environmentId));
  const sample = displayedMachineSample(readings, connected);
  if (!connected) {
    return (
      <span className="truncate text-end text-muted-foreground">
        <OfflineMachineLabel environmentId={environmentId} compact />
      </span>
    );
  }
  return (
    <span className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_5ch] items-center gap-x-1.5 gap-y-0.5 text-muted-foreground @min-[27rem]/machine:grid-cols-[repeat(2,auto_minmax(0,1fr)_5ch)]">
      {(["cpu", "memory"] as const).map((metric) => {
        const value = sample?.[metric] ?? null;
        return (
          <span key={metric} className="col-span-3 grid grid-cols-subgrid items-center">
            <span>{metric === "cpu" ? gt`CPU` : gt`RAM`}</span>
            <span aria-hidden className="h-1 overflow-hidden rounded-full bg-foreground/10">
              {value !== null && value > 0 ? (
                <span
                  className={cn(
                    "block h-full min-w-px rounded-full",
                    metric === "cpu" ? "bg-(--overview-ink)" : "bg-foreground/45",
                  )}
                  style={{ width: `${value * 100}%` }}
                />
              ) : null}
            </span>
            <span className="text-end">
              <MachinePercentage value={value} />
            </span>
          </span>
        );
      })}
    </span>
  );
}

function OverviewMachineChart({
  countsByEnvironment,
  selectedMachineId,
  connected,
  machines,
  onSelect,
}: {
  countsByEnvironment: OverviewData["countsByEnvironment"];
  selectedMachineId: EnvironmentId | null;
  connected: ReadonlySet<EnvironmentId>;
  machines: ReadonlyMap<EnvironmentId, string>;
  onSelect: (id: EnvironmentId) => void;
}) {
  const gt = useGT();
  const headingId = useId();
  const online = [...machines.keys()].filter((id) => connected.has(id)).length;
  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 items-stretch rounded-lg border border-border bg-card text-2xs tabular-nums"
    >
      <div className="sr-only text-muted-foreground @6xl/overview:not-sr-only @6xl/overview:flex @6xl/overview:shrink-0 @6xl/overview:items-center @6xl/overview:gap-1.5 @6xl/overview:border-e @6xl/overview:border-border/70 @6xl/overview:px-3">
        <h2 id={headingId} className="text-xs font-medium text-foreground">{gt`Machines`}</h2>
        <span>{machines.size}</span>
        <span className="ms-auto">
          {online === machines.size ? gt`All online` : gt`Some machines offline`}
        </span>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 snap-x snap-mandatory divide-x divide-border/70 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {[...machines].map(([id, label]) => {
          const { waiting, running } = countsByEnvironment.get(id) ?? {
            waiting: 0,
            running: 0,
          };
          const isOnline = connected.has(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={selectedMachineId === id}
              onClick={() => onSelect(id)}
              className="@container/machine grid min-w-[calc(100%_-_0.75rem)] flex-1 cursor-pointer snap-start grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] items-center gap-3 px-3 py-1.5 text-start outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-info/10 @2xl/overview:min-w-[calc(50%_-_0.375rem)] @4xl/overview:min-w-[min(17rem,33.33%)]"
            >
              <span className="flex min-w-0 flex-col gap-0.5 @min-[27rem]/machine:flex-row @min-[27rem]/machine:items-center @min-[27rem]/machine:gap-4">
                <span className="flex min-w-0 items-center gap-1.5">
                  <span
                    aria-hidden
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      isOnline ? "bg-(--overview-ink)" : "border border-muted-foreground",
                    )}
                  />
                  <SharedTooltipTrigger
                    label={label}
                    render={
                      <span className="truncate font-medium" dir="auto">
                        {label}
                      </span>
                    }
                  />
                  {isOnline ? <span className="sr-only">{gt`Online`}</span> : null}
                </span>
                <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
                  <span className="truncate">{gt`Running ${{ count: running }}`}</span>
                  <span className="truncate">{gt`${{ count: waiting }} waiting`}</span>
                </span>
              </span>
              <MachineLoad environmentId={id} connected={isOnline} />
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** The sidebar's New thread rules: one project starts there, several open the project picker. */
function useOverviewNewThread(groups: readonly SidebarProjectSnapshot[]) {
  const context = useHandleNewThread();
  return (shiftKey: boolean) => {
    const actionContext = {
      activeDraftThread: context.activeDraftThread,
      activeThread: context.activeThread ?? undefined,
      defaultProjectRef: context.defaultProjectRef,
      handleNewThread: context.handleNewThread,
    };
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
  const [showCharts, setShowCharts] = useLocalStorage(
    "t3code:overview:charts",
    true,
    Schema.Boolean,
  );
  const [period, setPeriod] = useState<OverviewPeriod>(7);
  const [waitFilter, setWaitFilter] = useState<OverviewWaitFilter | null>(null);
  const waitingHeadingId = useId();
  const runningHeadingId = useId();
  const laterHeadingId = useId();
  const environments = useEnvironmentIdentities();
  const connected = new Set(useConnectedEnvironmentIds());
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const serverConfigs = useServerConfigs();
  const { snoozeThread, unsnoozeThread, settleThread } = useThreadActions();
  const actions = { snoozeThread, unsnoozeThread, settleThread };
  const machines = new Map(environments.map(({ environmentId, label }) => [environmentId, label]));
  const { selectedMachineId, selectMachine } = overview;
  const rows = overviewPageRows(overview, { environmentId: selectedMachineId });
  const startNewThread = useOverviewNewThread(overview.groups);
  const { waiting, running, later, totalCount } = rows;
  const nextWake = later[0]?.until;
  const filtered =
    waitFilter === null
      ? waiting
      : waiting.filter(
          ({ entry }) =>
            overviewWaitKind(entry) === waitFilter || overviewWaitAge(entry, now) === waitFilter,
        );
  const activeFilter = filtered.length ? waitFilter : null;
  const visibleWaiting = activeFilter ? filtered : waiting;
  const stats = overviewDeckStats({ ...rows, waiting: visibleWaiting }, now);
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

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- queue shortcuts must work while focus rests on the page body, which React handlers never see
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.isComposing || event.shiftKey) return;
      const digit = /^[1-9]$/.test(event.key);
      if (!digit && event.key !== "j" && event.key !== "k" && event.key !== "s") return;
      if (isTypingTarget(event.target)) return;
      const list = waitingListRef.current;
      if (!list) return;
      const inside =
        event.target instanceof Node && scrollContainerRef.current?.contains(event.target);
      if (!inside && event.target !== document.body) return;
      if (event.key === "s") {
        if (event.repeat) return;
        const item =
          event.target === document.body
            ? list.firstElementChild
            : event.target instanceof Element
              ? event.target.closest("li")
              : null;
        const trigger = item?.querySelector<HTMLButtonElement>('button[aria-keyshortcuts="S"]');
        if (!trigger || !list.contains(trigger)) return;
        event.preventDefault();
        trigger.focus();
        trigger.click();
        return;
      }
      if (digit) {
        const row = list.querySelector<HTMLAnchorElement>(
          `[data-overview-waiting-row][aria-keyshortcuts="${event.key}"]`,
        );
        if (!row || event.repeat) return;
        event.preventDefault();
        row.click();
        return;
      }
      event.preventDefault();
      focusWaitingRow(list, event.key === "j" ? 1 : -1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const activeMachineLabel =
    selectedMachineId !== null ? (machines.get(selectedMachineId) ?? selectedMachineId) : null;
  const showMachineInRows = selectedMachineId === null && environments.length > 1;
  const duration = (ms: number | null) => (ms === null ? null : overviewDuration(ms, m));
  const longestWait = duration(stats.longestWaitMs);
  const longestRun = duration(stats.longestRunMs);

  return (
    <div
      ref={scrollContainerRef}
      onScroll={(event) => rememberOverviewScroll(router, event.currentTarget.scrollTop, scopeKey)}
      className="@container/overview min-h-0 flex-1 overflow-y-auto overscroll-y-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div className="w-full px-3 py-3 [--overview-ink:color-mix(in_oklab,var(--info)_70%,var(--foreground))] sm:px-4 lg:px-5">
        <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="truncate text-lg font-semibold tracking-tight">{gt`Overview`}</h1>
            <span className="text-xs text-muted-foreground tabular-nums">
              {gt`${plural({ count: totalCount }, { one: part`${{ count: totalCount }} thread`, other: part`${{ count: totalCount }} threads` })}`}
            </span>
            <span className="hidden items-center gap-1.5 text-xs text-muted-foreground tabular-nums @6xl/overview:inline-flex">
              <span className="size-1.5 rounded-full bg-success" />
              {gt`In progress`} {running.length}
              <span className="ms-1 size-1.5 rounded-full bg-(--overview-ink)" />
              {gt`Revisit later`} {later.length}
              <span className="ms-1 size-1.5 rounded-full bg-muted-foreground/60" />
              {gt`Idle`} {totalCount - waiting.length - running.length - later.length}
            </span>
          </div>
          {showCharts ? <ChartControls period={period} onPeriod={setPeriod} /> : null}
          <div className="flex flex-wrap items-center gap-2">
            {selectedMachineId !== null && activeMachineLabel !== null ? (
              <Button
                variant="outline"
                size="xs"
                aria-label={gt`Clear machine filter: ${{ machine: activeMachineLabel }}`}
                onClick={() => {
                  setWaitFilter(null);
                  selectMachine(null);
                }}
              >
                <MachineDot connected={connected.has(selectedMachineId)} />
                <span className="max-w-32 truncate">{activeMachineLabel}</span>
                <XIcon aria-hidden />
              </Button>
            ) : null}
            <LauncherMotionToggle />
            <Button
              variant={showCharts ? "secondary" : "ghost-muted"}
              size="xs"
              aria-pressed={showCharts}
              aria-label={gt`Charts`}
              onClick={() => {
                setShowCharts(!showCharts);
                setWaitFilter(null);
              }}
            >
              <ChartSplineIcon aria-hidden />
              <span className="hidden @xl/overview:inline">{gt`Charts`}</span>
            </Button>
            <Button
              variant="secondary"
              size="xs"
              onClick={(event) => startNewThread(event.shiftKey)}
            >
              <PlusIcon aria-hidden />
              {gt`New thread`}
            </Button>
          </div>
        </header>

        {showCharts ? (
          <OverviewCharts
            groups={overview.groups}
            environmentId={selectedMachineId}
            now={now}
            rows={rows}
            machines={machines}
            period={period}
            filter={activeFilter}
            onFilter={setWaitFilter}
          >
            {environments.length > 0 ? (
              <OverviewMachineChart
                countsByEnvironment={overview.countsByEnvironment}
                selectedMachineId={selectedMachineId}
                connected={connected}
                machines={machines}
                onSelect={(id) => {
                  setWaitFilter(null);
                  selectMachine(selectedMachineId === id ? null : id);
                }}
              />
            ) : null}
          </OverviewCharts>
        ) : null}

        <div className="mb-4 grid grid-cols-1 items-start gap-3 @4xl/overview:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <DeckSection
            headingId={waitingHeadingId}
            title={gt`Waiting for you`}
            count={visibleWaiting.length}
            tone="waiting"
            footer={
              waiting.length > 0 ? (
                <div className="flex items-center gap-2 truncate text-2xs text-muted-foreground tabular-nums">
                  {activeFilter ? (
                    <Button size="xs" variant="outline" onClick={() => setWaitFilter(null)}>
                      {m(WAIT_LABELS[activeFilter])} <XIcon aria-hidden />
                    </Button>
                  ) : null}
                  <span className="truncate">
                    {gt`Average wait`} {duration(stats.averageWaitMs)}
                  </span>
                  {longestWait ? (
                    <span className="hidden truncate @xl/overview:block">{gt`Longest ${{ duration: longestWait }}`}</span>
                  ) : null}
                </div>
              ) : null
            }
          >
            {waiting.length > 0 ? (
              <>
                <ul ref={waitingListRef} className="divide-y divide-border">
                  {visibleWaiting.map(({ entry, project }, index) => (
                    <OverviewWaitingRow
                      key={entry.key}
                      entry={entry}
                      project={project}
                      machine={machines.get(entry.environmentId) ?? entry.environmentId}
                      showMachine={showMachineInRows || entry.offline}
                      shortcut={index < 9 ? index + 1 : undefined}
                      supported={serverConfigs.has(entry.environmentId)}
                      actions={actions}
                    />
                  ))}
                </ul>
                <div className="hidden border-t border-border px-3 py-1.5 text-2xs text-muted-foreground @xl/overview:block">
                  {gt`1–9 to open · J/K to move · Enter to open · S to snooze · E to settle`}
                </div>
              </>
            ) : (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                {gt`Nothing waiting for you`}
              </p>
            )}
          </DeckSection>

          <div className="flex min-w-0 flex-col gap-3 @4xl/overview:sticky @4xl/overview:top-3">
            <DeckSection
              headingId={runningHeadingId}
              title={gt`In progress`}
              count={running.length}
              footer={
                longestRun ? (
                  <span className="text-2xs text-muted-foreground tabular-nums">{gt`Longest ${{ duration: longestRun }}`}</span>
                ) : null
              }
              tone="running"
              className="order-2 @4xl/overview:order-none"
            >
              {running.length > 0 ? (
                <ul className="divide-y divide-border overflow-y-auto [scrollbar-width:none] @4xl/overview:max-h-[32dvh] [&::-webkit-scrollbar]:hidden">
                  {running.map(({ entry, project }) => (
                    <OverviewRunningRow
                      key={entry.key}
                      entry={entry}
                      project={project}
                      machine={machines.get(entry.environmentId) ?? entry.environmentId}
                      showMachine={showMachineInRows || entry.offline}
                    />
                  ))}
                </ul>
              ) : (
                <p className="px-3 py-3 text-xs text-muted-foreground">{gt`No threads running`}</p>
              )}
            </DeckSection>
            <DeckSection
              headingId={laterHeadingId}
              title={gt`Revisit later`}
              count={later.length}
              tone="later"
              footer={
                nextWake && !isIndefiniteSnooze(nextWake) ? (
                  <span className="block truncate text-2xs tabular-nums text-muted-foreground">
                    {gt`Next in ${{ duration: snoozeWakeLabel(nextWake, { now: new Date(now).toISOString() }, m) }}`}
                  </span>
                ) : null
              }
            >
              {later.length ? (
                <ol className="overflow-y-auto [scrollbar-width:none] @4xl/overview:max-h-[42dvh] [&::-webkit-scrollbar]:hidden">
                  {later.map(({ entry, project, until }) => (
                    <OverviewLaterRow
                      key={entry.key}
                      entry={entry}
                      project={project}
                      until={until}
                      machine={machines.get(entry.environmentId) ?? entry.environmentId}
                      showMachine={showMachineInRows || entry.offline}
                      supported={serverConfigs.has(entry.environmentId)}
                      actions={actions}
                    />
                  ))}
                </ol>
              ) : (
                <p className="flex items-center gap-1.5 px-3 py-3 text-xs text-muted-foreground">
                  <ClockIcon aria-hidden className="size-3.5 shrink-0" />
                  {gt`Use the clock on a waiting thread to bring it back later.`}
                </p>
              )}
            </DeckSection>
          </div>
        </div>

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

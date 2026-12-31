import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useLocation, useRouter } from "@tanstack/react-router";
import { minuteTick } from "@t3tools/client-runtime/clock";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { useHostResources } from "../hooks/useHostResources";
import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { cn } from "../lib/utils";
import { openQuickLaunch } from "../quickLaunchBus";
import { UsageStatusStrip } from "./UsageStatusStrip";
import {
  useConnectedEnvironmentIds,
  useEnvironmentIdentities,
  useEnvironmentMachines,
} from "../state/environments";
import { overviewShortcutLabelAtom } from "../state/overviewKeybindings";
import { machineHeartbeatAtom, machineResourceReadingsAtom } from "../state/machineStatus";
import {
  displayedMachineSample,
  isMachineUsageHigh,
  recordMachineConnection,
  recordMachineHeartbeat,
  recordMachineResourceRead,
} from "../state/machineStatus.logic";
import { DeckStatusGlyph } from "./deck/statusLanguage";
import { useDeckNow } from "./deck/useDeckNow";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { MachineDashboard } from "./MachineDashboard";
import { MachinePercentage, MachineTrend, OfflineMachineLabel } from "./MachineStatusMetrics";
import {
  OVERVIEW_QUIET_AFTER_MS,
  overviewElapsedMs,
  overviewLastSignal,
} from "./ProjectOverview.logic";
import { isDeckPage, toggleQueue } from "./projectOverviewNavigation";
import { Popover, PopoverPopup, PopoverTrigger } from "./ui/popover";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { useSidebar } from "./ui/sidebar";

function MachineHeartbeatRecorder({
  environmentId,
  connected,
  visible,
}: {
  environmentId: EnvironmentId;
  connected: boolean;
  visible: boolean;
}) {
  const update = useAtomSet(machineHeartbeatAtom(environmentId));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- observes connection changes and samples the shared minute clock while visible
  useEffect(() => {
    if (!visible) {
      update((previous) => recordMachineConnection(previous, connected, Date.now()));
      return;
    }
    const record = () =>
      update((previous) => recordMachineHeartbeat(previous, connected, Date.now()));
    record();
    return minuteTick.subscribe(record);
  }, [connected, update, visible]);
  return null;
}

function MachineStatusSegment({
  environmentId,
  label,
  connected,
}: {
  environmentId: EnvironmentId;
  label: string;
  connected: boolean;
}) {
  const readingsAtom = machineResourceReadingsAtom(environmentId);
  const update = useAtomSet(readingsAtom);
  const readings = useAtomValue(readingsAtom);
  const query = useHostResources(environmentId, connected);
  const resource = query.isSuccess ? query.data : null;
  const receivedAt = query.dataUpdatedAt;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes resource availability and history for both views
  useEffect(() => {
    update((previous) => recordMachineResourceRead(previous, connected, resource, receivedAt));
  }, [connected, resource, receivedAt, update]);
  const latest = displayedMachineSample(readings, connected);
  const cpu = latest?.cpu ?? null;
  const memory = latest?.memory ?? null;
  const kind = useEnvironmentMachines().get(environmentId) ?? "server";
  return (
    <span className="flex min-w-0 items-center gap-1.5 px-2.5">
      <span className="relative flex shrink-0">
        <EnvironmentMachineIcon
          kind={kind}
          aria-hidden
          className={cn("size-3.5", !connected && "opacity-50")}
        />
        <span
          aria-hidden
          className={cn(
            "absolute -end-0.5 -bottom-0.5 size-1.5 rounded-full ring-1 ring-sidebar",
            connected ? "bg-success" : "bg-muted-foreground/60",
          )}
        />
      </span>
      <SharedTooltipTrigger
        label={label}
        render={
          <span className="min-w-[3ch] max-w-[14ch] truncate font-medium text-foreground">
            {label}
          </span>
        }
      />
      {connected ? (
        <>
          <span className="hidden @min-[110rem]/status:flex">
            <MachineTrend
              samples={readings.samples}
              metric="cpu"
              compact
              warning={isMachineUsageHigh(cpu)}
            />
          </span>
          <LevelBar value={cpu} />
          <MachinePercentage value={cpu} />
          <LevelBar value={memory} />
          <MachinePercentage value={memory} />
        </>
      ) : (
        <span className="shrink-0">
          <OfflineMachineLabel environmentId={environmentId} compact />
        </span>
      )}
    </span>
  );
}

/** A reading as a column of light, for a bar with no room to spell out what it measures. */
function LevelBar({ value }: { value: number | null }) {
  return (
    <span
      aria-hidden
      className="relative h-3 w-1 shrink-0 overflow-hidden rounded-xs bg-foreground/12 not-first:ms-1"
    >
      {value === null ? null : (
        <span
          className={cn(
            "absolute inset-x-0 bottom-0 transition-[height] duration-500 ease-out motion-reduce:transition-none",
            isMachineUsageHigh(value) ? "bg-warning" : "bg-foreground/65",
          )}
          style={{ height: `${Math.max(8, value * 100)}%` }}
        />
      )}
    </span>
  );
}

/** Who needs the user and who is working, on every page; a click trades places with Queue. */
function DeckSummarySegment() {
  const gt = useGT();
  const router = useRouter();
  const now = useDeckNow();
  const { threads, waitingCount } = useSidebarOverview();
  const shortcut = useAtomValue(overviewShortcutLabelAtom);
  const running = threads.filter((entry) => entry.category === "running");
  const quiet = running.filter(
    (entry) => overviewElapsedMs(overviewLastSignal(entry.thread), now) >= OVERVIEW_QUIET_AFTER_MS,
  ).length;
  const tallies = [
    { status: "input" as const, count: waitingCount, label: gt`Waiting for you` },
    { status: "running" as const, count: running.length, label: gt`In progress` },
    ...(quiet > 0 ? [{ status: "quiet" as const, count: quiet, label: gt`Gone quiet` }] : []),
  ];
  return (
    <SharedTooltipTrigger
      label={shortcut ? gt`Toggle Queue (${{ shortcut }})` : gt`Toggle Queue`}
      render={
        <button
          type="button"
          aria-label={tallies.map(({ label, count }) => `${label} ${count}`).join(" · ")}
          onClick={() => void toggleQueue(router)}
          className="flex h-full shrink-0 cursor-pointer items-center gap-2.5 border-e border-border px-3 text-2xs outline-none [-webkit-app-region:no-drag] hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      }
    >
      {tallies.map(({ status, count }) => (
        <span
          key={status}
          aria-hidden
          className={cn(
            "inline-flex items-center gap-1 font-semibold text-foreground tabular-nums",
            count === 0 && "opacity-45",
          )}
        >
          <DeckStatusGlyph status={status} className="size-3" />
          {count}
        </span>
      ))}
    </SharedTooltipTrigger>
  );
}

function MachineStatusFooter({
  environments,
  connectedIds,
}: {
  environments: ReturnType<typeof useEnvironmentIdentities>;
  connectedIds: ReadonlySet<EnvironmentId>;
}) {
  const gt = useGT();
  const router = useRouter();
  const onDeck = useLocation({ select: (location) => isDeckPage(location.pathname) });
  const overview = useSidebarOverview();
  const [openEnvironmentId, setOpenEnvironmentId] = useState<EnvironmentId | null>(null);
  const [footerElement, setFooterElement] = useState<HTMLElement | null>(null);

  const handleFilterMachine = (environmentId: EnvironmentId) => {
    setOpenEnvironmentId(null);
    if (onDeck && overview.selectedMachineId === environmentId) {
      overview.selectMachine(null);
      return;
    }
    if (router.state.location.pathname === "/") {
      overview.selectProject(null);
      overview.selectMachine(environmentId);
      return;
    }
    void router.navigate({ to: "/" }).then(() => {
      overview.selectProject(null);
      overview.selectMachine(environmentId);
    });
  };

  const handleNewThreadOnMachine = (environmentId: EnvironmentId) => {
    setOpenEnvironmentId(null);
    openQuickLaunch({ environmentId });
  };

  return (
    <footer
      ref={setFooterElement}
      data-machine-status-bar=""
      className="@container/status fixed inset-x-0 bottom-0 z-20 flex h-(--app-status-bar-height) items-stretch overflow-x-auto border-t border-border bg-sidebar text-muted-foreground [scrollbar-width:none]"
    >
      <DeckSummarySegment />
      <UsageStatusStrip />
      {/* Pushed to the end while there is room; past that the names give way, then the bar scrolls. */}
      <div className="ms-auto flex h-full min-w-0 shrink divide-x divide-border border-s border-border">
        {environments.map(({ environmentId, label }) => {
          const open = openEnvironmentId === environmentId;
          const active = onDeck && overview.selectedMachineId === environmentId;
          return (
            <Popover
              key={environmentId}
              open={open}
              onOpenChange={(nextOpen) => setOpenEnvironmentId(nextOpen ? environmentId : null)}
            >
              <PopoverTrigger
                render={
                  <button
                    type="button"
                    aria-label={gt`Machine status: ${{ machine: label }}`}
                    aria-pressed={active}
                    className={cn(
                      "flex h-full min-w-34 shrink cursor-pointer items-center text-2xs [-webkit-app-region:no-drag] hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
                      active && "bg-sidebar-row-active text-foreground",
                    )}
                  />
                }
              >
                <MachineStatusSegment
                  environmentId={environmentId}
                  label={label}
                  connected={connectedIds.has(environmentId)}
                />
              </PopoverTrigger>
              <PopoverPopup
                side="top"
                align="end"
                alignOffset={-8}
                anchor={footerElement ?? undefined}
                padding="compact"
                width="wide"
              >
                <MachineDashboard
                  environments={environments}
                  connectedIds={connectedIds}
                  open={open}
                  focusedEnvironmentId={environmentId}
                  selectedMachineId={overview.selectedMachineId}
                  onDeck={onDeck}
                  onFilterMachine={handleFilterMachine}
                  onNewThreadOnMachine={handleNewThreadOnMachine}
                />
              </PopoverPopup>
            </Popover>
          );
        })}
      </div>
    </footer>
  );
}

export function MachineStatusBar({ visible }: { visible: boolean }) {
  const environments = useEnvironmentIdentities();
  const connectedIds = new Set(useConnectedEnvironmentIds());
  const { isMobile } = useSidebar();
  const showStatusBar = visible && !isMobile && environments.length > 0;
  return (
    <>
      {environments.map(({ environmentId }) => (
        <MachineHeartbeatRecorder
          key={environmentId}
          environmentId={environmentId}
          connected={connectedIds.has(environmentId)}
          visible={showStatusBar}
        />
      ))}
      {showStatusBar ? (
        <MachineStatusFooter environments={environments} connectedIds={connectedIds} />
      ) : null}
    </>
  );
}

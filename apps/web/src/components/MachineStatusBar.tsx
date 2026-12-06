import { useAtomSet, useAtomValue } from "@effect/atom-react";
import { useLocation, useRouter } from "@tanstack/react-router";
import { minuteTick } from "@t3tools/client-runtime/clock";
import type { EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useState } from "react";

import { useHostResources } from "../hooks/useHostResources";
import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { cn } from "../lib/utils";
import { openQuickLaunch } from "../quickLaunchBus";
import { UsageStatusStrip } from "./UsageStatusStrip";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../state/environments";
import { machineHeartbeatAtom, machineResourceReadingsAtom } from "../state/machineStatus";
import {
  displayedMachineSample,
  isMachineUsageHigh,
  recordMachineConnection,
  recordMachineHeartbeat,
  recordMachineResourceRead,
} from "../state/machineStatus.logic";
import { MachineDashboard } from "./MachineDashboard";
import {
  MachineDot,
  MachinePercentage,
  MachineTrend,
  OfflineMachineLabel,
} from "./MachineStatusMetrics";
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
  return (
    <span className="flex shrink-0 items-center gap-2 px-3">
      <MachineDot connected={connected} />
      <SharedTooltipTrigger
        label={label}
        render={
          <span className="max-w-[12ch] truncate font-semibold text-foreground">{label}</span>
        }
      />
      {connected ? (
        <>
          <MachineTrend
            samples={readings.samples}
            metric="cpu"
            compact
            warning={isMachineUsageHigh(cpu)}
          />
          <MachinePercentage value={cpu} />
          <span aria-hidden className="-mx-1">
            ·
          </span>
          <MachinePercentage value={memory} />
        </>
      ) : (
        <span>
          <OfflineMachineLabel environmentId={environmentId} compact />
        </span>
      )}
    </span>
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
  const onOverview = useLocation({ select: (location) => location.pathname === "/" });
  const overview = useSidebarOverview();
  const [openEnvironmentId, setOpenEnvironmentId] = useState<EnvironmentId | null>(null);
  const [footerElement, setFooterElement] = useState<HTMLElement | null>(null);

  const handleFilterMachine = (environmentId: EnvironmentId) => {
    setOpenEnvironmentId(null);
    if (onOverview && overview.selectedMachineId === environmentId) {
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
      className="fixed inset-x-0 bottom-0 z-20 flex h-(--app-status-bar-height) items-stretch justify-end overflow-x-auto border-t border-border bg-sidebar text-muted-foreground [scrollbar-width:none]"
    >
      <UsageStatusStrip />
      <div className="flex h-full w-max shrink-0 divide-x divide-border">
        {environments.map(({ environmentId, label }) => {
          const open = openEnvironmentId === environmentId;
          const active = onOverview && overview.selectedMachineId === environmentId;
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
                      "flex h-full shrink-0 cursor-pointer items-center text-2xs [-webkit-app-region:no-drag] hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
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
                  onOverview={onOverview}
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

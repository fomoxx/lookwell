import { useAtomValue } from "@effect/atom-react";
import { AuthDiagnosticsReadScope, type EnvironmentId } from "@t3tools/contracts";
import { useGT, useLocale, useMessages } from "gt-react";

import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { cn } from "../lib/utils";
import {
  machineHeartbeatAtom,
  machineResourceHistory,
  machineResourceReadingsAtom,
} from "../state/machineStatus";
import {
  EMPTY_MACHINE_HEARTBEAT,
  MACHINE_HEARTBEAT_LIMIT,
  displayedMachineSample,
  isMachineUsageHigh,
} from "../state/machineStatus.logic";
import { useEnvironmentQuery } from "../state/query";
import { useEnvironmentScope } from "../state/session";
import {
  MachineDot,
  MachinePercentage,
  MachineTrend,
  OfflineMachineLabel,
} from "./MachineStatusMetrics";
import { Button } from "./ui/button";
import { PopoverTitle } from "./ui/popover";

const HOUR_MS = 60 * 60_000;

function MachineResourceSummary({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const locale = useLocale();
  const messages = useMessages();
  const canRead = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const { data, isPending, isSuccess } = useEnvironmentQuery(
    canRead
      ? machineResourceHistory({ environmentId, input: { windowMs: HOUR_MS, bucketMs: HOUR_MS } })
      : null,
    messages,
  );
  if (!canRead || isPending) return null;
  const hour = data?.buckets[0];
  const percent = new Intl.NumberFormat(locale, { style: "percent" });
  return (
    <div className="text-muted-foreground">
      {isSuccess && hour && hour.maxProcessCount > 0
        ? gt`T3 CPU · Last hour · average ${{ average: percent.format(hour.avgCpuPercent / 100) }} · peak ${{ peak: percent.format(hour.maxCpuPercent / 100) }}`
        : gt`T3 CPU · No data`}
    </div>
  );
}

function MachineHeartbeat({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const states =
    useAtomValue(machineHeartbeatAtom(environmentId), (value) => value?.states) ??
    EMPTY_MACHINE_HEARTBEAT;
  const online = states.filter((state) => state === "online").length;
  const offline = states.filter((state) => state === "offline").length;
  const paths = { online: "", offline: "", missing: "" };
  for (const [index, state] of states.entries()) {
    paths[state ?? "missing"] += `M${index * 3 + 1} 0.75v10.5`;
  }
  return (
    <svg
      role="img"
      aria-label={gt`${{ online }} min online · ${{ offline }} min offline · ${{ missing: MACHINE_HEARTBEAT_LIMIT - online - offline }} min without data`}
      className="h-3 w-full min-w-16 max-w-40"
      viewBox={`0 0 ${MACHINE_HEARTBEAT_LIMIT * 3} 12`}
      preserveAspectRatio="none"
    >
      <g fill="none" strokeWidth="1.5" strokeLinecap="round">
        <path className="stroke-success" d={paths.online} />
        <path className="stroke-muted-foreground/55" d={paths.offline} />
        <path className="stroke-muted-foreground/20" d={paths.missing} />
      </g>
    </svg>
  );
}

function DashboardMachineRow({
  environmentId,
  label,
  connected,
  running,
  waiting,
  loadHistory,
  focused,
  filtered,
  onFilter,
  onNewThread,
}: {
  environmentId: EnvironmentId;
  label: string;
  connected: boolean;
  running: number;
  waiting: number;
  loadHistory: boolean;
  focused: boolean;
  filtered: boolean;
  onFilter: () => void;
  onNewThread: () => void;
}) {
  const gt = useGT();
  const readings = useAtomValue(machineResourceReadingsAtom(environmentId));
  const latest = displayedMachineSample(readings, connected);
  return (
    <tr
      className={cn(
        "border-t border-border [&>td]:px-2 [&>td]:py-2 [&>td:first-child]:ps-0 [&>td:last-child]:pe-0",
        focused && "bg-muted/35",
      )}
    >
      <td>
        <div className="flex items-center gap-1.5 font-semibold break-all">
          <MachineDot connected={connected} />
          {label}
        </div>
        <div className="ps-3 text-2xs text-muted-foreground">
          {connected ? gt`Online` : <OfflineMachineLabel environmentId={environmentId} />}
          {connected && loadHistory ? (
            <MachineResourceSummary environmentId={environmentId} />
          ) : null}
        </div>
      </td>
      {(["cpu", "memory"] as const).map((metric) => {
        const value = latest?.[metric] ?? null;
        return (
          <td key={metric}>
            <div className="flex items-center gap-2 font-medium">
              <MachineTrend
                samples={readings.samples}
                metric={metric}
                warning={isMachineUsageHigh(value)}
              />
              <MachinePercentage value={value} />
            </div>
          </td>
        );
      })}
      <td>{gt`Running ${{ running }} · Waiting for you ${{ waiting }}`}</td>
      <td>
        <MachineHeartbeat environmentId={environmentId} />
      </td>
      <td>
        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
          <Button
            variant={filtered ? "secondary" : "ghost-muted"}
            size="micro"
            aria-label={
              filtered
                ? gt`Clear machine filter: ${{ machine: label }}`
                : gt`View threads on ${{ machine: label }}`
            }
            onClick={onFilter}
          >
            {filtered ? gt`Clear filter` : gt`View threads`}
          </Button>
          <Button
            variant="secondary"
            size="micro"
            disabled={!connected}
            aria-label={gt`New thread on ${{ machine: label }}`}
            onClick={onNewThread}
          >
            {gt`New thread`}
          </Button>
        </div>
      </td>
    </tr>
  );
}

export function MachineDashboard({
  environments,
  connectedIds,
  open,
  focusedEnvironmentId,
  selectedMachineId,
  onOverview,
  onFilterMachine,
  onNewThreadOnMachine,
}: {
  environments: readonly { environmentId: EnvironmentId; label: string }[];
  connectedIds: ReadonlySet<EnvironmentId>;
  open: boolean;
  focusedEnvironmentId: EnvironmentId | null;
  selectedMachineId: EnvironmentId | null;
  onOverview: boolean;
  onFilterMachine: (environmentId: EnvironmentId) => void;
  onNewThreadOnMachine: (environmentId: EnvironmentId) => void;
}) {
  const gt = useGT();
  const { countsByEnvironment } = useSidebarOverview();
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <PopoverTitle>{gt`Machines`}</PopoverTitle>
        <span className="text-xs text-muted-foreground">{gt`Usage trends · Last 10 minutes`}</span>
      </div>
      <table className="w-full text-start text-xs">
        <thead>
          <tr className="text-muted-foreground [&>th]:px-2 [&>th]:pb-1.5 [&>th]:text-start [&>th]:font-medium [&>th:first-child]:ps-0 [&>th:last-child]:pe-0">
            <th scope="col">{gt`Machine`}</th>
            <th scope="col">{gt`CPU`}</th>
            <th scope="col">{gt`Memory`}</th>
            <th scope="col">{gt`Threads`}</th>
            <th scope="col">{gt`Heartbeat · Last hour`}</th>
            <th scope="col" className="text-end">
              <span className="sr-only">{gt`Actions`}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {environments.map(({ environmentId, label }) => (
            <DashboardMachineRow
              key={environmentId}
              environmentId={environmentId}
              label={label}
              connected={connectedIds.has(environmentId)}
              running={countsByEnvironment.get(environmentId)?.running ?? 0}
              waiting={countsByEnvironment.get(environmentId)?.waiting ?? 0}
              loadHistory={open}
              focused={focusedEnvironmentId === environmentId}
              filtered={onOverview && selectedMachineId === environmentId}
              onFilter={() => onFilterMachine(environmentId)}
              onNewThread={() => onNewThreadOnMachine(environmentId)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

import { useAtomValue } from "@effect/atom-react";
import { AuthDiagnosticsReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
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
import { useEnvironmentMachines } from "../state/environments";
import { useEnvironmentQuery } from "../state/query";
import { useEnvironmentScope } from "../state/session";
import { DeckStatusGlyph } from "./deck/statusLanguage";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { MachinePercentage, MachineTrend, OfflineMachineLabel } from "./MachineStatusMetrics";
import { Button } from "./ui/button";
import { PopoverTitle } from "./ui/popover";

const HOUR_MS = 60 * 60_000;
const HISTORY_BUCKET_MS = 2 * 60_000;
const CHART = { width: 160, height: 28 };

function MachineResourceSummary({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const locale = useLocale();
  const messages = useMessages();
  const canRead = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const { data, isPending, isSuccess } = useEnvironmentQuery(
    canRead
      ? machineResourceHistory({
          environmentId,
          input: { windowMs: HOUR_MS, bucketMs: HISTORY_BUCKET_MS },
        })
      : null,
    messages,
  );
  if (!canRead || isPending) return null;
  const buckets = (data?.buckets ?? []).filter((bucket) => bucket.maxProcessCount > 0);
  if (!isSuccess || !data || buckets.length === 0) {
    return <div className="text-2xs text-muted-foreground">{gt`T3 CPU · No data`}</div>;
  }
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 });
  const average = buckets.reduce((sum, bucket) => sum + bucket.avgCpuPercent, 0) / buckets.length;
  const peak = Math.max(...buckets.map((bucket) => bucket.maxCpuPercent));
  const end = DateTime.toEpochMillis(data.readAt);
  const bars = buckets.map((bucket) => {
    const x = CHART.width * (1 - (end - DateTime.toEpochMillis(bucket.startedAt)) / data.windowMs);
    const tall = (value: number) => (value / Math.max(1, peak)) * (CHART.height - 1);
    return {
      x: Math.max(0, x),
      average: tall(bucket.avgCpuPercent),
      peak: tall(bucket.maxCpuPercent),
    };
  });
  const slot = CHART.width / Math.max(1, data.windowMs / data.bucketMs);
  return (
    <div className="flex flex-col gap-1">
      <svg
        aria-hidden
        viewBox={`0 0 ${CHART.width} ${CHART.height}`}
        preserveAspectRatio="none"
        className="h-7 w-full"
      >
        {bars.map((bar) => (
          <g key={bar.x}>
            <rect
              className="fill-foreground/18"
              x={bar.x}
              width={Math.max(1, slot - 1)}
              y={CHART.height - bar.peak}
              height={bar.peak}
            />
            <rect
              className="fill-foreground/65"
              x={bar.x}
              width={Math.max(1, slot - 1)}
              y={CHART.height - bar.average}
              height={bar.average}
            />
          </g>
        ))}
      </svg>
      <div className="text-2xs text-muted-foreground tabular-nums">
        {gt`T3 CPU · Last hour · average ${{ average: percent.format(average / 100) }} · peak ${{ peak: percent.format(peak / 100) }}`}
      </div>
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
      className="h-2 w-full min-w-16"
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
  const kind = useEnvironmentMachines().get(environmentId) ?? "server";
  return (
    <tr
      className={cn(
        "border-t border-border align-middle [&>td]:px-2.5 [&>td]:py-2.5",
        focused && "bg-foreground/5",
      )}
    >
      <td>
        <div className="flex items-center gap-2.5">
          <span className="relative flex">
            <EnvironmentMachineIcon
              kind={kind}
              aria-hidden
              className={cn("size-5", !connected && "opacity-50")}
            />
            <span
              aria-hidden
              className={cn(
                "absolute -end-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-popover",
                connected ? "bg-success" : "bg-muted-foreground/60",
              )}
            />
          </span>
          <div className="min-w-0">
            <div className="font-semibold wrap-anywhere">{label}</div>
            <div className="text-2xs text-muted-foreground">
              {connected ? gt`Online` : <OfflineMachineLabel environmentId={environmentId} />}
            </div>
          </div>
        </div>
      </td>
      {(["cpu", "memory"] as const).map((metric) => {
        const value = latest?.[metric] ?? null;
        return (
          <td key={metric}>
            <div className="flex w-28 flex-col gap-1">
              <span className="font-semibold">
                <MachinePercentage value={value} />
              </span>
              <MachineTrend
                samples={readings.samples}
                metric={metric}
                warning={isMachineUsageHigh(value)}
              />
            </div>
          </td>
        );
      })}
      <td className="min-w-32">
        <div className="flex flex-col gap-1.5">
          {connected && loadHistory ? (
            <MachineResourceSummary environmentId={environmentId} />
          ) : null}
          <MachineHeartbeat environmentId={environmentId} />
        </div>
      </td>
      <td className="whitespace-nowrap tabular-nums">
        <span className="sr-only">{gt`Running ${{ running }} · Waiting for you ${{ waiting }}`}</span>
        <span aria-hidden className="flex flex-col gap-1 text-2xs text-muted-foreground">
          <span className={cn("flex items-center gap-1.5", running === 0 && "opacity-50")}>
            <DeckStatusGlyph status="running" className="size-3" />
            {running}
          </span>
          <span
            className={cn(
              "flex items-center gap-1.5",
              waiting === 0 ? "opacity-50" : "font-semibold text-foreground",
            )}
          >
            <DeckStatusGlyph status="input" className="size-3" />
            {waiting}
          </span>
        </span>
      </td>
      <td>
        <div className="flex flex-col items-stretch gap-1 whitespace-nowrap">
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
  onDeck,
  onFilterMachine,
  onNewThreadOnMachine,
}: {
  environments: readonly { environmentId: EnvironmentId; label: string }[];
  connectedIds: ReadonlySet<EnvironmentId>;
  open: boolean;
  focusedEnvironmentId: EnvironmentId | null;
  selectedMachineId: EnvironmentId | null;
  onDeck: boolean;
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
      <table className="-mx-2.5 w-[calc(100%+var(--spacing)*5)] table-fixed text-start text-xs">
        <thead>
          <tr className="text-muted-foreground text-2xs [&>th]:px-2.5 [&>th]:pb-1.5 [&>th]:text-start [&>th]:font-medium [&>th]:whitespace-nowrap">
            <th scope="col" className="w-38">{gt`Machine`}</th>
            <th scope="col" className="w-33">{gt`CPU`}</th>
            <th scope="col" className="w-33">{gt`Memory`}</th>
            <th scope="col">{gt`Heartbeat · Last hour`}</th>
            <th scope="col" className="w-16">{gt`Threads`}</th>
            <th scope="col" className="w-28 text-end">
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
              filtered={onDeck && selectedMachineId === environmentId}
              onFilter={() => onFilterMachine(environmentId)}
              onNewThread={() => onNewThreadOnMachine(environmentId)}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useLocale, plural, part } from "gt-react";
import { useSyncExternalStore } from "react";

import { LIVE_REFRESH_MIN_INTERVAL_MS } from "../hooks/useLiveRefresh";
import { cn } from "../lib/utils";
import { machineHeartbeatAtom } from "../state/machineStatus";
import {
  MACHINE_USAGE_HIGH,
  isMachineUsageHigh,
  latestMachineSample,
  machineTrendRuns,
  type MachineSampleRing,
} from "../state/machineStatus.logic";
import { machineTrendClock } from "../state/machineTrendClock";

export function MachineDot({ connected }: { connected: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-1.5 shrink-0 rounded-full",
        connected ? "bg-success" : "border border-muted-foreground",
      )}
    />
  );
}

export function OfflineMachineLabel({
  environmentId,
  compact = false,
}: {
  environmentId: EnvironmentId;
  compact?: boolean;
}) {
  const gt = useGT();
  const heartbeat = useAtomValue(machineHeartbeatAtom(environmentId));
  const minutes = heartbeat?.offlineMinutes;
  const lowerBound = heartbeat?.offlineIsLowerBound;
  if (compact) {
    if (!minutes) return gt`Offline`;
    return lowerBound ? gt`Offline at least ${{ minutes }} min` : gt`Offline ${{ minutes }} min`;
  }
  if (!minutes) return gt`Offline · status as of last connection`;
  return lowerBound
    ? gt`Offline at least ${plural({ minutes }, { one: part`${{ minutes }} minute`, other: part`${{ minutes }} minutes` })} · status as of last connection`
    : gt`Offline ${plural({ minutes }, { one: part`${{ minutes }} minute`, other: part`${{ minutes }} minutes` })} · status as of last connection`;
}

export function MachinePercentage({ value }: { value: number | null }) {
  const gt = useGT();
  const locale = useLocale();
  return (
    <span className={cn("tabular-nums", isMachineUsageHigh(value) && "text-warning-foreground")}>
      {value === null ? (
        <span role="img" aria-label={gt`Unavailable`}>
          {/* oxlint-disable-next-line t3code/no-em-dash-copy -- placeholder for an unavailable numeric measurement */}
          —
        </span>
      ) : (
        new Intl.NumberFormat(locale, { style: "percent" }).format(value)
      )}
    </span>
  );
}

export function MachineTrend({
  samples,
  metric,
  compact = false,
  warning,
}: {
  samples: MachineSampleRing;
  metric: "cpu" | "memory";
  compact?: boolean;
  warning: boolean;
}) {
  const width = compact ? 40 : 112;
  const height = compact ? 12 : 28;
  const latest = latestMachineSample(samples);
  const now = useSyncExternalStore(
    machineTrendClock.subscribe,
    machineTrendClock.getSnapshot,
    machineTrendClock.getSnapshot,
  );
  const runs = machineTrendRuns(samples, metric, now, LIVE_REFRESH_MIN_INTERVAL_MS);
  return (
    <svg aria-hidden className="shrink-0 text-foreground/70" width={width} height={height}>
      {compact ? null : (
        <g fill="none" className="stroke-foreground/12">
          <path d={`M0 ${height - 0.5}H${width}M0.5 0V${height}M${width / 2} 0V${height}`} />
          {/* Where a reading starts to count as high. */}
          <path
            d={`M0 ${1 + (height - 2) * (1 - MACHINE_USAGE_HIGH)}H${width}`}
            className="stroke-warning/60"
            strokeDasharray="3 3"
          />
        </g>
      )}
      {runs.map((pointsInRun, index) => {
        const run = pointsInRun.map(([position, usage]) => [
          1 + (width - 2) * position,
          1 + (height - 2) * (1 - usage),
        ]);
        const key = pointsInRun[0]![2];
        const first = run[0]!;
        const last = run.at(-1)!;
        const accent = warning && latest?.[metric] != null && index === runs.length - 1;
        const points = run.map(([x, y]) => `${x},${y}`).join(" ");
        return run.length === 1 ? (
          <circle
            key={key}
            className={accent ? "text-warning-foreground" : undefined}
            fill="currentColor"
            r="0.75"
            cx={first[0]}
            cy={first[1]}
          />
        ) : (
          <g key={key} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <polygon
              points={`${first[0]},${height} ${points} ${last[0]},${height}`}
              fill="currentColor"
              fillOpacity="0.1"
            />
            <polyline points={points} fill="none" stroke="currentColor" />
            {accent ? (
              <polyline
                className="text-warning-foreground"
                points={`${run.at(-2)!.join(",")} ${last.join(",")}`}
                fill="none"
                stroke="currentColor"
              />
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

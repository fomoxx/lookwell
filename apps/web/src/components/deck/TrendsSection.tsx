import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { enumerateDays, enumerateHourStarts, makeWindow } from "@t3tools/shared/usageFormat";
import { useGT, useMessages } from "gt-react";
import { useId, useState } from "react";

import { cn } from "../../lib/utils";
import type { SidebarProjectSnapshot } from "../../sidebarProjectGrouping";
import { useDelegatedUnderParent, useQuietThreadShells } from "../../state/entities";
import { useUsage } from "../../state/usage";
import {
  overviewActivity,
  overviewBreakdown,
  overviewHourlyEnd,
  overviewRhythm,
  type OverviewDimension,
  type OverviewPeriod,
  type OverviewRows,
} from "../ProjectOverview.logic";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { providersWithUsage } from "../usage/usageProviders";
import { WINDOW_OPTIONS } from "../usage/usageShortcuts";
import { BreakdownPanel } from "./BreakdownPanel";
import { RhythmPanel } from "./RhythmPanel";
import { type ThroughputSample, ThroughputPanel } from "./ThroughputPanel";
import { TokensPanel } from "./TokensPanel";

const NO_PROVIDERS: ThroughputSample["byProvider"] = new Map();

type TrendsProps = {
  rows: OverviewRows;
  now: number;
  groups: readonly SidebarProjectSnapshot[];
  environmentId: EnvironmentId | null;
  machines: ReadonlyMap<EnvironmentId, string>;
};

/** Remounted for each window, so its usage request stays put while the minute clock ticks. */
function TrendPanels({
  rows,
  now,
  groups,
  environmentId,
  machines,
  period,
  dimension,
  onDimension,
}: TrendsProps & {
  period: OverviewPeriod;
  dimension: OverviewDimension;
  onDimension: (next: OverviewDimension) => void;
}) {
  const gt = useGT();
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const [usageWindow] = useState(() =>
    period === 1
      ? makeWindow(period, new Date(overviewHourlyEnd(now)), "hour")
      : makeWindow(period, new Date(now)),
  );
  const { points, completed } = overviewActivity({
    threads,
    delegatedUnderParent,
    environmentId,
    now,
    period,
  });
  const { merged, selectedEnvironments, isPartial } = useUsage(
    usageWindow,
    environmentId === null ? null : new Set([environmentId]),
  );
  const loading = selectedEnvironments.some((env) => env.isPending);
  const partial =
    selectedEnvironments.length === 0 ||
    isPartial ||
    merged.contractMismatches.length > 0 ||
    selectedEnvironments.some(
      (env) =>
        !env.summary ||
        env.error ||
        env.summary.sources.some(
          (source) => source.status === "partial" || source.status === "failed",
        ),
    );
  const hasUsage = merged.records > 0;
  const buckets =
    usageWindow.sinceTime && usageWindow.untilTime
      ? enumerateHourStarts(usageWindow.sinceTime, usageWindow.untilTime).map((hour) =>
          merged.hourly.find((row) => row.hourStart === hour),
        )
      : enumerateDays(usageWindow.sinceDay, usageWindow.untilDay).map((day) =>
          merged.daily.find((row) => row.day === day),
        );
  const samples = points.map((point, index): ThroughputSample => {
    const bucket = buckets[index];
    return {
      at: point.start,
      created: point.created,
      completed: point.completed,
      failed: point.failed,
      tokens: bucket?.totalTokens ?? 0,
      costUsd: bucket?.costUsd ?? 0,
      byProvider: bucket?.byProvider ?? NO_PROVIDERS,
    };
  });
  const days = Math.max(7, period);
  const detail = gt`Latest run per loaded thread, including settled threads`;
  return (
    <div data-overview-charts="" className="grid grid-cols-1 gap-3 @4xl/overview:grid-cols-12">
      <ThroughputPanel
        className="@4xl/overview:col-span-7"
        samples={samples}
        period={period}
        providers={providersWithUsage(merged.providers)}
        hasUsage={hasUsage}
        usageStatus={
          loading
            ? gt`Loading usage…`
            : partial
              ? gt`Usage unavailable`
              : gt`No activity in this window.`
        }
        totalCost={partial || merged.costQuality.unpricedShare > 0 ? null : merged.costUsd}
        detail={detail}
      />
      <RhythmPanel
        className="@4xl/overview:col-span-5"
        rows={overviewRhythm({ threads, delegatedUnderParent, environmentId, now, days })}
        days={days}
        now={now}
      />
      <BreakdownPanel
        className={hasUsage ? "@4xl/overview:col-span-6" : "@4xl/overview:col-span-12"}
        ranking={overviewBreakdown(rows, completed, groups, machines, dimension)}
        dimension={dimension}
        onDimension={onDimension}
        detail={detail}
      />
      {hasUsage ? (
        <TokensPanel
          className="@4xl/overview:col-span-6"
          usage={merged}
          partial={partial || loading}
        />
      ) : null}
    </div>
  );
}

export function TrendsSection({ className, ...props }: TrendsProps & { className?: string }) {
  const gt = useGT();
  const m = useMessages();
  const headingId = useId();
  const [period, setPeriod] = useState<OverviewPeriod>(7);
  const [dimension, setDimension] = useState<OverviewDimension>("project");
  return (
    <section aria-labelledby={headingId} className={cn("flex flex-col gap-2.5", className)}>
      <div className="flex items-center gap-3 pt-2">
        <h2 id={headingId} className="text-sm font-semibold tracking-tight">{gt`Trends`}</h2>
        <ToggleGroup
          size="segmented-sm"
          aria-label={gt`Time range`}
          value={[String(period)]}
          onValueChange={([value]) => {
            if (value === "1" || value === "7" || value === "30")
              setPeriod(value === "1" ? 1 : value === "7" ? 7 : 30);
          }}
        >
          {WINDOW_OPTIONS.slice(0, 3).map(({ days, label }) => (
            <Toggle key={days} value={String(days)}>
              {m(label)}
            </Toggle>
          ))}
        </ToggleGroup>
      </div>
      <TrendPanels
        key={
          period === 1
            ? overviewHourlyEnd(props.now)
            : `${period}-${new Date(props.now).toDateString()}`
        }
        {...props}
        period={period}
        dimension={dimension}
        onDimension={setDimension}
      />
    </section>
  );
}

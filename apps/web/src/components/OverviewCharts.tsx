import { Link } from "@tanstack/react-router";
import type { EnvironmentId } from "@t3tools/contracts";
import {
  enumerateDays,
  enumerateHourStarts,
  formatTokens,
  formatUsd,
  makeWindow,
} from "@t3tools/shared/usageFormat";

import { msg, useGT, useLocale, useMessages } from "gt-react";
import { ArrowUpRightIcon, CircleAlertIcon, LayersIcon, InfoIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import { cn } from "../lib/utils";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import { useDelegatedUnderParent, useQuietThreadShells } from "../state/entities";
import { useUsage } from "../state/usage";
import {
  overviewActivity,
  overviewBreakdown,
  overviewHourlyEnd,
  overviewWaitAge,
  overviewWaitKind,
  type OverviewDimension,
  type OverviewPeriod,
  type OverviewRows,
  type OverviewWaitFilter,
} from "./ProjectOverview.logic";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { Toggle, ToggleGroup } from "./ui/toggle-group";
import { sortModelsByTokens, tokenTypeSegments } from "./usage/usageBreakdown";
import { WINDOW_OPTIONS } from "./usage/usageShortcuts";

const PANEL =
  "@container/panel flex w-[calc(100%_-_0.75rem)] min-w-0 shrink-0 snap-start flex-col rounded-xl border border-border bg-card px-3.5 py-2.5 @2xl/overview:w-[calc(50%_-_0.5rem)] @4xl/overview:w-auto @4xl/overview:flex-1";
const SCROLL =
  "overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";
const HEADING = "flex shrink-0 items-center gap-1.5 text-xs font-semibold text-foreground";
const DOT = "inline-block size-1.5 shrink-0 rounded-full bg-current";
const INK = "text-(--overview-ink)";
const ACTIVITY_INK = "text-(--overview-activity-ink)";
const TOKEN_TONES = ["text-foreground/70", INK, "text-foreground/40", "text-foreground/25"];
const TYPES = ["reply", "approval", "error", "review"] as const;
const AGES = ["recent", "hour", "day", "older"] as const;
const CHART_WIDTH = 600;
const CHART_HEIGHT = 116;
const PLOT_TOP = 10;
const PLOT_BOTTOM = 108;
const PLOT_HEIGHT = PLOT_BOTTOM - PLOT_TOP;
export const WAIT_LABELS = {
  reply: msg`Needs reply`,
  approval: msg`Needs approval`,
  error: msg`Issues`,
  review: msg({ context: "completed or woken threads awaiting review in overview" })`Follow-ups`,
  recent: msg`Under 15 min`,
  hour: msg`15–59 min`,
  day: msg`1–23 hr`,
  older: msg`24 hr or more`,
};

export function ChartControls({
  period,
  onPeriod,
}: {
  period: OverviewPeriod;
  onPeriod: (next: OverviewPeriod) => void;
}) {
  const m = useMessages();
  const gt = useGT();
  return (
    <div className="order-last flex w-full items-center @xl/overview:order-none @xl/overview:w-auto">
      <ToggleGroup
        size="segmented-sm"
        aria-label={gt`Time range`}
        value={[String(period)]}
        onValueChange={([value]) => {
          if (value === "1" || value === "7" || value === "30")
            onPeriod(value === "1" ? 1 : value === "7" ? 7 : 30);
        }}
      >
        {WINDOW_OPTIONS.slice(0, 3).map(({ days, label }) => (
          <Toggle key={days} value={String(days)}>
            {m(label)}
          </Toggle>
        ))}
      </ToggleGroup>
    </div>
  );
}

type WaitProps = {
  rows: OverviewRows;
  now: number;
  filter: OverviewWaitFilter | null;
  onFilter: (value: OverviewWaitFilter | null) => void;
};

function WaitChart({ rows, now, filter, onFilter }: WaitProps) {
  const m = useMessages();
  const gt = useGT();
  const [byTime, setByTime] = useState(false);
  const keys = byTime ? AGES : TYPES;
  const counts = new Map<OverviewWaitFilter, number>();
  for (const { entry } of rows.waiting) {
    const key = byTime ? overviewWaitAge(entry, now) : overviewWaitKind(entry);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h2 className={HEADING}>{gt`Thread status`}</h2>
        <span className="me-auto truncate text-2xs text-muted-foreground">{gt`${{ count: rows.waiting.length }} waiting`}</span>
        <ToggleGroup
          size="segmented-sm"
          aria-label={gt`Waiting for you`}
          value={[byTime ? "age" : "type"]}
          onValueChange={([next]) => {
            if (next) {
              setByTime(next === "age");
              onFilter(null);
            }
          }}
        >
          <Toggle value="type">{gt`Type`}</Toggle>
          <Toggle value="age">{gt`Wait time`}</Toggle>
        </ToggleGroup>
      </div>
      <div
        className={cn(
          "-mx-1 mt-1 grid gap-x-1",
          byTime ? "grid-cols-2 @min-[22rem]/panel:grid-cols-4" : "grid-cols-4",
        )}
      >
        {keys.map((key) => {
          const count = counts.get(key) ?? 0;
          const label = m(WAIT_LABELS[key]);
          return (
            <button
              key={key}
              type="button"
              disabled={!count}
              aria-pressed={filter === key}
              className={cn(
                "flex min-w-0 cursor-pointer flex-col items-start gap-0.5 rounded-md px-1 py-0.5 text-start text-2xs text-muted-foreground outline-none hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-auto disabled:opacity-60 aria-pressed:bg-info/10 aria-pressed:text-(--overview-ink)",
                byTime &&
                  "@max-[22rem]/panel:flex-row-reverse @max-[22rem]/panel:items-center @max-[22rem]/panel:justify-between @max-[22rem]/panel:gap-1 @max-[22rem]/panel:pe-2",
              )}
              onClick={() => onFilter(filter === key ? null : key)}
            >
              <SharedTooltipTrigger
                label={label}
                render={<span className="order-last max-w-full truncate">{label}</span>}
              />
              <span
                className={cn(
                  "text-lg leading-5 font-semibold tracking-tight tabular-nums",
                  byTime && "@max-[22rem]/panel:text-sm @max-[22rem]/panel:leading-4",
                  count > 0 && "text-foreground",
                  filter === key && INK,
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

type CurvePoint = { readonly x: number; readonly y: number };

function clampPlotY(y: number): number {
  return Math.max(PLOT_TOP, Math.min(PLOT_BOTTOM, y));
}

function monotoneTangents(points: readonly CurvePoint[]): readonly number[] {
  const count = points.length;
  if (count < 2) return [0];

  const slopes: number[] = [];
  for (let index = 0; index < count - 1; index += 1) {
    const dx = (points[index + 1]?.x ?? 0) - (points[index]?.x ?? 0);
    const dy = (points[index + 1]?.y ?? 0) - (points[index]?.y ?? 0);
    slopes.push(dx === 0 ? 0 : dy / dx);
  }

  const tangents: number[] = Array.from({ length: count }, () => 0);
  tangents[0] = slopes[0] ?? 0;
  tangents[count - 1] = slopes[count - 2] ?? 0;
  for (let index = 1; index < count - 1; index += 1) {
    const previous = slopes[index - 1] ?? 0;
    const next = slopes[index] ?? 0;
    tangents[index] = previous * next <= 0 ? 0 : (previous + next) / 2;
  }

  for (let index = 0; index < count - 1; index += 1) {
    const slope = slopes[index] ?? 0;
    if (slope === 0) {
      tangents[index] = 0;
      tangents[index + 1] = 0;
      continue;
    }
    const a = (tangents[index] ?? 0) / slope;
    const b = (tangents[index + 1] ?? 0) / slope;
    const magnitude = a * a + b * b;
    if (magnitude > 9) {
      const scale = 3 / Math.sqrt(magnitude);
      tangents[index] = scale * a * slope;
      tangents[index + 1] = scale * b * slope;
    }
  }

  return tangents;
}

function monotoneCurvePath(points: readonly CurvePoint[]): string {
  if (points.length < 2) return "";
  const tangents = monotoneTangents(points);
  const first = points[0]!;
  let path = `M${first.x.toFixed(2)},${first.y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const from = points[index]!;
    const to = points[index + 1]!;
    const dx = to.x - from.x;
    const c1x = from.x + dx / 3;
    const c1y = clampPlotY(from.y + ((tangents[index] ?? 0) * dx) / 3);
    const c2x = to.x - dx / 3;
    const c2y = clampPlotY(to.y - ((tangents[index + 1] ?? 0) * dx) / 3);
    path += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${to.x.toFixed(2)},${to.y.toFixed(2)}`;
  }
  return path;
}

function monotoneAreaPath(points: readonly CurvePoint[], curve: string): string {
  if (points.length < 2 || curve === "") return "";
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return `${curve} L${last.x.toFixed(2)},${PLOT_BOTTOM} L${first.x.toFixed(2)},${PLOT_BOTTOM} Z`;
}

type ActivityPoint = {
  readonly at: number;
  readonly created: number;
  readonly completed: number;
  readonly failed: number;
};

type CombinedSample = ActivityPoint & {
  readonly tokens: number;
};

function DualTrendChart({
  samples,
  period,
  heading,
  trailing,
  details,
  hasUsage,
  estimate,
  hovered,
  onHover,
}: {
  samples: readonly CombinedSample[];
  period: OverviewPeriod;
  heading: ReactNode;
  trailing: ReactNode;
  details?: ReactNode | undefined;
  hasUsage: boolean;
  estimate?: string | undefined;
  hovered: number | null;
  onHover: (index: number | null) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const tokenGradient = useId();
  const activityGradient = useId();
  if (samples.length === 0) return null;

  const unit = CHART_WIDTH / samples.length;
  const tokenPeak = Math.max(1, ...samples.map((p) => p.tokens));
  const activityPeak = Math.max(
    1,
    ...samples.map((p) => Math.max(p.created, p.completed, p.failed)),
  );
  const toY = (value: number, peak: number) => PLOT_BOTTOM - (value * PLOT_HEIGHT) / peak;

  const tokenPoints = samples.map((p, i) => ({
    x: (i + 0.5) * unit,
    y: toY(p.tokens, tokenPeak),
  }));
  const completedPoints = samples.map((p, i) => ({
    x: (i + 0.5) * unit,
    y: toY(p.completed, activityPeak),
  }));
  const createdPoints = samples.map((p, i) => ({
    x: (i + 0.5) * unit,
    y: toY(p.created, activityPeak),
  }));
  const failedPoints = samples.map((p, i) => ({
    x: (i + 0.5) * unit,
    y: toY(p.failed, activityPeak),
  }));

  const tokenCurve = monotoneCurvePath(tokenPoints);
  const tokenArea = monotoneAreaPath(tokenPoints, tokenCurve);
  const completedCurve = monotoneCurvePath(completedPoints);
  const completedArea = monotoneAreaPath(completedPoints, completedCurve);
  const createdCurve = monotoneCurvePath(createdPoints);
  const failedCurve = monotoneCurvePath(failedPoints);

  const formatter = new Intl.DateTimeFormat(
    locale,
    period === 1
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : period === 7
        ? { weekday: "short" }
        : { month: "numeric", day: "numeric" },
  );
  const full = new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    ...(period === 1 ? { hour: "2-digit", minute: "2-digit" } : {}),
  });

  const selected = hovered === null ? null : (samples[hovered] ?? null);
  const tokenTotal = samples.reduce((s, p) => s + p.tokens, 0);
  const createdTotal = samples.reduce((s, p) => s + p.created, 0);
  const completedTotal = samples.reduce((s, p) => s + p.completed, 0);
  const failedTotal = samples.reduce((s, p) => s + p.failed, 0);
  const displayedFailed = selected?.failed ?? failedTotal;
  const ticks = period === 7 ? 7 : 5;

  return (
    <div className="@container/trend flex min-h-0 flex-1 flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground tabular-nums">
        {heading}
        <div className="ms-auto flex shrink-0 items-center gap-2.5 text-end">
          {selected ? (
            <span className="font-medium text-foreground">{full.format(selected.at)}</span>
          ) : (
            trailing
          )}
          {details}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground tabular-nums">
        {hasUsage ? (
          <>
            <div data-overview-usage="" className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span className="flex min-w-0 items-center gap-1">
                <span
                  aria-hidden
                  className="h-0.5 w-2.5 shrink-0 rounded-full bg-(--overview-ink)"
                />
                <span className="truncate">{gt`Tokens`}</span>
                <strong className="text-xs font-semibold text-foreground">
                  {formatTokens(selected?.tokens ?? tokenTotal)}
                </strong>
              </span>
              {estimate !== undefined ? (
                <span className="flex min-w-0 items-center gap-1">
                  <span className="truncate">{gt`API estimate`}</span>
                  <strong className="text-xs font-semibold text-foreground">{estimate}</strong>
                </span>
              ) : null}
            </div>
            <span aria-hidden className="hidden h-2.5 w-px bg-border/80 @min-[26rem]/trend:block" />
          </>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="flex min-w-0 items-center gap-1">
            <span
              aria-hidden
              className="h-0.5 w-2.5 shrink-0 rounded-full bg-(--overview-activity-ink)"
            />
            <span className="truncate">{gt`Completed`}</span>
            <strong className="text-xs font-semibold text-foreground">
              {selected?.completed ?? completedTotal}
            </strong>
          </span>
          <span className="flex min-w-0 items-center gap-1">
            <span
              aria-hidden
              className="h-0 w-2.5 shrink-0 border-t border-dashed border-foreground/55"
            />
            <span className="truncate">{gt`Created`}</span>
            <strong className="text-xs font-semibold text-foreground">
              {selected?.created ?? createdTotal}
            </strong>
          </span>
          <span
            className={cn("flex min-w-0 items-center gap-1", displayedFailed === 0 && "opacity-60")}
          >
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-destructive/80" />
            <span className="truncate">{gt`Failed`}</span>
            <strong className="text-xs font-semibold text-foreground">{displayedFailed}</strong>
          </span>
        </div>
      </div>
      <div
        className={cn("relative min-h-24 flex-1", hasUsage ? "ms-10 me-7" : "ms-7")}
        onPointerLeave={() => onHover(null)}
      >
        <div
          aria-hidden
          className={cn(
            "absolute end-full top-[9%] bottom-[7%] flex flex-col justify-between pe-1.5 text-end text-2xs leading-none tabular-nums",
            hasUsage ? "text-(--overview-ink)/80" : "text-muted-foreground",
          )}
        >
          <span className="-translate-y-1/2">
            {hasUsage ? formatTokens(tokenPeak) : activityPeak}
          </span>
          <span className="translate-y-1/2">0</span>
        </div>
        {hasUsage ? (
          <div
            aria-hidden
            className="absolute start-full top-[9%] bottom-[7%] flex flex-col justify-between ps-1.5 text-start text-2xs leading-none tabular-nums text-(--overview-activity-ink)/85"
          >
            <span className="-translate-y-1/2">{activityPeak}</span>
            <span className="translate-y-1/2">0</span>
          </div>
        ) : null}
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          preserveAspectRatio="none"
          aria-hidden
          className="absolute inset-0 size-full"
        >
          <defs>
            <linearGradient id={tokenGradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--overview-ink)" stopOpacity=".2" />
              <stop offset="0.72" stopColor="var(--overview-ink)" stopOpacity=".04" />
              <stop offset="1" stopColor="var(--overview-ink)" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={activityGradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--overview-activity-ink)" stopOpacity=".16" />
              <stop offset="1" stopColor="var(--overview-activity-ink)" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[PLOT_TOP, (PLOT_TOP + PLOT_BOTTOM) / 2, PLOT_BOTTOM].map((y) => (
            <path
              key={y}
              d={`M0 ${y}H${CHART_WIDTH}`}
              className="stroke-foreground/8"
              strokeDasharray={y === PLOT_BOTTOM ? undefined : "3 5"}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {hasUsage && tokenTotal > 0 ? (
            <>
              {tokenArea ? <path d={tokenArea} fill={`url(#${tokenGradient})`} /> : null}
              {tokenCurve ? (
                <path
                  d={tokenCurve}
                  fill="none"
                  className={INK}
                  stroke="currentColor"
                  strokeWidth="1.85"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </>
          ) : null}
          {createdTotal > 0 && createdCurve ? (
            <path
              d={createdCurve}
              fill="none"
              className="stroke-foreground/40"
              strokeWidth="1.35"
              strokeDasharray="4 3.5"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
          {completedTotal > 0 ? (
            <>
              {!hasUsage && completedArea ? (
                <path d={completedArea} fill={`url(#${activityGradient})`} />
              ) : null}
              {completedCurve ? (
                <path
                  d={completedCurve}
                  fill="none"
                  className={ACTIVITY_INK}
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </>
          ) : null}
          {failedTotal > 0 && failedCurve ? (
            <path
              d={failedCurve}
              fill="none"
              className="stroke-destructive/80"
              strokeWidth="1.5"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>
        <div className="absolute inset-0 flex">
          {samples.map((sample, i) => {
            const isHovered = hovered === i;
            const label = full.format(sample.at);
            return (
              <div
                key={sample.at}
                onPointerEnter={() => onHover(i)}
                onPointerDown={() => onHover(i)}
                className={cn("relative flex-1 rounded-sm", isHovered && "bg-foreground/[0.035]")}
              >
                <span className="sr-only">
                  {label} · {hasUsage ? `${gt`Tokens`} ${formatTokens(sample.tokens)} · ` : ""}
                  {`${gt`Created`} ${sample.created} · ${gt`Completed`} ${sample.completed} · ${gt`Failed`} ${sample.failed}`}
                </span>
                {isHovered ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute top-[9%] bottom-[7%] left-1/2 w-px -translate-x-1/2 bg-foreground/15"
                  />
                ) : null}
                {createdTotal > 0 && isHovered ? (
                  <span
                    aria-hidden
                    className="pointer-events-none absolute left-1/2 size-1.5 -translate-1/2 rounded-full bg-foreground/50 ring-2 ring-card"
                    style={{ top: `${(createdPoints[i]!.y * 100) / CHART_HEIGHT}%` }}
                  />
                ) : null}
                {isHovered || (period === 7 && sample.completed > 0) ? (
                  <span
                    aria-hidden
                    className={cn(
                      "pointer-events-none absolute left-1/2 -translate-1/2 rounded-full bg-(--overview-activity-ink) ring-card",
                      isHovered ? "size-1.5 ring-2" : "size-1 ring-1",
                    )}
                    style={{ top: `${(completedPoints[i]!.y * 100) / CHART_HEIGHT}%` }}
                  />
                ) : null}
                {failedTotal > 0 && (isHovered || sample.failed > 0) ? (
                  <span
                    aria-hidden
                    className={cn(
                      "pointer-events-none absolute left-1/2 -translate-1/2 rounded-full bg-destructive ring-card",
                      isHovered ? "size-1.5 ring-2" : "size-1 ring-1",
                    )}
                    style={{ top: `${(failedPoints[i]!.y * 100) / CHART_HEIGHT}%` }}
                  />
                ) : null}
                {hasUsage && (isHovered || (period === 7 && sample.tokens > 0)) ? (
                  <span
                    aria-hidden
                    className={cn(
                      "pointer-events-none absolute left-1/2 -translate-1/2 rounded-full bg-(--overview-ink) ring-card",
                      isHovered ? "size-2 ring-2" : "size-1 ring-1",
                    )}
                    style={{ top: `${(tokenPoints[i]!.y * 100) / CHART_HEIGHT}%` }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      <div
        className={cn(
          "flex justify-between text-2xs text-muted-foreground tabular-nums",
          hasUsage ? "ms-10 me-7" : "ms-7",
          period === 7 && "justify-around",
        )}
      >
        {Array.from({ length: ticks }, (_, i) => {
          const sample = samples[Math.round((i * (samples.length - 1)) / (ticks - 1))]!;
          return (
            <span key={sample.at} className={cn("truncate", period === 7 && "flex-1 text-center")}>
              {formatter.format(sample.at)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

type ActivityProps = WaitProps & {
  period: OverviewPeriod;
  groups: readonly SidebarProjectSnapshot[];
  environmentId: EnvironmentId | null;
  machines: ReadonlyMap<EnvironmentId, string>;
};

function ActivityCharts({
  rows,
  now,
  filter,
  onFilter,
  period,
  groups,
  environmentId,
  machines,
}: ActivityProps) {
  const gt = useGT();
  const [dimension, setDimension] = useState<OverviewDimension>("project");
  const { points, completed } = overviewActivity({
    threads: useQuietThreadShells(),
    delegatedUnderParent: useDelegatedUnderParent(),
    environmentId,
    now,
    period,
  });
  const ranking = overviewBreakdown(rows, completed, groups, machines, dimension);
  const detail = gt`Latest run per loaded thread, including settled threads`;
  return (
    <>
      <UsageCharts
        key={period === 1 ? overviewHourlyEnd(now) : `${period}-${new Date(now).toDateString()}`}
        period={period}
        now={now}
        environmentId={environmentId}
        detail={detail}
        activity={points.map((p) => ({
          at: p.start,
          created: p.created,
          completed: p.completed,
          failed: p.failed,
        }))}
      />
      <div className={cn(PANEL, "order-2 @4xl/overview:order-first")}>
        <WaitChart rows={rows} now={now} filter={filter} onFilter={onFilter} />
        <div className="mt-2 grid min-h-0 grid-cols-[minmax(0,1fr)_repeat(3,fit-content(22%))] gap-x-2 border-t border-border/70 pt-2 text-end text-2xs tabular-nums">
          <div className="col-span-full grid grid-cols-subgrid items-center gap-x-2 gap-y-1 pb-0.5 text-muted-foreground">
            <div className="col-span-full flex flex-wrap items-center gap-x-1.5 @xs/panel:col-span-1">
              <ToggleGroup
                size="segmented-sm"
                aria-label={gt`Group by`}
                value={[dimension]}
                onValueChange={([next]) => {
                  if (next === "project" || next === "model" || next === "machine")
                    setDimension(next);
                }}
              >
                <Toggle value="project">{gt`Project`}</Toggle>
                <Toggle value="model">{gt`Model`}</Toggle>
                <Toggle value="machine">{gt`Machine`}</Toggle>
              </ToggleGroup>
              <span className="hidden @xs/panel:inline">· {ranking.length}</span>
            </div>
            <span className="truncate text-start @xs/panel:hidden">
              {dimension === "model"
                ? gt`Model`
                : dimension === "machine"
                  ? gt`Machine`
                  : gt`Project`}{" "}
              · {ranking.length}
            </span>
            <span className="min-w-8 truncate">{gt({
              context: "threads in the overview waiting queue",
            })`Waiting`}</span>
            <span className="min-w-8 truncate">{gt`In progress`}</span>
            <SharedTooltipTrigger
              label={detail}
              render={<span className="min-w-8 truncate">{gt`Completed`}</span>}
            />
          </div>
          <div
            role="group"
            aria-label={gt`Group by`}
            tabIndex={ranking.length > 3 ? 0 : undefined}
            className={cn(
              SCROLL,
              "col-span-full grid max-h-16.5 grid-cols-subgrid gap-x-2 rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring @xs/panel:max-h-20",
            )}
          >
            {ranking.map(({ key, name, waiting, running, completed: count }) => (
              <div
                key={key}
                className="col-span-full grid h-5.5 grid-cols-subgrid items-center gap-x-2 @xs/panel:h-5"
              >
                <SharedTooltipTrigger
                  label={name || gt`No project`}
                  render={
                    <span className="truncate text-start" dir="auto">
                      {name || gt`No project`}
                    </span>
                  }
                />
                <span className={waiting ? "font-medium" : "text-muted-foreground/60"}>
                  {waiting}
                </span>
                <span className={running ? "font-medium" : "text-muted-foreground/60"}>
                  {running}
                </span>
                <span className={count ? "font-medium" : "text-muted-foreground/60"}>{count}</span>
              </div>
            ))}
          </div>
          {!ranking.length ? (
            <p className="col-span-full py-4 text-center text-muted-foreground">{gt`No activity in this window.`}</p>
          ) : null}
        </div>
      </div>
    </>
  );
}

function UsageCharts({
  now,
  period,
  environmentId,
  detail,
  activity,
}: Pick<ActivityProps, "period" | "now" | "environmentId"> & {
  detail: string;
  activity: readonly ActivityPoint[];
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const [usageWindow] = useState(() =>
    period === 1
      ? makeWindow(period, new Date(overviewHourlyEnd(now)), "hour")
      : makeWindow(period, new Date(now)),
  );
  const [hovered, setHovered] = useState<number | null>(null);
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
  const usageSeries = hasUsage
    ? usageWindow.sinceTime && usageWindow.untilTime
      ? enumerateHourStarts(usageWindow.sinceTime, usageWindow.untilTime).map((hour) => {
          const row = merged.hourly.find((item) => item.hourStart === hour);
          return { at: Date.parse(hour), value: row?.totalTokens ?? 0, costUsd: row?.costUsd ?? 0 };
        })
      : enumerateDays(usageWindow.sinceDay, usageWindow.untilDay).map((day) => {
          const row = merged.daily.find((item) => item.day === day);
          return {
            at: Date.parse(`${day}T12:00:00`),
            value: row?.totalTokens ?? 0,
            costUsd: row?.costUsd ?? 0,
          };
        })
    : [];
  const combinedSamples: CombinedSample[] = activity.map((point, index) => ({
    ...point,
    tokens: hasUsage ? (usageSeries[index]?.value ?? 0) : 0,
  }));
  const estimateUsd = hovered === null ? merged.costUsd : usageSeries[hovered]?.costUsd;
  const details = (
    <Link
      to="/usage"
      className="inline-flex shrink-0 items-center gap-0.5 text-2xs text-(--overview-ink) hover:underline"
    >
      {gt`Usage breakdown`}
      <ArrowUpRightIcon aria-hidden className="size-3" />
    </Link>
  );
  const trendChart = (
    <DualTrendChart
      heading={
        <SharedTooltipTrigger
          label={detail}
          render={
            <h2 className={HEADING}>
              {gt`Thread activity`}
              <InfoIcon aria-hidden className="size-3 text-muted-foreground" />
              <span className="sr-only">{detail}</span>
            </h2>
          }
        />
      }
      trailing={
        period !== 1 ? (
          <span className="whitespace-nowrap">
            {gt`Finished today`}{" "}
            <b className="font-medium text-foreground">{activity.at(-1)?.completed}</b>
          </span>
        ) : null
      }
      details={hasUsage ? details : undefined}
      hasUsage={hasUsage}
      estimate={
        hasUsage
          ? estimateUsd === undefined || partial || merged.costQuality.unpricedShare > 0
            ? gt`Unavailable`
            : formatUsd(estimateUsd, locale)
          : undefined
      }
      period={period}
      samples={combinedSamples}
      hovered={hovered}
      onHover={setHovered}
    />
  );
  const trendCard = cn(PANEL, "order-1 gap-2 @4xl/overview:flex-[1.45]");
  if (!hasUsage) {
    return (
      <div className={trendCard}>
        {trendChart}
        <div
          role="status"
          data-overview-usage=""
          className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-2 text-2xs text-muted-foreground"
        >
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <LayersIcon className="size-3.5" aria-hidden />
            {gt`Usage`}
          </span>
          {loading
            ? gt`Loading usage…`
            : partial
              ? gt`Usage unavailable`
              : gt`No activity in this window.`}
          {details}
        </div>
      </div>
    );
  }
  const segments = tokenTypeSegments(merged);
  const models = sortModelsByTokens(merged.models);
  return (
    <>
      <div className={trendCard}>{trendChart}</div>
      <div className={cn(PANEL, "order-3 @4xl/overview:flex-[1.08]")}>
        <div className="flex min-h-6 min-w-0 items-center justify-between gap-1">
          <h2 className={HEADING}>{gt`Tokens by type`}</h2>
          <strong className="ms-auto text-base font-semibold tracking-tight tabular-nums">
            {formatTokens(merged.totalTokens)}
          </strong>
          {partial || loading ? (
            <span className="flex items-center gap-1 text-2xs text-muted-foreground">
              <CircleAlertIcon className="size-3" />
              {gt`Partial data`}
            </span>
          ) : null}
        </div>
        <div aria-hidden className="my-1.5 flex h-1.5 gap-px overflow-hidden rounded-full">
          {segments.map(({ label, value }, i) => (
            <span
              key={m(label)}
              className={cn("bg-current", TOKEN_TONES[i], !value && "hidden")}
              style={{ width: `${(value * 100) / Math.max(1, merged.totalTokens)}%` }}
            />
          ))}
        </div>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-0.5 text-2xs">
          {segments.map(({ label, value }, i) => (
            <div key={m(label)} className="flex min-w-0 items-center gap-1">
              <dt className="flex min-w-0 flex-1 items-center gap-1.5 text-muted-foreground">
                <span aria-hidden className={cn(DOT, TOKEN_TONES[i])} />
                <span className="truncate">{m(label)}</span>
              </dt>
              <dd className="font-medium tabular-nums">{formatTokens(value)}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 border-t border-border/70 pt-2 text-end text-2xs tabular-nums">
          <h2 className="truncate text-start text-xs font-medium">
            {gt`Model`} · {models.length}
          </h2>
          <span className="text-muted-foreground">{gt`Tokens`}</span>
          <span className="text-muted-foreground">{gt`API estimate`}</span>
          <ol
            tabIndex={models.length > 3 ? 0 : undefined}
            aria-label={gt`Model`}
            className={cn(
              SCROLL,
              "col-span-full grid max-h-19.5 grid-cols-subgrid rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
            )}
          >
            {models.map((model) => (
              <li
                key={`${model.provider}:${model.model}`}
                className="relative col-span-full grid h-6.5 grid-cols-subgrid items-center pb-1"
              >
                <SharedTooltipTrigger
                  label={`${model.provider} · ${model.model}`}
                  render={<span className="truncate text-start">{model.model}</span>}
                />
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0.5 h-0.5 overflow-hidden rounded-full bg-foreground/5"
                >
                  <span
                    className="block h-full rounded-full bg-(--overview-ink)/65"
                    style={{ width: `${model.tokenShare * 100}%` }}
                  />
                </span>
                <span className="font-medium">{formatTokens(model.totalTokens)}</span>
                <span className="text-muted-foreground">
                  {model.unpricedRecords > 0 ? gt`Unavailable` : formatUsd(model.costUsd, locale)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  );
}

export function OverviewCharts({ children, ...props }: ActivityProps & { children: ReactNode }) {
  return (
    <div
      data-overview-charts=""
      className="mb-3 flex min-w-0 flex-col gap-2 [--overview-activity-ink:color-mix(in_oklab,var(--success)_78%,var(--foreground))] [--overview-ink:color-mix(in_oklab,var(--info)_70%,var(--foreground))]"
    >
      <div className="flex min-w-0 snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden @4xl/overview:snap-none">
        <ActivityCharts {...props} />
      </div>
      {children}
    </div>
  );
}

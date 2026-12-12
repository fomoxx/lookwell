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
const TOKEN_TONES = ["text-foreground/70", INK, "text-foreground/40", "text-foreground/25"];
const TYPES = ["reply", "approval", "error", "review"] as const;
const AGES = ["recent", "hour", "day", "older"] as const;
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

type Sample = { at: number; value: number; created?: number; failed?: number };

type Cursor = {
  hovered: number | null;
  onHover: (index: number | null) => void;
};

function Trend({
  samples,
  period,
  heading,
  trailing,
  estimate,
  showAxis = true,
  cursor,
}: {
  samples: readonly Sample[];
  period: OverviewPeriod;
  heading: ReactNode;
  trailing: ReactNode;
  estimate?: string;
  showAxis?: boolean;
  cursor: Cursor;
}) {
  const gt = useGT();
  const locale = useLocale();
  const gradient = useId();
  const tokens = estimate !== undefined;
  const { hovered, onHover } = cursor;
  const peak = Math.max(1, ...samples.map((p) => Math.max(p.value, p.created ?? 0, p.failed ?? 0)));
  const unit = 600 / samples.length;
  const centers = samples.map(({ value }, i) => ({
    x: (i + 0.5) * unit,
    y: 78 - (value * 70) / peak,
  }));
  const first = centers[0]!;
  const last = centers[centers.length - 1]!;
  const curve = centers
    .map(({ x, y }, i) => {
      const previous = centers[i - 1];
      return previous
        ? `C${previous.x + unit * 0.38},${previous.y} ${x - unit * 0.38},${y} ${x},${y}`
        : `M${x},${y}`;
    })
    .join(" ");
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
  const selected = hovered === null ? null : samples[hovered];
  const total = samples.reduce((s, p) => s + p.value, 0);
  const created = samples.reduce((s, p) => s + (p.created ?? 0), 0);
  const failed = samples.reduce((s, p) => s + (p.failed ?? 0), 0);
  const series = tokens
    ? [
        { label: gt`Tokens`, value: formatTokens(selected?.value ?? total), mark: null },
        { label: gt`API estimate`, value: estimate, mark: null },
      ]
    : [
        {
          label: gt`Created`,
          value: selected?.created ?? created,
          mark: "size-1.5 rounded-xs bg-foreground/25",
        },
        {
          label: gt`Completed`,
          value: selected?.value ?? total,
          mark: "size-1.5 rounded-xs bg-(--overview-ink)",
        },
        {
          label: gt`Failed`,
          value: selected?.failed ?? failed,
          mark: "size-1.5 rounded-xs bg-foreground/65",
        },
      ];
  const ticks = period === 7 ? 7 : 5;
  return (
    <div className="@container/trend flex min-h-0 flex-1 flex-col gap-1">
      <div
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-0.5 text-2xs text-muted-foreground tabular-nums @min-[22rem]/trend:flex-nowrap",
          !tokens && "@min-[22rem]/trend:min-h-6",
        )}
      >
        {heading}
        <div className="order-last flex w-full min-w-0 items-center gap-3 @min-[22rem]/trend:order-none @min-[22rem]/trend:w-auto">
          {series.map(({ label, value, mark }) => (
            <span key={label} className="flex min-w-0 items-center gap-1">
              {mark ? <span aria-hidden className={cn("shrink-0", mark)} /> : null}
              <span className="truncate">{label}</span>
              <strong className="text-xs font-semibold text-foreground">{value}</strong>
            </span>
          ))}
        </div>
        <div className="ms-auto shrink-0 text-end">
          {selected && !tokens ? full.format(selected.at) : trailing}
        </div>
      </div>
      <div
        className={cn("relative ms-10 flex-1", tokens ? "min-h-9" : "min-h-12")}
        onPointerLeave={() => onHover(null)}
      >
        <div
          aria-hidden
          className="absolute end-full top-[10%] bottom-[4%] flex flex-col justify-between pe-1.5 text-end text-2xs leading-none tabular-nums text-muted-foreground"
        >
          <span className="-translate-y-1/2">{tokens ? formatTokens(peak) : peak}</span>
          <span className="translate-y-1/2">0</span>
        </div>
        <svg
          viewBox="0 0 600 81"
          preserveAspectRatio="none"
          aria-hidden
          className={cn("absolute inset-0 size-full", INK)}
        >
          <defs>
            <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity=".22" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[8, 43, 78].map((y) => (
            <path
              key={y}
              d={`M0 ${y}H600`}
              className="stroke-foreground/8"
              strokeDasharray={y === 78 ? undefined : "3 5"}
            />
          ))}
          {tokens
            ? total > 0 && (
                <>
                  <path d={`${curve} L${last.x} 78 L${first.x} 78 Z`} fill={`url(#${gradient})`} />
                  <path
                    d={curve}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )
            : samples.map(({ at, created, value, failed }, i) => {
                const bars = [
                  { count: created ?? 0, fill: "fill-foreground/20" },
                  { count: value, fill: "fill-current" },
                  { count: failed ?? 0, fill: "fill-foreground/65" },
                ].filter(({ count }) => count > 0);
                const width = Math.min(unit * 0.23, 16);
                const gap = Math.min(width * 0.25, 2);
                return (
                  <g key={at}>
                    {bars.map(({ count, fill }, index) => {
                      const height = (70 * count) / peak;
                      const offset = (index - (bars.length - 1) / 2) * (width + gap);
                      return (
                        <rect
                          key={fill}
                          className={fill}
                          x={(i + 0.5) * unit + offset - width / 2}
                          y={78 - height}
                          width={width}
                          height={height}
                          rx={Math.min(width / 4, 3)}
                        />
                      );
                    })}
                  </g>
                );
              })}
        </svg>
        <div className="absolute inset-0 flex">
          {samples.map((sample, i) => {
            const point = centers[i]!;
            const label = full.format(sample.at);
            return (
              <div
                key={sample.at}
                onPointerEnter={() => onHover(i)}
                onPointerDown={() => onHover(i)}
                className={cn("relative flex-1 rounded-sm", hovered === i && "bg-foreground/5")}
              >
                <span className="sr-only">
                  {label} ·{" "}
                  {tokens
                    ? formatTokens(sample.value)
                    : `${gt`Created`} ${sample.created} · ${gt`Completed`} ${sample.value} · ${gt`Failed`} ${sample.failed}`}
                </span>
                {tokens && (hovered === i || (period === 7 && sample.value > 0)) ? (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute left-1/2 size-1 -translate-1/2 rounded-full bg-current ring-1 ring-background",
                      INK,
                      hovered === i && "size-1.5 ring-2",
                    )}
                    style={{ top: `${(point.y * 100) / 81}%` }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
      {showAxis && (
        <div
          className={cn(
            "ms-10 flex justify-between text-2xs text-muted-foreground tabular-nums",
            period === 7 && "justify-around",
          )}
        >
          {Array.from({ length: ticks }, (_, i) => {
            const sample = samples[Math.round((i * (samples.length - 1)) / (ticks - 1))]!;
            return (
              <span
                key={sample.at}
                className={cn("truncate", period === 7 && "flex-1 text-center")}
              >
                {formatter.format(sample.at)}
              </span>
            );
          })}
        </div>
      )}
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
  cursor,
}: ActivityProps & { cursor: Cursor }) {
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
        cursor={cursor}
        detail={detail}
        activity={points.map((p) => ({
          at: p.start,
          value: p.completed,
          created: p.created,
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
  cursor,
  detail,
  activity,
}: Pick<ActivityProps, "period" | "now" | "environmentId"> & {
  cursor: Cursor;
  detail: string;
  activity: readonly Sample[];
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const [usageWindow] = useState(() =>
    period === 1
      ? makeWindow(period, new Date(overviewHourlyEnd(now)), "hour")
      : makeWindow(period, new Date(now)),
  );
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
  const details = (
    <Link
      to="/usage"
      className="inline-flex shrink-0 items-center gap-0.5 text-2xs text-(--overview-ink) hover:underline"
    >
      {gt`Usage breakdown`}
      <ArrowUpRightIcon aria-hidden className="size-3" />
    </Link>
  );
  const activityPlot = (
    <Trend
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
            <b className="font-medium text-foreground">{activity.at(-1)?.value}</b>
          </span>
        ) : null
      }
      cursor={cursor}
      period={period}
      samples={activity}
      showAxis={merged.records === 0}
    />
  );
  const trendCard = cn(PANEL, "order-1 gap-3 @4xl/overview:flex-[1.45]");
  if (merged.records === 0) {
    return (
      <div className={trendCard}>
        {activityPlot}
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
  const series =
    usageWindow.sinceTime && usageWindow.untilTime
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
        });
  const estimate = cursor.hovered === null ? merged.costUsd : series[cursor.hovered]?.costUsd;
  return (
    <>
      <div className={trendCard}>
        {activityPlot}
        <div data-overview-usage="" className="flex flex-1 flex-col">
          <Trend
            heading={<h2 className={HEADING}>{gt`Usage`}</h2>}
            trailing={details}
            estimate={
              estimate === undefined || partial || merged.costQuality.unpricedShare > 0
                ? gt`Unavailable`
                : formatUsd(estimate, locale)
            }
            period={period}
            samples={series}
            cursor={cursor}
          />
        </div>
      </div>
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
  const [hovered, onHover] = useState<number | null>(null);
  const cursor = { hovered, onHover };
  return (
    <div
      data-overview-charts=""
      className="mb-3 flex min-w-0 flex-col gap-2 [--overview-ink:color-mix(in_oklab,var(--info)_70%,var(--foreground))]"
    >
      <div className="flex min-w-0 snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden @4xl/overview:snap-none">
        <ActivityCharts {...props} cursor={cursor} />
      </div>
      {children}
    </div>
  );
}

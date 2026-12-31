import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useGT, useMessages } from "gt-react";
import { useId, type CSSProperties, type ReactNode } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { cn } from "../../lib/utils";
import { useEnvironmentMachines } from "../../state/environments";
import { machineResourceReadingsAtom } from "../../state/machineStatus";
import { displayedMachineSample } from "../../state/machineStatus.logic";
import { buildThreadRouteParams } from "../../threadRoutes";
import { formatShortTimestamp } from "../../timestampFormat";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { MachinePercentage, OfflineMachineLabel } from "../MachineStatusMetrics";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebar } from "../ui/sidebar";
import { DECK_TITLE, DeckHeader, DeckPanel } from "./DeckPanel";
import { deckDuration } from "./deckDuration";
import {
  FLEET_FUTURE_MS,
  FLEET_PAST_MS,
  type buildFleetLanes,
  type FleetSpan,
  type FleetWake,
  fleetPosition,
  fleetTicks,
} from "./fleetTimeline.logic";
import { hotThreadProps, useThreadHeat } from "./hotThread";
import { LedMeter } from "./LedMeter";
import type { QuotaReading } from "./quota.logic";
import { QuotaIcon } from "./QuotaIcon";
import { DeckStatusGlyph, WAIT_LABELS, WAIT_TYPE_STYLE } from "./statusLanguage";

type FleetLanes = ReturnType<typeof buildFleetLanes>;

const NOW_SHARE = FLEET_PAST_MS / (FLEET_PAST_MS + FLEET_FUTURE_MS);
const NOW_LEFT = { left: `${NOW_SHARE * 100}%` };
const percent = (share: number) => `${Math.max(0, Math.min(1, share)) * 100}%`;

function useClockLabel() {
  const format = useClientSettings((settings) => settings.timestampFormat);
  const locale = useFormattingLocale();
  return (at: number) => formatShortTimestamp(new Date(at).toISOString(), format, locale);
}

function SpanCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex max-w-72 flex-col gap-1 text-xs">
      <span dir="auto" className="line-clamp-2 font-medium">
        {title}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums opacity-80">
        {children}
      </span>
    </div>
  );
}

function FleetBar({
  span,
  now,
  head,
  style,
}: {
  span: FleetSpan;
  now: number;
  /** Diameter of the lamp where an open span meets now. */
  head: number;
  style: CSSProperties;
}) {
  const gt = useGT();
  const m = useMessages();
  const clock = useClockLabel();
  const heat = useThreadHeat(span.key);
  const start = span.startedAt ?? span.endedAt;
  const left = Math.max(0, fleetPosition(start, now));
  const runEnd = Math.max(left, fleetPosition(span.endedAt, now));
  const right = span.waitKind ? NOW_SHARE : runEnd;
  const width = right - left;
  const runShare = width > 0 ? ((runEnd - left) / width) * 100 : 0;
  const live = span.state === "running" || span.state === "quiet";
  const ran = span.startedAt === null ? null : deckDuration(span.endedAt - span.startedAt, m);
  const waitFill = span.waitKind ? WAIT_TYPE_STYLE[span.waitKind].fill : "";
  return (
    <SharedTooltipTrigger
      label={
        <SpanCard title={span.title}>
          {live ? (
            <span>{gt`Running for ${{ duration: ran ?? "" }}`}</span>
          ) : ran === null ? null : (
            <span>
              {clock(start)} – {clock(span.endedAt)} · {ran}
            </span>
          )}
          {span.state === "failed" ? <span>{gt`Failed`}</span> : null}
          {span.waitKind ? (
            <span className="inline-flex items-center gap-1">
              <span className={cn("size-1.5 rounded-full", waitFill)} />
              {m(WAIT_LABELS[span.waitKind])} · {deckDuration(now - span.endedAt, m)}
            </span>
          ) : null}
        </SpanCard>
      }
      render={
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(span.ref)}
          preload={false}
          tabIndex={-1}
          {...hotThreadProps(span.key)}
          className={cn(
            // The hit area is taller than the bar it draws.
            "absolute flex min-w-1 items-center outline-none transition-opacity duration-150 before:absolute before:-inset-y-1 before:inset-x-0 hover:z-10",
            heat === "dim" && "opacity-35",
            heat === "hot" && "z-10",
          )}
          style={{
            ...style,
            width: percent(width),
            // Open spans hang from now, so a minutes-old run keeps its lamp on the line.
            ...(live || span.waitKind
              ? { right: `${(1 - NOW_SHARE) * 100}%` }
              : { left: percent(left) }),
          }}
        />
      }
    >
      <span
        className={cn(
          "h-full min-w-1 shrink-0 rounded-xs",
          live
            ? "bg-foreground/85"
            : span.state === "failed"
              ? "bg-error/70"
              : span.waitKind
                ? "bg-foreground/40"
                : "bg-foreground/20",
          heat === "hot" && !live && "bg-foreground/70",
        )}
        style={{ width: span.waitKind ? `${runShare}%` : "100%" }}
      />
      {span.waitKind ? (
        <>
          <span className={cn("h-0.5 min-w-0 flex-1", waitFill)} />
          <span
            className={cn(
              "absolute right-0 translate-x-1/2 rounded-full ring-1 ring-card",
              waitFill,
            )}
            style={{ width: head, height: head }}
          />
        </>
      ) : null}
      {live ? (
        <span
          className={cn(
            "absolute right-0 translate-x-1/2 rounded-full ring-1 ring-card",
            span.state === "quiet"
              ? "bg-warning"
              : "bg-foreground motion-safe:animate-status-pulse",
          )}
          style={{ width: head, height: head }}
        />
      ) : null}
    </SharedTooltipTrigger>
  );
}

function FleetWakeMark({ wake, now }: { wake: FleetWake; now: number }) {
  const gt = useGT();
  const m = useMessages();
  const clock = useClockLabel();
  const heat = useThreadHeat(wake.key);
  const at = fleetPosition(wake.at, now);
  const beyond = at > 1;
  const remaining = deckDuration(wake.at - now, m);
  return (
    <SharedTooltipTrigger
      label={
        <SpanCard title={wake.title}>
          <span>{gt`Next in ${{ duration: remaining }}`}</span>
          <span>{clock(wake.at)}</span>
        </SpanCard>
      }
      render={
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(wake.ref)}
          preload={false}
          tabIndex={-1}
          {...hotThreadProps(wake.key)}
          className={cn(
            "absolute top-1/2 flex size-4 -translate-1/2 items-center justify-center rounded-full bg-card text-muted-foreground outline-none transition-opacity duration-150 hover:z-10 hover:text-foreground",
            beyond && "-translate-x-full opacity-60",
            heat === "hot" && "z-10 text-foreground opacity-100",
            heat === "dim" && "opacity-35",
          )}
          style={{ left: percent(at) }}
        />
      }
    >
      <DeckStatusGlyph status="later" className="size-3.5 text-current" />
    </SharedTooltipTrigger>
  );
}

function FleetLaneTrack({
  lane,
  now,
  ticks,
  faded,
}: {
  faded: boolean;
  lane: ReturnType<FleetLanes["get"]>;
  now: number;
  ticks: readonly number[];
}) {
  const tracks = lane?.tracks ?? [];
  // A busy lane grows until every open thread keeps its own line; a calm one stays centered.
  const height = Math.max(40, Math.min(66, tracks.length * 5.5 + 7));
  const pitch = Math.min(8, (height - 5) / Math.max(1, tracks.length));
  const thickness = Math.max(2.5, pitch - 3);
  return (
    <div
      aria-hidden
      dir="ltr"
      className={cn(
        "relative min-w-0 overflow-hidden transition-opacity duration-150 @min-[40rem]/fleet:border-s @min-[40rem]/fleet:border-border",
        faded && "opacity-35",
      )}
      style={{ height }}
    >
      <span
        className="absolute inset-y-0 right-0 bg-foreground/[0.025]"
        style={{ left: `${NOW_SHARE * 100}%` }}
      />
      {ticks.map((at) => (
        <span
          key={at}
          className={cn(
            "absolute inset-y-0 w-px bg-foreground/5",
            new Date(at).getHours() === 0 && "bg-foreground/14",
          )}
          style={{ left: percent(fleetPosition(at, now)) }}
        />
      ))}
      <span
        className="absolute inset-y-0 w-px -translate-x-1/2 bg-foreground/45"
        style={NOW_LEFT}
      />
      {tracks.flatMap((track, index) =>
        track.map((span) => (
          <FleetBar
            key={span.key}
            span={span}
            now={now}
            head={Math.max(4, Math.min(7, pitch - 1.5))}
            style={{
              height: thickness,
              top: `calc(50% + ${(index - (tracks.length - 1) / 2) * pitch - thickness / 2}px)`,
            }}
          />
        )),
      )}
      {lane?.wakes.map((wake) => (
        <FleetWakeMark key={wake.key} wake={wake} now={now} />
      ))}
    </div>
  );
}

function MachineCell({
  environmentId,
  label,
  connected,
  waiting,
  running,
  selected,
  onSelect,
}: {
  environmentId: EnvironmentId;
  label: string;
  connected: boolean;
  waiting: number;
  running: number;
  selected: boolean;
  onSelect: () => void;
}) {
  const gt = useGT();
  const kind = useEnvironmentMachines().get(environmentId) ?? "server";
  const readings = useAtomValue(machineResourceReadingsAtom(environmentId));
  const sample = displayedMachineSample(readings, connected);
  // Phones do not poll machine load, so there is no meter to fill.
  const { isMobile } = useSidebar();
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "grid min-h-10 min-w-0 cursor-pointer grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2.5 ps-3.5 pe-3 text-start text-2xs outline-none hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-foreground/8",
        !connected && "text-muted-foreground",
      )}
    >
      <span className="relative flex">
        <EnvironmentMachineIcon
          kind={kind}
          aria-hidden
          className={cn("size-4.5", connected ? "text-foreground/80" : "text-muted-foreground/60")}
        />
        <span
          aria-hidden
          className={cn(
            "absolute -end-0.5 -bottom-0.5 size-2 rounded-full ring-2 ring-card",
            connected ? "bg-success" : "bg-muted-foreground/50",
          )}
        />
      </span>
      <span className="flex min-w-0 flex-col">
        <SharedTooltipTrigger
          label={label}
          render={
            <span dir="auto" className="truncate text-xs font-medium">
              {label}
            </span>
          }
        />
        {connected ? <span className="sr-only">{gt`Online`}</span> : null}
        <span className="flex items-center gap-2.5 text-muted-foreground tabular-nums">
          <span className={cn("inline-flex items-center gap-1", running === 0 && "opacity-50")}>
            <DeckStatusGlyph status="running" className="size-3" />
            <span aria-hidden>{running}</span>
            <span className="sr-only">{gt`Running ${{ count: running }}`}</span>
          </span>
          <span
            className={cn(
              "inline-flex items-center gap-1",
              waiting > 0 ? "font-semibold text-foreground" : "opacity-50",
            )}
          >
            <span
              aria-hidden
              className={cn(
                "size-1.75 rounded-full",
                waiting > 0 ? "bg-info" : "border border-muted-foreground",
              )}
            />
            <span aria-hidden>{waiting}</span>
            <span className="sr-only">{gt`${{ count: waiting }} waiting`}</span>
          </span>
        </span>
      </span>
      {connected && sample === undefined && isMobile ? null : connected ? (
        <span className="grid grid-cols-[auto_3.25rem_4ch] items-center gap-x-1.5 leading-none text-muted-foreground">
          {(["cpu", "memory"] as const).map((metric) => {
            const value = sample?.[metric] ?? null;
            return (
              <span key={metric} className="col-span-3 grid h-3.5 grid-cols-subgrid items-center">
                <span>{metric === "cpu" ? gt`CPU` : gt`RAM`}</span>
                <LedMeter value={value} />
                <span className="text-end text-foreground/85">
                  <MachinePercentage value={value} />
                </span>
              </span>
            );
          })}
        </span>
      ) : (
        <span className="max-w-28 truncate text-end">
          <OfflineMachineLabel environmentId={environmentId} compact />
        </span>
      )}
    </button>
  );
}

function legend(gt: ReturnType<typeof useGT>) {
  return [
    { mark: "h-1.5 w-3 rounded-xs bg-foreground/85", label: gt`In progress` },
    { mark: "h-1.5 w-3 rounded-xs bg-foreground/25", label: gt`Completed` },
  ];
}

/** Every machine's load beside its last hours of work, open waits, and what comes back next. */
export function FleetPanel({
  machines,
  connected,
  countsByEnvironment,
  selectedMachineId,
  onSelect,
  lanes,
  quotas,
  now,
  className,
}: {
  machines: ReadonlyMap<EnvironmentId, string>;
  connected: ReadonlySet<EnvironmentId>;
  countsByEnvironment: ReadonlyMap<EnvironmentId, { waiting: number; running: number }>;
  selectedMachineId: EnvironmentId | null;
  onSelect: (id: EnvironmentId) => void;
  lanes: FleetLanes;
  quotas: readonly QuotaReading[];
  now: number;
  className?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const headingId = useId();
  const clock = useClockLabel();
  const ticks = fleetTicks(now);
  const online = [...machines.keys()].filter((id) => connected.has(id)).length;
  const locale = useFormattingLocale();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const resets = quotas
    .flatMap((quota) =>
      [quota.session, quota.primary].flatMap((window) => {
        const at = window?.resets.find((reset) => reset.at > now)?.at;
        return window && at !== undefined && at <= now + FLEET_FUTURE_MS
          ? [{ quota, window, at }]
          : [];
      }),
    )
    .toSorted((left, right) => left.at - right.at);
  return (
    <DeckPanel aria-labelledby={headingId} className={cn("@container/fleet", className)}>
      <DeckHeader className="border-b border-border">
        <h2 id={headingId} className={DECK_TITLE}>{gt`Machines`}</h2>
        <span className="text-2xs text-muted-foreground tabular-nums">
          {machines.size} · {online === machines.size ? gt`All online` : gt`Some machines offline`}
        </span>
        <span className="ms-auto hidden items-center gap-3 text-2xs text-muted-foreground @min-[40rem]/fleet:flex">
          {legend(gt).map(({ mark, label }) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span aria-hidden className={mark} />
              {label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="flex items-center gap-0.5">
              {Object.values(WAIT_TYPE_STYLE).map(({ fill }) => (
                <span key={fill} className={cn("size-1.5 rounded-full", fill)} />
              ))}
            </span>
            {gt`Waiting for you`}
          </span>
          <span className="inline-flex items-center gap-1">
            <DeckStatusGlyph status="later" className="size-3" />
            {gt`Revisit later`}
          </span>
        </span>
      </DeckHeader>
      <div className="grid min-h-0 grid-cols-1 content-start @min-[40rem]/fleet:grid-cols-[17.5rem_minmax(0,1fr)]">
        {[...machines].map(([id, label]) => {
          const { waiting, running } = countsByEnvironment.get(id) ?? { waiting: 0, running: 0 };
          return (
            <div
              key={id}
              className="col-span-full grid grid-cols-subgrid border-b border-border/60 last:border-b-0"
            >
              <MachineCell
                environmentId={id}
                label={label}
                connected={connected.has(id)}
                waiting={waiting}
                running={running}
                selected={selectedMachineId === id}
                onSelect={() => onSelect(id)}
              />
              <FleetLaneTrack
                lane={lanes.get(id)}
                now={now}
                ticks={ticks}
                faded={selectedMachineId !== null && selectedMachineId !== id}
              />
            </div>
          );
        })}
      </div>
      <div
        aria-hidden
        className="mt-auto grid grid-cols-1 border-t border-border text-3xs text-muted-foreground tabular-nums @min-[40rem]/fleet:grid-cols-[17.5rem_minmax(0,1fr)]"
      >
        <span className="hidden items-center px-3.5 @min-[40rem]/fleet:flex">
          {resets[0] ? (
            <span className="truncate">
              {gt`Next quota reset`} · {resets[0].quota.label} {clock(resets[0].at)}
            </span>
          ) : null}
        </span>
        <div
          dir="ltr"
          className="relative h-6 min-w-0 overflow-hidden font-mono @min-[40rem]/fleet:border-s @min-[40rem]/fleet:border-border"
        >
          {ticks.map((at) => {
            const left = fleetPosition(at, now);
            // A label under the clock or cut by an edge would only be noise.
            // "5:19 PM" needs more room than "17:19".
            const room = 0.025 + clock(now).length * 0.012;
            if (Math.abs(left - NOW_SHARE) < room || left < 0.03 || left > 0.97) return null;
            if (resets.some((reset) => Math.abs(fleetPosition(reset.at, now) - left) < 0.055)) {
              return null;
            }
            const midnight = new Date(at).getHours() === 0;
            return (
              <span
                key={at}
                className={cn(
                  "absolute top-1/2 -translate-1/2 whitespace-nowrap",
                  midnight && "font-sans font-medium text-foreground",
                )}
                style={{ left: percent(left) }}
              >
                {midnight ? weekday.format(at) : clock(at)}
              </span>
            );
          })}
          <span
            className="absolute top-1/2 z-10 -translate-1/2 rounded-sm bg-foreground px-1 font-semibold text-background"
            style={NOW_LEFT}
          >
            {clock(now)}
          </span>
          {resets.map(({ quota, window, at }) => (
            <SharedTooltipTrigger
              key={`${quota.driver}:${window.id}`}
              label={
                <SpanCard title={`${quota.label} · ${window.label}`}>
                  <span>
                    {gt`Quota resets at ${{ time: clock(at) }}`} · {deckDuration(at - now, m)}
                  </span>
                </SpanCard>
              }
              render={
                <span
                  className="absolute top-1/2 z-10 flex size-4 -translate-1/2 items-center justify-center rounded-full bg-card ring-1 ring-border hover:z-20"
                  style={{ left: percent(fleetPosition(at, now)) }}
                />
              }
            >
              <QuotaIcon quota={quota} className="size-2.5" />
            </SharedTooltipTrigger>
          ))}
        </div>
      </div>
    </DeckPanel>
  );
}

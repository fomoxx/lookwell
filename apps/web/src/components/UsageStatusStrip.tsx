import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPool,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";

import { useNowMinute } from "../hooks/useNowMinute";
import { cn } from "../lib/utils";
import { environmentPresentations } from "../state/presentation";
import { PROVIDER_PRESENTATION } from "./usage/usageProviders";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

const LOW_REMAINING_PERCENT = 20;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

function formatCompactReset(window: LimitPool["windows"][number], now: number): string | null {
  const nextReset = window.resets.find((reset) => reset.at > now);
  if (!nextReset) return null;
  const remaining = nextReset.at - now;
  const days = Math.floor(remaining / DAY_MS);
  const hours = Math.floor((remaining % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((remaining % HOUR_MS) / MINUTE_MS);
  if (days > 0) return `${days}d${hours}h`;
  if (hours > 0) return `${hours}h${minutes}m`;
  return `${Math.max(1, minutes)}m`;
}

function poolPresentation(driver: LimitPool["driver"]) {
  return Object.values(PROVIDER_PRESENTATION).find((entry) => entry.driverKind === driver);
}

function tightest(windows: readonly LimitPool["windows"][number][]) {
  let found: LimitPool["windows"][number] | null = null;
  for (const window of windows) {
    if (found === null || window.remainingPercent < found.remainingPercent) found = window;
  }
  return found;
}

/** The strip shows the weekly limit (Gemini's for Antigravity, else the tightest weekly), or the tightest window. */
function shownUsageWindow(pool: LimitPool) {
  const windows = displayLimitWindows(pool);
  const weekly = windows.filter((window) => window.kind === "weekly");
  if (pool.driver === "antigravity") {
    const geminiWeekly = tightest(weekly.filter((window) => window.id.startsWith("gemini-")));
    if (geminiWeekly) return geminiWeekly;
  }
  return tightest(weekly) ?? tightest(windows);
}

function UsagePoolSegment({ pool, now }: { pool: LimitPool; now: number }) {
  const gt = useGT();
  const m = useMessages();
  const shown = shownUsageWindow(pool);
  if (!shown) return null;
  const presentation = poolPresentation(pool.driver);
  const name = presentation?.label ?? pool.driver;
  const remaining = Math.round(shown.remainingPercent);
  const low = remaining <= LOW_REMAINING_PERCENT;
  const resetCompact = formatCompactReset(shown, now);
  const windows = displayLimitWindows(pool);
  return (
    <SharedTooltipTrigger
      label={
        <div className="flex flex-col gap-0.5 text-xs">
          <span className="font-medium">{name}</span>
          {windows.map((window) => {
            const member = window.members[0];
            const resets = member ? formatResetsIn(member.window, now, m, "in") : null;
            const left = Math.round(window.remainingPercent);
            return (
              <span key={window.id} className="tabular-nums">
                {resets
                  ? gt`${{ window: window.label }}: ${{ percent: left }}% left, resets ${{ resets }}`
                  : gt`${{ window: window.label }}: ${{ percent: left }}% left`}
              </span>
            );
          })}
        </div>
      }
      render={
        <Link
          to="/usage"
          aria-label={gt`${{ provider: name }} usage: ${{ percent: remaining }}% left`}
          className="flex h-full shrink-0 items-center gap-1.5 px-2.5 text-2xs outline-none [-webkit-app-region:no-drag] hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      }
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ background: presentation?.color ?? "currentColor" }}
      />
      <span aria-hidden className="whitespace-nowrap">
        {name}
      </span>
      <span aria-hidden className="h-1 w-8 shrink-0 overflow-hidden rounded-full bg-foreground/10">
        <span
          className={cn("block h-full rounded-full", low ? "bg-warning" : "bg-foreground/45")}
          style={{ width: `${Math.max(0, Math.min(100, shown.remainingPercent))}%` }}
        />
      </span>
      <span
        aria-hidden
        className={cn(
          "tabular-nums",
          low ? "font-medium text-warning-foreground" : "text-muted-foreground",
        )}
      >
        {remaining}%
      </span>
      {resetCompact ? (
        <span aria-hidden className="text-muted-foreground/75 tabular-nums">
          {resetCompact}
        </span>
      ) : null}
    </SharedTooltipTrigger>
  );
}

export function UsageStatusStrip() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const minute = useNowMinute();
  const now = Date.parse(`${minute}:00.000Z`);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  if (pools.length === 0) return null;
  return (
    <div className="me-auto flex h-full w-max shrink-0 divide-x divide-border border-e border-border">
      {pools.map((pool) => (
        <UsagePoolSegment key={pool.driver} pool={pool} now={now} />
      ))}
    </div>
  );
}

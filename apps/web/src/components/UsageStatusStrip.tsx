import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { useQuotaReadings } from "../hooks/useQuotaReadings";
import { cn } from "../lib/utils";
import { formatCompactDuration, QUOTA_TONE_TEXT, type QuotaReading } from "./deck/quota.logic";
import { QuotaIcon } from "./deck/QuotaIcon";
import { QuotaCard } from "./deck/QuotaPanel";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

function UsagePoolSegment({ quota, now }: { quota: QuotaReading; now: number }) {
  const gt = useGT();
  const { label, primary, tone, resetAt } = quota;
  const remaining = primary.remainingPercent;
  const timeLeft = primary.paceRemainingPercent;
  return (
    <SharedTooltipTrigger
      label={<QuotaCard quota={quota} now={now} />}
      render={
        <Link
          to="/usage"
          aria-label={gt`${{ provider: label }} usage: ${{ percent: remaining }}% left`}
          className="flex h-full shrink-0 items-center gap-1.5 px-2.5 text-2xs outline-none [-webkit-app-region:no-drag] hover:bg-sidebar-row-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        />
      }
    >
      <QuotaIcon quota={quota} className="size-3" />
      <span aria-hidden className="hidden whitespace-nowrap @min-[120rem]/status:inline">
        {label}
      </span>
      {/* The notch is the window's time left; a bar that ends before it is burning too fast. */}
      <span aria-hidden className="relative h-1.5 w-9 shrink-0 rounded-xs bg-foreground/12">
        <span
          className={cn(
            "absolute inset-y-0 start-0 rounded-xs",
            tone === "critical" ? "bg-error" : tone === "low" ? "bg-warning" : "bg-foreground/65",
          )}
          style={{ width: `${Math.max(0, Math.min(100, remaining))}%` }}
        />
        {timeLeft === null ? null : (
          <span
            className="absolute -inset-y-0.5 w-px bg-foreground ring-1 ring-sidebar"
            style={{ insetInlineStart: `${timeLeft}%` }}
          />
        )}
      </span>
      <span
        aria-hidden
        className={cn("tabular-nums", tone !== "ok" && "font-semibold", QUOTA_TONE_TEXT[tone])}
      >
        {remaining}%
      </span>
      {resetAt !== null ? (
        <span aria-hidden className="text-muted-foreground tabular-nums">
          {formatCompactDuration(resetAt - now)}
        </span>
      ) : null}
      {quota.session && quota.sessionAlert ? (
        <span
          aria-hidden
          className={cn("font-semibold tabular-nums", QUOTA_TONE_TEXT[quota.sessionAlert])}
        >
          {quota.session.label} {quota.session.remainingPercent}%
        </span>
      ) : null}
    </SharedTooltipTrigger>
  );
}

export function UsageStatusStrip() {
  const { readings, now } = useQuotaReadings();
  if (readings.length === 0) return null;
  return (
    <div className="flex h-full w-max shrink-0 divide-x divide-border">
      {readings.map((quota) => (
        <UsagePoolSegment key={quota.driver} quota={quota} now={now} />
      ))}
    </div>
  );
}

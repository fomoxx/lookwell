import { Link } from "@tanstack/react-router";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, RotateCcwIcon } from "lucide-react";
import { useId } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { DECK_TITLE, DeckHeader, DeckPanel } from "./DeckPanel";
import { QuotaDial } from "./QuotaDial";
import { QuotaIcon } from "./QuotaIcon";
import {
  formatCompactDuration,
  formatRoughDuration,
  projectQuotaEmpty,
  QUOTA_TONE_TEXT,
  type QuotaReading,
} from "./quota.logic";

/** Every window of one provider, with when each resets and whether it lasts until then. */
export function QuotaCard({ quota, now }: { quota: QuotaReading; now: number }) {
  const gt = useGT();
  const m = useMessages();
  const format = useClientSettings((settings) => settings.timestampFormat);
  return (
    <div className="flex max-w-80 flex-col gap-2 text-xs">
      <span className="flex items-center gap-1.5 font-medium">
        <QuotaIcon quota={quota} />
        {quota.label}
      </span>
      {quota.windows.map((window) => {
        const member = window.members[0];
        const resets = member ? formatResetsIn(member.window, now, m, "in") : null;
        const emptyAt = projectQuotaEmpty(window, now);
        const left = window.remainingPercent;
        return (
          <span key={window.id} className="flex flex-col tabular-nums">
            <span>
              {resets
                ? gt`${{ window: window.label }}: ${{ percent: left }}% left, resets ${{ resets }}`
                : gt`${{ window: window.label }}: ${{ percent: left }}% left`}
            </span>
            <span className="opacity-70">
              {emptyAt !== null
                ? gt`At this pace it runs out ${{ time: formatUpcomingTimestamp(new Date(emptyAt).toISOString(), format, now, undefined, m) }}`
                : window.paceRemainingPercent !== null
                  ? gt`Lasts until it resets at this pace`
                  : null}
            </span>
          </span>
        );
      })}
    </div>
  );
}

function QuotaInstrument({ quota, now }: { quota: QuotaReading; now: number }) {
  const gt = useGT();
  const { primary, session } = quota;
  const remaining = primary.remainingPercent;
  return (
    <li className="min-w-0">
      <SharedTooltipTrigger
        side="bottom"
        label={<QuotaCard quota={quota} now={now} />}
        render={
          <Link
            to="/usage"
            aria-label={gt`${{ provider: quota.label }} usage: ${{ percent: remaining }}% left`}
            className="flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 pt-2 pb-1.5 text-center outline-none hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          />
        }
      >
        <span aria-hidden className="relative block w-full max-w-26">
          <QuotaDial
            remaining={remaining}
            timeLeft={primary.paceRemainingPercent}
            session={
              session
                ? { remaining: session.remainingPercent, timeLeft: session.paceRemainingPercent }
                : null
            }
            className="w-full"
          />
          <span
            className={cn(
              "absolute inset-0 flex items-center justify-center text-lg font-semibold tracking-tight",
              QUOTA_TONE_TEXT[quota.tone],
            )}
          >
            {remaining}
            <span className="text-3xs font-medium opacity-70">%</span>
          </span>
          <span className="absolute inset-x-0 bottom-0 flex justify-center">
            <QuotaIcon quota={quota} />
          </span>
        </span>
        <span aria-hidden className="flex w-full flex-col items-center gap-0.5 text-2xs">
          <span className="w-full truncate font-medium">{quota.label}</span>
          {session && quota.sessionAlert ? (
            <span
              className={cn(
                "w-full truncate font-medium tabular-nums",
                QUOTA_TONE_TEXT[quota.sessionAlert],
              )}
            >
              {session.label} {session.remainingPercent}%
            </span>
          ) : quota.emptyAt !== null ? (
            <span className="w-full truncate font-medium text-warning-foreground tabular-nums">
              {quota.emptyAt <= now
                ? gt`Used up`
                : gt`Empty in ${{ duration: formatRoughDuration(quota.emptyAt - now) }}`}
            </span>
          ) : quota.resetAt !== null ? (
            <span className="inline-flex items-center gap-1 text-muted-foreground tabular-nums">
              <RotateCcwIcon className="size-2.5" />
              {formatCompactDuration(quota.resetAt - now)}
            </span>
          ) : null}
        </span>
      </SharedTooltipTrigger>
    </li>
  );
}

export function QuotaPanel({
  quotas,
  now,
  className,
}: {
  quotas: readonly QuotaReading[];
  now: number;
  className?: string;
}) {
  const gt = useGT();
  const headingId = useId();
  return (
    <DeckPanel aria-labelledby={headingId} className={className}>
      <DeckHeader className="border-b border-border">
        <h2 id={headingId} className={DECK_TITLE}>{gt`Quota left`}</h2>
        <SharedTooltipTrigger
          label={gt`Outer ring: weekly limit. Inner ring: session limit. The needle marks how much of the window's time is left, so an arc that stops short of it is burning too fast.`}
          render={
            <span
              tabIndex={0}
              className="flex items-center gap-1.5 rounded-sm text-2xs text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            />
          }
        >
          <span aria-hidden className="h-2.5 w-px bg-foreground" />
          {gt`Time left`}
        </SharedTooltipTrigger>
        <Link
          to="/usage"
          className="ms-auto inline-flex items-center gap-0.5 rounded-sm text-2xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {gt`Usage breakdown`}
          <ArrowUpRightIcon aria-hidden className="size-3" />
        </Link>
      </DeckHeader>
      <ul className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(5.25rem,1fr))] content-center gap-1 p-2">
        {quotas.map((quota) => (
          <QuotaInstrument key={quota.driver} quota={quota} now={now} />
        ))}
      </ul>
    </DeckPanel>
  );
}

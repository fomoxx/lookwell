import { Link } from "@tanstack/react-router";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import { formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import { useGT, useLocale } from "gt-react";
import { ArrowUpRightIcon, InfoIcon } from "lucide-react";
import { useId, useState } from "react";

import { useFormattingLocale } from "../../i18n/I18nProvider";
import { cn } from "../../lib/utils";
import type { OverviewPeriod } from "../ProjectOverview.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { PROVIDER_PRESENTATION } from "../usage/usageProviders";
import { DECK_TITLE, DeckHeader, DeckPanel } from "./DeckPanel";

export interface ThroughputSample {
  readonly at: number;
  readonly created: number;
  readonly completed: number;
  readonly failed: number;
  readonly tokens: number;
  readonly costUsd: number;
  readonly byProvider: ReadonlyMap<UsageProviderKind, { readonly totalTokens: number }>;
}

const NICE_STEPS = [1, 1.5, 2, 3, 4, 5, 6, 8, 10];

/** The next round step above the tallest column, so the top gridline carries a readable number. */
function niceCeiling(value: number) {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return (NICE_STEPS.find((step) => step * power >= value) ?? 10) * power;
}

function Readout({ label, value, mark }: { label: string; value: string | number; mark?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {mark ? <span aria-hidden className={cn("size-1.75 rounded-xs", mark)} /> : null}
      {label}
      <strong className="text-xs font-semibold text-foreground tabular-nums">{value}</strong>
    </span>
  );
}

/**
 * Two measures with one clock between them: tokens rise above the axis, finished and failed runs
 * hang below it. Each half keeps its own scale, so neither is read against the other's.
 */
export function ThroughputPanel({
  samples,
  period,
  providers,
  hasUsage,
  usageStatus,
  totalCost,
  detail,
  className,
}: {
  samples: readonly ThroughputSample[];
  period: OverviewPeriod;
  providers: readonly UsageProviderKind[];
  hasUsage: boolean;
  /** Said in place of the token half when there is nothing to draw. */
  usageStatus: string;
  /** Null when some usage has no known price. */
  totalCost: number | null;
  detail: string;
  className?: string;
}) {
  const gt = useGT();
  const uiLocale = useLocale();
  const locale = useFormattingLocale();
  const headingId = useId();
  const [hovered, setHovered] = useState<number | null>(null);
  const selected = hovered === null ? null : (samples[hovered] ?? null);
  const sum = (read: (sample: ThroughputSample) => number) =>
    samples.reduce((total, sample) => total + read(sample), 0);
  const tokenCeiling = niceCeiling(Math.max(0, ...samples.map((sample) => sample.tokens)));
  const runCeiling = Math.max(
    4,
    ...samples.map((sample) => Math.max(sample.created, sample.completed + sample.failed)),
  );
  const axis = new Intl.DateTimeFormat(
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
    ...(period === 1 ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short" }),
  });
  const labelEvery = period === 1 ? 4 : period === 7 ? 1 : 5;
  const cost = selected ? (totalCost === null ? null : selected.costUsd) : totalCost;
  return (
    <DeckPanel aria-labelledby={headingId} className={cn("@container/trend", className)}>
      <DeckHeader>
        <SharedTooltipTrigger
          label={detail}
          render={
            <h2 id={headingId} className={cn(DECK_TITLE, "inline-flex items-center gap-1.5")}>
              {gt`Throughput`}
              <InfoIcon aria-hidden className="size-3 text-muted-foreground" />
              <span className="sr-only">{detail}</span>
            </h2>
          }
        />
        <span className="text-2xs text-muted-foreground tabular-nums">
          {selected ? (
            <span className="font-medium text-foreground">{full.format(selected.at)}</span>
          ) : period !== 1 ? (
            <>
              {gt`Finished today`}{" "}
              <b className="font-medium text-foreground">{samples.at(-1)?.completed ?? 0}</b>
            </>
          ) : null}
        </span>
        <Link
          to="/usage"
          className="ms-auto inline-flex items-center gap-0.5 rounded-sm text-2xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {gt`Usage breakdown`}
          <ArrowUpRightIcon aria-hidden className="size-3" />
        </Link>
      </DeckHeader>
      <div className="flex flex-1 flex-col gap-2.5 px-3.5 pb-3">
        <div
          data-overview-usage=""
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-muted-foreground"
        >
          {hasUsage ? (
            <>
              <Readout
                label={gt`Tokens`}
                value={formatTokens(selected?.tokens ?? sum((sample) => sample.tokens))}
              />
              <Readout
                label={gt`API estimate`}
                value={cost === null ? gt`Unavailable` : formatUsd(cost, uiLocale)}
              />
            </>
          ) : null}
          <Readout
            label={gt`Completed`}
            mark="bg-foreground/70"
            value={selected?.completed ?? sum((sample) => sample.completed)}
          />
          <Readout
            label={gt`Failed`}
            mark="bg-error"
            value={selected?.failed ?? sum((sample) => sample.failed)}
          />
          <Readout
            label={gt`Created`}
            mark="h-0.5 rounded-none bg-foreground/50"
            value={selected?.created ?? sum((sample) => sample.created)}
          />
        </div>
        <div className="flex min-h-44 flex-1 gap-2">
          <div
            aria-hidden
            className="flex w-9 shrink-0 flex-col text-end font-mono text-3xs leading-none text-muted-foreground tabular-nums"
          >
            <span className="flex flex-[2.4] flex-col justify-between">
              <span>{hasUsage ? formatTokens(tokenCeiling) : ""}</span>
              <span>{hasUsage ? formatTokens(tokenCeiling / 2) : ""}</span>
              <span />
            </span>
            <span className="h-5" />
            <span className="flex flex-1 flex-col justify-end">{runCeiling}</span>
          </div>
          <div className="relative flex min-w-0 flex-1" onPointerLeave={() => setHovered(null)}>
            <span aria-hidden className="pointer-events-none absolute inset-0 flex flex-col">
              <span className="flex flex-[2.4] flex-col justify-between border-b border-foreground/20">
                <span className="h-px bg-foreground/6" />
                <span className="h-px bg-foreground/6" />
                <span />
              </span>
              <span className="h-5" />
              <span className="flex-1 border-t border-foreground/20 border-b border-b-foreground/6" />
            </span>
            {!hasUsage ? (
              <span
                role="status"
                className="absolute inset-x-0 top-0 flex h-[62%] items-center justify-center text-2xs text-muted-foreground"
              >
                {usageStatus}
              </span>
            ) : null}
            {samples.map((sample, index) => (
              <div
                key={sample.at}
                onPointerEnter={() => setHovered(index)}
                onPointerDown={() => setHovered(index)}
                className={cn(
                  "relative flex min-w-0 flex-1 flex-col items-center rounded-sm",
                  hovered === index && "bg-foreground/5",
                )}
              >
                <span className="sr-only">
                  {full.format(sample.at)}
                  {hasUsage ? ` · ${gt`Tokens`} ${formatTokens(sample.tokens)}` : ""}
                  {` · ${gt`Created`} ${sample.created} · ${gt`Completed`} ${sample.completed} · ${gt`Failed`} ${sample.failed}`}
                </span>
                <span
                  aria-hidden
                  className="flex w-3/4 max-w-8 min-w-0.5 flex-[2.4] flex-col-reverse gap-px overflow-hidden"
                >
                  {providers.map((provider, position) => {
                    const tokens = sample.byProvider.get(provider)?.totalTokens ?? 0;
                    if (tokens <= 0) return null;
                    const top = providers
                      .slice(position + 1)
                      .every((next) => !(sample.byProvider.get(next)?.totalTokens ?? 0));
                    return (
                      <span
                        key={provider}
                        className={cn("w-full shrink-0", top && "rounded-t-sm")}
                        style={{
                          height: `${(tokens / tokenCeiling) * 100}%`,
                          background: PROVIDER_PRESENTATION[provider].color,
                        }}
                      />
                    );
                  })}
                </span>
                <span
                  aria-hidden
                  className="flex h-5 items-center font-mono text-3xs leading-none whitespace-nowrap text-muted-foreground tabular-nums"
                >
                  {index % labelEvery === Math.floor((labelEvery - 1) / 2)
                    ? axis.format(sample.at)
                    : null}
                </span>
                <span
                  aria-hidden
                  className="relative flex w-3/4 max-w-8 min-w-0.5 flex-1 flex-col gap-px overflow-hidden"
                >
                  <span
                    className={cn(
                      "w-full shrink-0 bg-foreground/70",
                      sample.failed === 0 && "rounded-b-sm",
                    )}
                    style={{ height: `${(sample.completed / runCeiling) * 100}%` }}
                  />
                  {sample.failed > 0 ? (
                    <span
                      className="w-full shrink-0 rounded-b-sm bg-error"
                      style={{ height: `${(sample.failed / runCeiling) * 100}%` }}
                    />
                  ) : null}
                  {sample.created > 0 ? (
                    <span
                      className="absolute inset-x-0 h-0.5 -translate-y-full bg-foreground/50 ring-1 ring-card"
                      style={{ top: `${(sample.created / runCeiling) * 100}%` }}
                    />
                  ) : null}
                </span>
              </div>
            ))}
          </div>
        </div>
        {hasUsage ? (
          <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-muted-foreground">
            {providers.map((provider) => (
              <li key={provider} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-1.75 rounded-xs"
                  style={{ background: PROVIDER_PRESENTATION[provider].color }}
                />
                {PROVIDER_PRESENTATION[provider].label}
                <span className="font-medium text-foreground tabular-nums">
                  {formatTokens(
                    selected
                      ? (selected.byProvider.get(provider)?.totalTokens ?? 0)
                      : sum((sample) => sample.byProvider.get(provider)?.totalTokens ?? 0),
                  )}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </DeckPanel>
  );
}

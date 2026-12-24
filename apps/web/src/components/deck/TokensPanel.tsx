import { formatTokens, formatUsd } from "@t3tools/shared/usageFormat";
import type { MergedUsage } from "@t3tools/shared/usageMerge";
import { useGT, useLocale, useMessages } from "gt-react";
import { CircleAlertIcon } from "lucide-react";
import { useId } from "react";

import { cn } from "../../lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { sortModelsByTokens, tokenTypeSegments } from "../usage/usageBreakdown";
import { PROVIDER_PRESENTATION } from "../usage/usageProviders";
import { DECK_SCROLL, DECK_TITLE, DeckHeader, DeckPanel } from "./DeckPanel";

/** Where the period's tokens went: what kind they were, and which models spent them. */
export function TokensPanel({
  usage,
  partial,
  className,
}: {
  usage: MergedUsage;
  partial: boolean;
  className?: string;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const headingId = useId();
  const segments = tokenTypeSegments(usage).filter(({ value }) => value > 0);
  const models = sortModelsByTokens(usage.models);
  const largest = Math.max(1, models[0]?.totalTokens ?? 0);
  return (
    <DeckPanel aria-labelledby={headingId} className={cn("@container/tokens", className)}>
      <DeckHeader>
        <h2 id={headingId} className={DECK_TITLE}>{gt`Tokens by type`}</h2>
        <strong className="text-sm font-semibold tracking-tight tabular-nums">
          {formatTokens(usage.totalTokens)}
        </strong>
        {partial ? (
          <span className="flex items-center gap-1 text-2xs text-muted-foreground">
            <CircleAlertIcon aria-hidden className="size-3" />
            {gt`Partial data`}
          </span>
        ) : null}
        <span className="ms-auto text-2xs text-muted-foreground tabular-nums">
          {gt`Model`} · {models.length}
        </span>
      </DeckHeader>
      <div className="flex flex-col gap-2.5 px-3.5 pb-3">
        <div aria-hidden className="flex h-2 gap-0.5">
          {segments.map(({ label, value, color }) => (
            <span
              key={m(label)}
              className="min-w-0.5 first:rounded-s-full last:rounded-e-full"
              style={{
                width: `${(value * 100) / Math.max(1, usage.totalTokens)}%`,
                background: color,
              }}
            />
          ))}
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-2xs">
          {segments.map(({ label, value, color }) => (
            <div key={m(label)} className="inline-flex items-center gap-1.5">
              <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                <span aria-hidden className="size-1.75 rounded-xs" style={{ background: color }} />
                {m(label)}
              </dt>
              <dd className="font-medium tabular-nums">{formatTokens(value)}</dd>
            </div>
          ))}
        </dl>
        <ol
          tabIndex={models.length > 6 ? 0 : undefined}
          aria-label={gt`Model`}
          className={cn(
            DECK_SCROLL,
            "grid max-h-39 grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_auto_auto] gap-x-3 overflow-y-auto rounded-sm text-2xs tabular-nums outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
          )}
        >
          {models.map((model) => (
            <li
              key={`${model.provider}:${model.model}`}
              className="col-span-full grid h-6.5 grid-cols-subgrid items-center"
            >
              <SharedTooltipTrigger
                label={`${PROVIDER_PRESENTATION[model.provider].label} · ${model.model}`}
                render={<span className="flex min-w-0 items-center gap-1.5 text-xs" />}
              >
                <ProviderInstanceIcon
                  driverKind={PROVIDER_PRESENTATION[model.provider].driverKind}
                  displayName={PROVIDER_PRESENTATION[model.provider].label}
                  size="compact"
                  iconClassName="size-3"
                />
                <span className="truncate">{model.model}</span>
              </SharedTooltipTrigger>
              <span aria-hidden className="h-1.5">
                <span
                  className="block h-full min-w-1 rounded-e-sm"
                  style={{
                    width: `${(model.totalTokens / largest) * 100}%`,
                    background: PROVIDER_PRESENTATION[model.provider].color,
                  }}
                />
              </span>
              <span className="text-end font-medium">{formatTokens(model.totalTokens)}</span>
              <span className="min-w-14 text-end text-muted-foreground">
                {model.unpricedRecords > 0 ? gt`Unavailable` : formatUsd(model.costUsd, locale)}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </DeckPanel>
  );
}

import { useGT } from "gt-react";
import { useId } from "react";

import { cn } from "../../lib/utils";
import type { overviewBreakdown, OverviewDimension } from "../ProjectOverview.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { DECK_SCROLL, DECK_TITLE, DeckHeader, DeckPanel } from "./DeckPanel";

type Ranking = ReturnType<typeof overviewBreakdown>;

function MeasureCell({ value, peak, fill }: { value: number; peak: number; fill: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className={cn("w-[3ch] text-end", value ? "font-medium" : "text-muted-foreground/50")}>
        {value}
      </span>
      <span aria-hidden className="h-1.5 min-w-0 flex-1">
        {value > 0 ? (
          <span
            className={cn("block h-full min-w-1 rounded-e-sm", fill)}
            style={{ width: `${(value / peak) * 100}%` }}
          />
        ) : null}
      </span>
    </span>
  );
}

/** The same three counts for every project, model or machine, each column on its own scale. */
export function BreakdownPanel({
  ranking,
  dimension,
  onDimension,
  detail,
  className,
}: {
  ranking: Ranking;
  dimension: OverviewDimension;
  onDimension: (next: OverviewDimension) => void;
  detail: string;
  className?: string;
}) {
  const gt = useGT();
  const headingId = useId();
  const peak = (read: (row: Ranking[number]) => number) => Math.max(1, ...ranking.map(read));
  const waitingPeak = peak((row) => row.waiting);
  const runningPeak = peak((row) => row.running);
  const completedPeak = peak((row) => row.completed);
  return (
    <DeckPanel aria-labelledby={headingId} className={className}>
      <DeckHeader>
        <h2 id={headingId} className={DECK_TITLE}>{gt`Workload`}</h2>
        <span className="text-2xs text-muted-foreground tabular-nums">{ranking.length}</span>
        <div className="ms-auto">
          <ToggleGroup
            size="segmented-sm"
            aria-label={gt`Group by`}
            value={[dimension]}
            onValueChange={([next]) => {
              if (next === "project" || next === "model" || next === "machine") onDimension(next);
            }}
          >
            <Toggle value="project">{gt`Project`}</Toggle>
            <Toggle value="model">{gt`Model`}</Toggle>
            <Toggle value="machine">{gt`Machine`}</Toggle>
          </ToggleGroup>
        </div>
      </DeckHeader>
      <div className="grid min-h-0 grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))] gap-x-3 px-3.5 pb-3 text-2xs tabular-nums">
        <div className="col-span-full grid grid-cols-subgrid pb-1.5 text-muted-foreground">
          <span />
          <span className="truncate">
            {gt({ context: "threads in the overview waiting queue" })`Waiting`}
          </span>
          <span className="truncate">{gt`In progress`}</span>
          <SharedTooltipTrigger
            label={detail}
            render={<span className="truncate">{gt`Completed`}</span>}
          />
        </div>
        <div
          role="group"
          aria-label={gt`Workload`}
          tabIndex={ranking.length > 6 ? 0 : undefined}
          className={cn(
            DECK_SCROLL,
            "col-span-full grid max-h-39 grid-cols-subgrid content-start overflow-y-auto rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset",
          )}
        >
          {ranking.map(({ key, name, waiting, running, completed }) => (
            <div key={key} className="col-span-full grid h-6.5 grid-cols-subgrid items-center">
              <SharedTooltipTrigger
                label={name || gt`No project`}
                render={
                  <span dir="auto" className="truncate text-xs">
                    {name || gt`No project`}
                  </span>
                }
              />
              <MeasureCell value={waiting} peak={waitingPeak} fill="bg-info" />
              <MeasureCell value={running} peak={runningPeak} fill="bg-foreground/80" />
              <MeasureCell value={completed} peak={completedPeak} fill="bg-foreground/30" />
            </div>
          ))}
        </div>
        {ranking.length === 0 ? (
          <p className="col-span-full py-6 text-center text-muted-foreground">
            {gt`No activity in this window.`}
          </p>
        ) : null}
      </div>
    </DeckPanel>
  );
}

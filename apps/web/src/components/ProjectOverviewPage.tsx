import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ArrowRightIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useQuotaReadings } from "../hooks/useQuotaReadings";
import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { cn } from "../lib/utils";
import { useDelegatedUnderParent, useQuietThreadShells } from "../state/entities";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../state/environments";
import { DeckPage } from "./deck/DeckPage";
import { FleetPanel } from "./deck/FleetPanel";
import { buildFleetLanes } from "./deck/fleetTimeline.logic";
import { QuotaPanel } from "./deck/QuotaPanel";
import { type DeckStatus, DeckStatusGlyph } from "./deck/statusLanguage";
import { TrendsSection } from "./deck/TrendsSection";
import { useDeckNow } from "./deck/useDeckNow";
import { LauncherMotionToggle } from "./OverviewLauncher";
import {
  OVERVIEW_QUIET_AFTER_MS,
  overviewElapsedMs,
  overviewLastSignal,
  overviewPageRows,
  type OverviewRows,
} from "./ProjectOverview.logic";
import { Button } from "./ui/button";

function Tally({
  status,
  count,
  children,
}: {
  status: DeckStatus;
  count: number;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "hidden items-center gap-1.5 whitespace-nowrap @3xl/overview:inline-flex",
        count === 0 && "opacity-60",
      )}
    >
      <DeckStatusGlyph status={status} className="size-3" />
      {children}
      <b className="font-semibold text-foreground">{count}</b>
    </span>
  );
}

/** What the lists hold, in one line; the count that wants the user leads to them. */
function OverviewTally({ rows, now }: { rows: OverviewRows; now: number }) {
  const gt = useGT();
  const { waiting, running, later } = rows;
  const stalled = running.filter(
    ({ entry }) =>
      overviewElapsedMs(overviewLastSignal(entry.thread), now) >= OVERVIEW_QUIET_AFTER_MS,
  ).length;
  return (
    <div className="flex items-center gap-x-4 text-xs text-muted-foreground tabular-nums">
      <Button size="xs" variant="outline" render={<Link to="/" />}>
        <DeckStatusGlyph status={waiting.length > 0 ? "input" : "idle"} className="size-3" />
        {gt`Waiting for you`}
        <b className="font-semibold">{waiting.length}</b>
        <ArrowRightIcon aria-hidden className="rtl:rotate-180" />
      </Button>
      <Tally status="running" count={running.length}>{gt`In progress`}</Tally>
      {stalled > 0 ? <Tally status="quiet" count={stalled}>{gt`Gone quiet`}</Tally> : null}
      <Tally status="later" count={later.length}>{gt`Revisit later`}</Tally>
    </div>
  );
}

/** The instrument half of the deck: machines, quotas and trends, with no list to work through. */
export function ProjectOverviewPage() {
  const gt = useGT();
  const now = useDeckNow();
  const overview = useSidebarOverview();
  const environments = useEnvironmentIdentities();
  const connected = new Set(useConnectedEnvironmentIds());
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const { readings: quotas } = useQuotaReadings();
  const machines = new Map(environments.map(({ environmentId, label }) => [environmentId, label]));
  const { selectedMachineId, selectMachine } = overview;
  const rows = overviewPageRows(overview, { environmentId: selectedMachineId }, now);

  return (
    <DeckPage
      name="overview"
      title={gt`Overview`}
      overview={overview}
      summary={<OverviewTally rows={rows} now={now} />}
      actions={<LauncherMotionToggle />}
    >
      {environments.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 @5xl/overview:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
          <FleetPanel
            className={cn(quotas.length === 0 && "@5xl/overview:col-span-full")}
            machines={machines}
            connected={connected}
            countsByEnvironment={overview.countsByEnvironment}
            selectedMachineId={selectedMachineId}
            onSelect={(id) => selectMachine(selectedMachineId === id ? null : id)}
            lanes={buildFleetLanes({
              threads,
              delegatedUnderParent,
              rows: overviewPageRows(overview, {}, now),
              now,
            })}
            quotas={quotas}
            now={now}
          />
          {quotas.length > 0 ? <QuotaPanel quotas={quotas} now={now} /> : null}
        </div>
      ) : null}
      <TrendsSection
        groups={overview.groups}
        environmentId={selectedMachineId}
        now={now}
        rows={rows}
        machines={machines}
      />
    </DeckPage>
  );
}

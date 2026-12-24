import { useGT } from "gt-react";
import { MoonIcon, SunIcon } from "lucide-react";
import { type ReactNode, useId, useState } from "react";

import type { overviewRhythm } from "../ProjectOverview.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { DECK_TITLE, DeckHeader, DeckPanel } from "./DeckPanel";
import { type DialHour, HourDial, skyColor } from "./HourDial";

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const isDay = (hour: number) => hour >= 6 && hour < 18;
const clock = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;
const total = ({ started, finished }: DialHour) => started + finished;

function Row({ mark, label, children }: { mark: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span aria-hidden className="flex w-3.5 shrink-0 justify-center">
        {mark}
      </span>
      <dt className="min-w-0 truncate text-muted-foreground">{label}</dt>
      <dd className="ms-auto font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/** Which hours of the day the work falls into, on the face of a 24-hour clock. */
export function RhythmPanel({
  rows,
  days,
  now,
  className,
}: {
  rows: ReturnType<typeof overviewRhythm>;
  days: number;
  now: number;
  className?: string;
}) {
  const gt = useGT();
  const headingId = useId();
  const [hovered, setHovered] = useState<number | null>(null);
  const hours = HOURS.map((hour) =>
    rows.reduce(
      (sum, row) => ({
        started: sum.started + row.hours[hour]!.started,
        finished: sum.finished + row.hours[hour]!.finished,
      }),
      { started: 0, finished: 0 },
    ),
  );
  const sum = (read: (hour: DialHour) => number, within: (hour: number) => boolean = () => true) =>
    hours.reduce((all, hour, index) => all + (within(index) ? read(hour) : 0), 0);
  const all = sum(total);
  const byDay = sum(total, isDay);
  const busiest = hours.reduce(
    (best, hour, index) => (total(hour) > total(hours[best]!) ? index : best),
    0,
  );
  const shown = hovered ?? (all > 0 ? busiest : null);
  const time = new Date(now);
  return (
    <DeckPanel aria-labelledby={headingId} className={className}>
      <DeckHeader>
        <SharedTooltipTrigger
          label={gt`When threads start and when their latest run finishes, from the threads loaded here.`}
          render={<h2 id={headingId} className={DECK_TITLE}>{gt`Active hours`}</h2>}
        />
        <span className="text-2xs text-muted-foreground tabular-nums">
          {gt`Last ${{ days }} days`}
        </span>
        <span className="ms-auto flex items-center gap-1.5 text-2xs text-muted-foreground tabular-nums">
          <span aria-hidden className="h-2.5 w-0.5 bg-foreground" />
          {gt({ context: "the current time, marked on a clock face" })`Now`}
        </span>
      </DeckHeader>
      <div className="flex flex-1 flex-wrap items-center justify-center gap-x-9 gap-y-7 px-7 py-5">
        <HourDial
          hours={hours}
          now={time.getHours() + time.getMinutes() / 60}
          selected={hovered}
          onSelect={setHovered}
          className="w-54"
        >
          {shown === null ? null : (
            <>
              <span className="text-3xs text-muted-foreground">
                {hovered === null ? gt`Busiest` : `– ${clock(shown + 1)}`}
              </span>
              <span className="text-lg leading-tight font-semibold tabular-nums">
                {clock(shown)}
              </span>
            </>
          )}
        </HourDial>
        <dl className="flex w-40 max-w-full flex-1 flex-col gap-2 text-xs">
          <Row
            mark={
              <span
                className="h-3 w-1.5 rounded-full"
                style={{ background: skyColor(shown === null ? 12 : shown + 0.5) }}
              />
            }
            label={gt`Finished`}
          >
            {hovered === null ? sum((hour) => hour.finished) : hours[hovered]!.finished}
          </Row>
          <Row
            mark={<span className="h-3 w-1 rounded-full bg-foreground/35" />}
            label={gt`Created`}
          >
            {hovered === null ? sum((hour) => hour.started) : hours[hovered]!.started}
          </Row>
          <div
            aria-hidden
            className="mt-2 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-foreground/10"
          >
            {all > 0 ? (
              <>
                <span style={{ flexGrow: byDay, background: skyColor(12) }} />
                <span style={{ flexGrow: all - byDay, background: skyColor(0) }} />
              </>
            ) : null}
          </div>
          <Row
            mark={<SunIcon className="size-3.5" style={{ color: skyColor(12) }} />}
            label={gt({ context: "6:00 to 18:00" })`Day`}
          >
            {all > 0 ? `${Math.round((byDay / all) * 100)}%` : "–"}
          </Row>
          <Row
            mark={<MoonIcon className="size-3.5" style={{ color: skyColor(0) }} />}
            label={gt({ context: "18:00 to 6:00" })`Night`}
          >
            {all > 0 ? `${100 - Math.round((byDay / all) * 100)}%` : "–"}
          </Row>
        </dl>
        <table className="sr-only">
          <tbody>
            {hours.map((hour, index) =>
              total(hour) > 0 ? (
                <tr key={HOURS[index]}>
                  <th scope="row">{clock(index)}</th>
                  <td>{`${gt`Finished`} ${hour.finished}`}</td>
                  <td>{`${gt`Created`} ${hour.started}`}</td>
                </tr>
              ) : null,
            )}
          </tbody>
        </table>
      </div>
    </DeckPanel>
  );
}

import { MoonIcon, SunIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";

const SIZE = 224;
const CENTER = SIZE / 2;
/** The sky: the ring both kinds of bars grow from. */
const RING = 65;
const OUTWARD = RING + 6.5;
const INWARD = RING - 6.5;
const REACH = 25;
const SKY_STEPS = 96;

/** Noon is up and midnight down, so the dial stands the way the sun does. */
function point(hour: number, radius: number) {
  const angle = ((hour - 18) / 12) * Math.PI;
  return `${(CENTER + radius * Math.cos(angle)).toFixed(2)} ${(CENTER + radius * Math.sin(angle)).toFixed(2)}`;
}

const spoke = (hour: number, from: number, to: number) =>
  `M${point(hour, from)}L${point(hour, to)}`;
const arc = (from: number, to: number, radius: number) =>
  `M${point(from, radius)}A${radius} ${radius} 0 0 1 ${point(to, radius)}`;

/** Hue, chroma, and lightness on a light and on a dark card, by how much of the day has come up. */
const SKY = [
  { at: 0, color: [274, 0.17, 0.5, 0.64] },
  { at: 0.35, color: [335, 0.17, 0.55, 0.68] },
  { at: 0.55, color: [404, 0.17, 0.64, 0.74] },
  { at: 1, color: [435, 0.155, 0.71, 0.83] },
] as const;

export function skyColor(hour: number) {
  const day = (1 - Math.cos((hour / 12) * Math.PI)) / 2;
  const next = Math.max(
    1,
    SKY.findIndex(({ at }) => at >= day),
  );
  const [from, to] = [SKY[next - 1]!, SKY[next]!];
  const share = (day - from.at) / (to.at - from.at);
  const [hue, chroma, onLight, onDark] = from.color.map(
    (value, index) => value + (to.color[index]! - value) * share,
  );
  const ink = (lightness: number) =>
    `oklch(${lightness.toFixed(3)} ${chroma!.toFixed(3)} ${(hue! % 360).toFixed(1)})`;
  return `light-dark(${ink(onLight!)}, ${ink(onDark!)})`;
}

const MARKS = [
  { hour: 12, Icon: SunIcon, className: "bottom-full left-1/2 -translate-x-1/2" },
  { hour: 18, Icon: null, className: "top-1/2 left-full -translate-y-1/2" },
  { hour: 0, Icon: MoonIcon, className: "top-full left-1/2 -translate-x-1/2" },
  { hour: 6, Icon: null, className: "top-1/2 right-full -translate-y-1/2" },
];

export interface DialHour {
  readonly started: number;
  readonly finished: number;
}

/**
 * The hours of a day around a clock face. What finished in an hour stands outward in the color
 * of the sky at that time; what was started in it points inward, on the same scale.
 */
export function HourDial({
  hours,
  now,
  selected,
  onSelect,
  children,
  className,
}: {
  hours: readonly DialHour[];
  /** The time of day in hours, for the needle. */
  now: number;
  selected: number | null;
  onSelect: (hour: number | null) => void;
  /** What stands in the middle. */
  children: ReactNode;
  className?: string;
}) {
  const peak = Math.max(1, ...hours.flatMap(({ started, finished }) => [started, finished]));
  const reach = (count: number) => (count / peak) * REACH;
  return (
    <div dir="ltr" className={cn("relative aspect-square", className)}>
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        aria-hidden
        className="absolute inset-0 size-full"
        onPointerLeave={() => onSelect(null)}
      >
        <g fill="none" strokeLinecap="butt">
          <circle
            cx={CENTER}
            cy={CENTER}
            r={OUTWARD + REACH + 2}
            strokeWidth="0.75"
            className="stroke-foreground/10"
          />
          {hours.map((_, hour) => (
            <path
              // oxlint-disable-next-line react/no-array-index-key -- the index is the hour
              key={hour}
              d={spoke(hour, OUTWARD + REACH + 2, OUTWARD + REACH + (hour % 6 === 0 ? 6 : 4))}
              strokeWidth="1"
              className={hour % 6 === 0 ? "stroke-foreground/50" : "stroke-foreground/20"}
            />
          ))}
          {Array.from({ length: SKY_STEPS }, (_, step) => {
            const from = (step * 24) / SKY_STEPS;
            return (
              <path
                key={from}
                // Overlaps the next step a little; butted ends would show hairlines.
                d={arc(from, from + 24 / SKY_STEPS + 0.03, RING)}
                strokeWidth="3.5"
                stroke={skyColor(from + 12 / SKY_STEPS)}
              />
            );
          })}
        </g>
        {hours.map(({ started, finished }, hour) => {
          const at = hour + 0.5;
          const reveal = {
            pathLength: 1,
            strokeDasharray: "1 1",
            className:
              "transition-[stroke-dashoffset] duration-700 ease-out [stroke-dashoffset:0] motion-reduce:transition-none starting:[stroke-dashoffset:1]",
            style: { transitionDelay: `${hour * 18}ms` },
          };
          return (
            <g
              // oxlint-disable-next-line react/no-array-index-key -- the index is the hour
              key={hour}
              fill="none"
              strokeLinecap="round"
              className={cn(
                "transition-opacity duration-150",
                selected !== null && selected !== hour && "opacity-30",
              )}
            >
              {finished > 0 ? (
                <path
                  {...reveal}
                  d={spoke(at, OUTWARD, OUTWARD + reach(finished))}
                  strokeWidth="8"
                  stroke={skyColor(at)}
                />
              ) : null}
              {started > 0 ? (
                <path
                  {...reveal}
                  d={spoke(at, INWARD, INWARD - reach(started))}
                  strokeWidth="4"
                  className={cn(reveal.className, "stroke-foreground/35")}
                />
              ) : null}
            </g>
          );
        })}
        <path
          d={spoke(now, RING - 5, RING + 5)}
          strokeWidth="5"
          fill="none"
          className="stroke-card"
        />
        <path
          d={spoke(now, RING - 5, RING + 5)}
          strokeWidth="2"
          fill="none"
          className="stroke-foreground"
        />
        {hours.map((_, hour) => (
          <path
            // oxlint-disable-next-line react/no-array-index-key -- the index is the hour
            key={hour}
            d={`M${point(hour, 34)}L${point(hour, SIZE / 2)}A${SIZE / 2} ${SIZE / 2} 0 0 1 ${point(hour + 1, SIZE / 2)}L${point(hour + 1, 34)}Z`}
            data-hour={hour}
            fill="transparent"
            onPointerEnter={() => onSelect(hour)}
          />
        ))}
      </svg>
      {MARKS.map(({ hour, Icon, className: place }) => (
        <span
          key={hour}
          aria-hidden
          className={cn(
            "pointer-events-none absolute flex items-center gap-1 font-mono text-3xs leading-none text-muted-foreground tabular-nums",
            place,
          )}
        >
          {Icon ? <Icon className="size-3" style={{ color: skyColor(hour) }} /> : null}
          {String(hour).padStart(2, "0")}
        </span>
      ))}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {children}
      </div>
    </div>
  );
}

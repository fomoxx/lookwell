import { cn } from "../../lib/utils";
import { quotaTone, type QuotaTone } from "./quota.logic";

const START = 135;
const SWEEP = 270;
const CENTER = 40;
const OUTER = 31.5;
const INNER = 24.5;
const TICKS = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1];

const STROKE: Record<QuotaTone, string> = {
  ok: "stroke-foreground/80",
  low: "stroke-warning",
  critical: "stroke-error",
};

function point(share: number, radius: number) {
  const angle = ((START + SWEEP * share) * Math.PI) / 180;
  return [CENTER + radius * Math.cos(angle), CENTER + radius * Math.sin(angle)] as const;
}

function arc(share: number, radius: number) {
  const [x1, y1] = point(0, radius);
  const [x2, y2] = point(share, radius);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${radius} ${radius} 0 ${share * SWEEP > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

function spoke(share: number, from: number, to: number) {
  const at = (radius: number) => point(share, radius).map((n) => n.toFixed(2));
  return `M${at(from).join(" ")}L${at(to).join(" ")}`;
}

function DialArc({
  remaining,
  timeLeft,
  radius,
  width,
}: {
  remaining: number;
  timeLeft: number | null;
  radius: number;
  width: number;
}) {
  const share = Math.max(0, Math.min(1, remaining / 100));
  const needle = timeLeft === null ? null : Math.max(0, Math.min(1, timeLeft / 100));
  const reach = width / 2 + 1.75;
  return (
    <g strokeLinecap="butt" fill="none">
      <path d={arc(1, radius)} strokeWidth={width} className="stroke-foreground/10" />
      {share > 0 ? (
        <path
          d={arc(1, radius)}
          pathLength={100}
          strokeDasharray={`${share * 100} 100`}
          strokeWidth={width}
          className={cn(
            "transition-[stroke-dasharray] duration-500 ease-out motion-reduce:transition-none",
            STROKE[quotaTone(remaining)],
          )}
        />
      ) : null}
      {needle === null ? null : (
        <>
          <path
            d={spoke(needle, radius - reach, radius + reach)}
            strokeWidth="4"
            className="stroke-card"
          />
          <path
            d={spoke(needle, radius - reach, radius + reach)}
            strokeWidth="1.5"
            className="stroke-foreground"
          />
        </>
      )}
    </g>
  );
}

/**
 * Two rings read against each other: the lit arc is what is left to spend, and the needle is
 * what is left of the window's time. An arc that stops short of its needle burns too fast.
 */
export function QuotaDial({
  remaining,
  timeLeft,
  session,
  className,
}: {
  remaining: number;
  timeLeft: number | null;
  session: { readonly remaining: number; readonly timeLeft: number | null } | null;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 80 80" aria-hidden className={className}>
      <g strokeWidth="1">
        {TICKS.map((tick, index) => (
          <path
            key={tick}
            d={spoke(tick, 36.5, index % 4 === 0 ? 39.5 : 38)}
            className={index % 4 === 0 ? "stroke-foreground/45" : "stroke-foreground/20"}
          />
        ))}
      </g>
      <DialArc remaining={remaining} timeLeft={timeLeft} radius={OUTER} width={5} />
      {session ? (
        <DialArc
          remaining={session.remaining}
          timeLeft={session.timeLeft}
          radius={INNER}
          width={2.5}
        />
      ) : null}
    </svg>
  );
}

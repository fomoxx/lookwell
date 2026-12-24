import { cn } from "../../lib/utils";
import { isMachineUsageHigh } from "../../state/machineStatus.logic";

/**
 * A bar graph of small lamps, read like a level meter on hardware. The lamps are one mask over a
 * track and a fill, so a meter costs two elements however long it is.
 */
export function LedMeter({ value, className }: { value: number | null; className?: string }) {
  const high = isMachineUsageHigh(value);
  return (
    <span
      aria-hidden
      className={cn(
        "relative block h-1.5 min-w-8 overflow-hidden [mask-image:repeating-linear-gradient(90deg,#000_0_3px,transparent_3px_5px)]",
        className,
      )}
    >
      <span className="absolute inset-0 bg-foreground/12" />
      {value === null ? null : (
        <span
          className={cn(
            "absolute inset-y-0 start-0 transition-[width] duration-500 ease-out motion-reduce:transition-none",
            high ? "bg-warning" : "bg-foreground/75",
          )}
          // The first lamp stays lit for any reading, so a quiet machine differs from a silent one.
          style={{ width: `max(3px, ${value * 100}%)` }}
        />
      )}
    </span>
  );
}

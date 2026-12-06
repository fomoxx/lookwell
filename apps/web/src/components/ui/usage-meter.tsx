import { cn } from "~/lib/utils";

export function UsageMeter({
  label,
  value,
  max,
  valueText,
  segments,
  warning = false,
}: {
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly valueText?: string;
  readonly segments?: number;
  readonly warning?: boolean;
}) {
  const boundedValue = Math.min(max, Math.max(0, value));
  const fraction = max > 0 ? boundedValue / max : 0;
  const fill = warning ? "bg-warning" : "bg-foreground/72";
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={boundedValue}
      aria-valuetext={valueText}
      className="flex h-1.5 gap-1"
    >
      {segments === undefined ? (
        <span className="flex-1 overflow-hidden rounded-full bg-muted">
          <span
            className={cn("block h-full rounded-full", fill)}
            style={{ width: `${fraction * 100}%` }}
          />
        </span>
      ) : (
        Array.from({ length: segments }, (_, index) => (
          <span
            key={index}
            className={cn("flex-1 rounded-full", index < fraction * segments ? fill : "bg-muted")}
          />
        ))
      )}
    </div>
  );
}

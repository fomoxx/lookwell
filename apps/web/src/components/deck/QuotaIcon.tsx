import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import type { QuotaReading } from "./quota.logic";

export function QuotaIcon({
  quota,
  className,
}: {
  quota: Pick<QuotaReading, "driver" | "label">;
  className?: string;
}) {
  return (
    <ProviderInstanceIcon
      driverKind={quota.driver}
      displayName={quota.label}
      size="compact"
      iconClassName={className ?? "size-3.5"}
    />
  );
}

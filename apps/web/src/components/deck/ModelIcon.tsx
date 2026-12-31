import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { formatModelSlugName } from "@t3tools/shared/model";

import { cn } from "../../lib/utils";
import { deriveProviderInstanceEntries, shouldShowInstanceBadge } from "../../providerInstances";
import { useEnvironmentProvidersIgnoringCheckedAt } from "../../state/environments";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { getTriggerDisplayModelName } from "../chat/providerIconUtils";
import type { OverviewEntry } from "../ProjectOverview.logic";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

/** The model a thread is set to: the logo of who runs it, and its name on hover. */
export function ModelIcon({ entry, className }: { entry: OverviewEntry; className?: string }) {
  const { instanceId, model: slug } = entry.thread.modelSelection;
  const instances = deriveProviderInstanceEntries(
    useEnvironmentProvidersIgnoringCheckedAt().get(entry.environmentId) ?? [],
  );
  const provider = instances.find((candidate) => candidate.instanceId === instanceId);
  const model = provider?.models.find((candidate) => candidate.slug === slug);
  const name = model
    ? getTriggerDisplayModelName(model, provider?.driverKind)
    : formatModelSlugName(slug);
  return (
    <SharedTooltipTrigger
      label={name}
      render={
        <span
          role="img"
          aria-label={name}
          className={cn("inline-flex shrink-0 items-center", className)}
        />
      }
    >
      <ProviderInstanceIcon
        // Built-in instances are named after their driver, which covers a machine still connecting.
        driverKind={provider?.driverKind ?? ProviderDriverKind.make(instanceId)}
        displayName={provider?.displayName ?? instanceId}
        accentColor={provider?.accentColor}
        acpRegistryAgentId={provider?.acpRegistryAgentId}
        acpRegistryIconUrl={provider?.acpRegistryIconUrl}
        showBadge={provider !== undefined && shouldShowInstanceBadge(provider, instances)}
        size="compact"
      />
    </SharedTooltipTrigger>
  );
}

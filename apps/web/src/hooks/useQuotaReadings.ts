import { useAtomValue } from "@effect/atom-react";
import { collectLimitAccounts, collectLimitPools } from "@t3tools/shared/usageLimits";

import { readQuota } from "../components/deck/quota.logic";
import { environmentPresentations } from "../state/presentation";
import { useNowMinute } from "./useNowMinute";

/** Each provider's remaining allowance across every machine, re-read on the shared minute clock. */
export function useQuotaReadings() {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const minute = useNowMinute();
  const now = Date.parse(`${minute}:00.000Z`);
  const readings = collectLimitPools(collectLimitAccounts(presentations), now).flatMap(
    (pool) => readQuota(pool, now) ?? [],
  );
  return { readings, now };
}

import { AuthOrchestrationReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useMessages } from "gt-react";

import { useEnvironmentQuery } from "../state/query";
import { serverEnvironment } from "../state/server";
import { useEnvironmentScope } from "../state/session";
import { LIVE_REFRESH_MIN_INTERVAL_MS, useLiveRefresh } from "./useLiveRefresh";

export function useHostResources(environmentId: EnvironmentId, connected: boolean) {
  const messages = useMessages();
  const canRead = useEnvironmentScope(environmentId, AuthOrchestrationReadScope);
  const enabled = connected && canRead;
  const query = useEnvironmentQuery(
    enabled ? serverEnvironment.hostResources({ environmentId, input: {} }) : null,
    messages,
  );
  useLiveRefresh(query.isPending ? null : query.refresh, {
    enabled,
    intervalMs: LIVE_REFRESH_MIN_INTERVAL_MS,
    key: `machineStatus.hostResources.${environmentId}`,
  });
  return query;
}

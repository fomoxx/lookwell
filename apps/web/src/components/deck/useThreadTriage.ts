import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  type AtomCommandResult,
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { canSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { useGT, useMessages } from "gt-react";
import { useState } from "react";

import type { useThreadActions } from "../../hooks/useThreadActions";
import { useEnvironmentScopeDenied } from "../../state/session";
import type { OverviewEntry } from "../ProjectOverview.logic";
import { stackedThreadToast, toastManager } from "../ui/toast";

export type DeckActions = Pick<
  ReturnType<typeof useThreadActions>,
  "settleThread" | "snoozeThread"
>;

/** Settle and snooze for one row, with its busy state and failure toasts. */
export function useThreadTriage(
  entry: OverviewEntry,
  supported: boolean,
  actions: DeckActions,
  now: number,
) {
  const gt = useGT();
  const m = useMessages();
  const [busy, setBusy] = useState(false);
  const denied = useEnvironmentScopeDenied(entry.environmentId, AuthOrchestrationOperateScope);
  const enabled = supported && !denied;
  const allowSnooze = enabled && canSnooze(entry.thread, { now: new Date(now).toISOString() });
  const run = async (title: string, action: () => Promise<AtomCommandResult<unknown, unknown>>) => {
    if (!enabled || busy) return;
    setBusy(true);
    const result = await action();
    setBusy(false);
    if (result._tag === "Failure" && !isAtomCommandInterrupted(result)) {
      toastManager.add(
        stackedThreadToast({
          type: "error",
          title,
          description:
            thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`An error occurred.`,
        }),
      );
    }
  };
  return {
    enabled,
    allowSnooze,
    busy,
    settle: () => void run(gt`Failed to settle thread`, () => actions.settleThread(entry.ref)),
    snooze: (until: string) =>
      void run(gt`Failed to snooze thread`, () => actions.snoozeThread(entry.ref, until)),
  };
}

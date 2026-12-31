import {
  fullAccessOverrideExplanation,
  PUSH_HOOKS_APPROVAL_QUESTION,
} from "@t3tools/client-runtime/state/thread-requests";
import type { EnvironmentId, RuntimeRequestId } from "@t3tools/contracts/baseSchemas";
import type { ProviderApprovalDecision } from "@t3tools/contracts/providerPolicy";
import { T, useMessages } from "gt-react";
import { useState, type ReactNode } from "react";

import type { PendingApproval } from "../../session-logic";
import { ApprovalText } from "../chat/ApprovalText";
import { ComposerPendingApprovalActions } from "../chat/ComposerPendingApprovalActions";
import { PushHooksApprovalDetails } from "../chat/PushHooksApprovalDetails";

/**
 * What the agent asks to run, in full or scrollable, and the answer. Keyed by request, so its
 * keys arm afresh.
 */
export function GateApproval({
  environmentId,
  approval,
  responding,
  disabled,
  current,
  onRespond,
  children,
}: {
  environmentId: EnvironmentId;
  approval: PendingApproval;
  responding: boolean;
  disabled: boolean;
  /** Only the thread the keys act on shows them. */
  current: boolean;
  onRespond: (requestId: RuntimeRequestId, decision: ProviderApprovalDecision) => Promise<unknown>;
  /** What else the row of buttons holds. */
  children: ReactNode;
}) {
  const m = useMessages();
  const [shownAt] = useState(() => performance.now());
  const live = approval.responseCapability === "live";
  return (
    <div data-shown-at={shownAt} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-col gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs">
        {approval.pushHooks ? (
          <>
            <p>{m(PUSH_HOOKS_APPROVAL_QUESTION)}</p>
            <PushHooksApprovalDetails pushHooks={approval.pushHooks} />
          </>
        ) : (
          <ApprovalText text={approval.detail || approval.requestKind} className="max-h-15" />
        )}
      </div>
      {approval.appName ? (
        <p className="text-xs text-muted-foreground">{approval.appName}</p>
      ) : null}
      {approval.reason ? (
        <p dir="auto" className="text-xs text-muted-foreground wrap-anywhere">
          {approval.reason}
        </p>
      ) : null}
      {approval.fullAccessOverride ? (
        <p className="text-xs text-muted-foreground">
          {fullAccessOverrideExplanation(approval.fullAccessOverride, m)}
        </p>
      ) : null}
      {live ? null : (
        <p className="text-xs text-warning-foreground">
          <T>Provider process is gone. Interrupt or restart the run to respond.</T>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {live ? (
          <ComposerPendingApprovalActions
            environmentId={environmentId}
            requestId={approval.requestId}
            isResponding={responding}
            canRespond={live}
            dense
            disabled={disabled}
            options={approval.options}
            shortcuts={current ? { accept: "Y", decline: "N" } : undefined}
            onRespondToApproval={onRespond}
          />
        ) : null}
        {children}
      </div>
    </div>
  );
}

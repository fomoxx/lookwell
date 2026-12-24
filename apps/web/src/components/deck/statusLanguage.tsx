import { msg, type Msg } from "gt-react";
import {
  CircleCheckIcon,
  CircleDotIcon,
  ClockIcon,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import {
  AgentQuietIcon,
  AgentRunningIcon,
  AlarmClockFilledIcon,
  CircleAlertFilledIcon,
  CircleCheckFilledIcon,
  CircleHelpFilledIcon,
  CirclePauseFilledIcon,
  type Icon,
  ShieldAlertFilledIcon,
  UserFilledIcon,
} from "../Icons";
import type { OverviewCategory, overviewWaitKind } from "../ProjectOverview.logic";

/*
 * The deck's status language, shared by every place that shows a thread's state:
 * a filled, colored glyph wants the user; an outlined one in ink does not. Color never
 * marks an agent that is simply working.
 */
export type DeckStatus = OverviewCategory | "quiet" | "later";

const GLYPHS: Record<DeckStatus, readonly [Icon | LucideIcon, string]> = {
  input: [CircleHelpFilledIcon, "text-info-foreground"],
  request: [UserFilledIcon, "text-info-foreground"],
  approval: [ShieldAlertFilledIcon, "text-warning-foreground"],
  failed: [CircleAlertFilledIcon, "text-error-foreground"],
  limited: [CirclePauseFilledIcon, "text-error-foreground"],
  review: [CircleCheckFilledIcon, "text-success-foreground"],
  woke: [AlarmClockFilledIcon, "text-success-foreground"],
  followup: [CircleCheckIcon, "text-muted-foreground"],
  running: [AgentRunningIcon, "text-foreground/80"],
  quiet: [AgentQuietIcon, "text-warning-foreground"],
  later: [ClockIcon, "text-muted-foreground"],
  idle: [CircleDotIcon, "text-muted-foreground/60"],
};

export function DeckStatusGlyph({
  status,
  className,
  ...props
}: Omit<LucideProps, "ref"> & { status: DeckStatus }) {
  const [Glyph, tone] = GLYPHS[status];
  return <Glyph aria-hidden className={cn("size-3.5 shrink-0", tone, className)} {...props} />;
}

const BLOCKED = "font-semibold text-background";
const CHIPS: Record<DeckStatus, string> = {
  input: `${BLOCKED} bg-info-foreground`,
  request: `${BLOCKED} bg-info-foreground`,
  approval: `${BLOCKED} bg-warning-foreground`,
  failed: `${BLOCKED} bg-error-foreground`,
  limited: `${BLOCKED} bg-error-foreground`,
  review: "bg-success/15 text-success-foreground",
  woke: "bg-success/15 text-success-foreground",
  followup: "border-border text-muted-foreground",
  running: "border-border text-foreground",
  quiet: "border-warning-foreground/50 text-warning-foreground",
  later: "border-border text-muted-foreground",
  idle: "border-border text-muted-foreground",
};

/**
 * A thread's state in words. How full the chip is tells how much it wants the user: solid stands
 * still without them, tinted has news, an outline can wait.
 */
export function DeckStatusChip({ status, children }: { status: DeckStatus; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center gap-1 rounded-md border border-transparent px-1.5 text-xs font-medium whitespace-nowrap",
        CHIPS[status],
      )}
    >
      <DeckStatusGlyph status={status} className="text-current" />
      {children}
    </span>
  );
}

export const DECK_STATUS_LABELS = {
  input: msg`Your reply needed`,
  approval: msg`Your approval needed`,
  request: msg`Guest request`,
  limited: msg`Usage limit reached`,
  failed: msg({ context: "thread status in the overview" })`Error`,
  woke: msg({ context: "thread status in the overview: woke from snooze" })`Woke`,
  review: msg({ context: "unread completed thread status in the overview" })`Completed`,
  followup: msg({ context: "opened unsettled thread status in the overview" })`Follow up`,
} satisfies Record<Exclude<OverviewCategory, "idle" | "running">, string | Msg>;

type WaitType = ReturnType<typeof overviewWaitKind>;

/** The glyph that stands for a whole kind of wait, and the fill its marks use in charts. */
export const WAIT_TYPE_STYLE: Record<WaitType, { status: DeckStatus; fill: string }> = {
  reply: { status: "input", fill: "bg-info" },
  approval: { status: "approval", fill: "bg-warning" },
  error: { status: "failed", fill: "bg-error" },
  review: { status: "review", fill: "bg-success" },
};

export const WAIT_LABELS: Record<WaitType, string | Msg> = {
  reply: msg`Needs reply`,
  approval: msg`Needs approval`,
  error: msg`Issues`,
  review: msg({ context: "completed or woken threads awaiting review in overview" })`Follow-ups`,
};

import { selectPendingRequests } from "../chat/threadSelections";
import { useThreadStructureValue } from "../../state/entities";
import * as Option from "effect/Option";
import { useGT, useMessages } from "gt-react";
import { AlarmClockIcon, CheckIcon, ClockIcon } from "lucide-react";
import { type ReactNode, useId, useRef } from "react";

import { useComposerDraftStore } from "../../composerDraftStore";
import { cn } from "../../lib/utils";
import { useEnvironmentThread } from "../../state/threads";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { usePendingThreadRequests } from "../chat/usePendingThreadRequests";
import {
  overviewElapsedMs,
  type OverviewEntry,
  overviewWaitingSince,
  overviewWaitKind,
} from "../ProjectOverview.logic";
import { ThreadSnoozeMenu } from "../ThreadSnoozeMenu";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Skeleton } from "../ui/skeleton";
import { toastManager } from "../ui/toast";
import { deckDuration } from "./deckDuration";
import { GateApproval } from "./GateApproval";
import { useDeckStatus } from "./GateLine";
import { GateQuestion, isQuickQuestion } from "./GateQuestion";
import { ModelIcon } from "./ModelIcon";
import { DeckStatusChip } from "./statusLanguage";
import { ExcerptLoader, useExcerpt } from "./threadExcerpts";
import { ThreadLink } from "./ThreadLink";
import { type DeckActions, useThreadTriage } from "./useThreadTriage";

type Triage = ReturnType<typeof useThreadTriage>;

interface CardProps {
  entry: OverviewEntry;
  supported: boolean;
  actions: DeckActions;
  now: number;
  /** The one the keys act on. */
  current: boolean;
  /** May load the thread, for its open question or the first words of its reply. */
  live: boolean;
  onSelect: () => void;
  onOpen: (entry: OverviewEntry) => void;
}

/** Waits for an answer that only the loaded thread can show. */
export const asksInside = ({ category }: OverviewEntry) =>
  category === "input" || category === "approval";

/** Triage beside the answers. It is always laid out, so nothing moves under the pointer. */
function CardTools({
  entry,
  current,
  triage,
  settle = false,
}: Pick<CardProps, "entry" | "current"> & {
  triage: Triage;
  /** The card has no Settle button of its own. */
  settle?: boolean;
}) {
  const gt = useGT();
  return (
    <span
      className={cn(
        "ms-auto flex items-center gap-0.5 pointer-coarse:gap-3",
        !current &&
          "opacity-0 group-hover/card:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100",
      )}
    >
      {settle && triage.enabled ? (
        <SharedTooltipTrigger
          label={gt`Settle thread (${{ shortcut: "E" }})`}
          render={
            <Button
              size="icon-xs"
              variant="ghost-muted"
              disabled={triage.busy}
              aria-label={gt`Settle ${{ thread: entry.thread.title }}`}
              aria-keyshortcuts="E"
              onClick={triage.settle}
            />
          }
        >
          <CheckIcon aria-hidden />
        </SharedTooltipTrigger>
      ) : null}
      {triage.allowSnooze ? (
        <ThreadSnoozeMenu
          environmentId={entry.environmentId}
          label={gt`Revisit later`}
          shortcut="S"
          disabled={triage.busy}
          onSnooze={triage.snooze}
        >
          <ClockIcon aria-hidden />
        </ThreadSnoozeMenu>
      ) : null}
    </span>
  );
}

const Row = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-6 flex-wrap items-center gap-1.5">{children}</div>
);

/** Sign-ins, secrets, guest messages and long questions have their controls in the thread. */
function OpenButton({ entry, onOpen }: Pick<CardProps, "entry" | "onOpen">) {
  const gt = useGT();
  return <Button size="xs" onClick={() => onOpen(entry)}>{gt`Open thread`}</Button>;
}

function StepInside({
  entry,
  onOpen,
  children,
}: Pick<CardProps, "entry" | "onOpen"> & { children: ReactNode }) {
  const gt = useGT();
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {gt`This one needs a step inside the thread. Open it to continue.`}
      </p>
      <Row>
        <OpenButton entry={entry} onOpen={onOpen} />
        {children}
      </Row>
    </>
  );
}

/** The open question or approval, read from the thread itself. */
function Ask({
  entry,
  current,
  triage,
  onOpen,
}: Pick<CardProps, "entry" | "current" | "onOpen"> & { triage: Triage }) {
  const { thread, environmentId, ref } = entry;
  const { data, error } = useEnvironmentThread(environmentId, thread.id);
  const projection = Option.getOrNull(data);
  const pendingRequests = useThreadStructureValue(ref, selectPendingRequests);
  const setPrompt = useComposerDraftStore((state) => state.setPrompt);
  const composerRef = useRef<ChatComposerHandle | null>(null);
  const promptRef = useRef("");
  const requests = usePendingThreadRequests({
    environmentId,
    activeThreadId: thread.id,
    serverProjection: projection,
    pendingRequests,
    supportsQuestionAttachments: false,
    composerDraftTarget: ref,
    setComposerDraftPrompt: setPrompt,
    promptRef,
    composerRef,
    setThreadError: (_threadId, message) => {
      if (message) toastManager.add({ type: "error", title: message });
    },
  });
  const disabled = !triage.enabled || entry.offline;
  const approval = requests.activePendingApproval;
  const question = requests.activePendingUserInput;
  const tools = <CardTools entry={entry} current={current} triage={triage} settle />;
  if (approval) {
    return (
      <GateApproval
        key={approval.requestId}
        environmentId={environmentId}
        approval={approval}
        responding={requests.respondingRequestIds.includes(approval.requestId)}
        disabled={disabled}
        current={current}
        onRespond={requests.onRespondToApproval}
      >
        {tools}
      </GateApproval>
    );
  }
  if (question) {
    return (
      <GateQuestion
        key={question.requestId}
        input={question}
        responding={requests.activePendingIsResponding}
        disabled={disabled}
        current={current}
        onSelect={requests.onSelectActivePendingUserInputOption}
        onAdvance={requests.onAdvanceActivePendingUserInputStable}
      >
        {isQuickQuestion(question) ? null : <OpenButton entry={entry} onOpen={onOpen} />}
        {tools}
      </GateQuestion>
    );
  }
  if (projection || Option.isSome(error)) {
    return (
      <StepInside entry={entry} onOpen={onOpen}>
        {tools}
      </StepInside>
    );
  }
  return (
    <>
      <Skeleton className="my-0.5 h-3 w-3/5" />
      <Row>
        <Skeleton className="h-6 w-2/5" />
        {tools}
      </Row>
    </>
  );
}

/** A finished, failed or limited run: where it stands in one line, and what files it away. */
function Result({
  entry,
  now,
  current,
  live,
  triage,
}: Pick<CardProps, "entry" | "now" | "current" | "live"> & { triage: Triage }) {
  const gt = useGT();
  const m = useMessages();
  const { thread, category, seen } = entry;
  const excerpt = useExcerpt(entry);
  const resetsAt = category === "limited" ? thread.source.usageLimitResetAt : null;
  const resetsIn = resetsAt ? Date.parse(resetsAt) - now : 0;
  const text =
    resetsIn > 0
      ? gt`Resets in ${{ duration: deckDuration(resetsIn, m) }}`
      : excerpt || (category === "failed" ? thread.source.lastError : null);
  const done = overviewWaitKind(entry) === "review";
  return (
    <>
      {live && excerpt === undefined ? <ExcerptLoader entry={entry} /> : null}
      {text ? (
        <p dir="auto" className="truncate text-xs text-muted-foreground">
          {text}
        </p>
      ) : live && excerpt === undefined ? (
        <Skeleton className="my-0.5 h-3 w-3/5" />
      ) : null}
      <Row>
        {resetsAt && resetsIn > 0 && triage.allowSnooze ? (
          <Button
            size="xs"
            variant="outline"
            disabled={triage.busy}
            onClick={() => triage.snooze(resetsAt)}
          >
            <AlarmClockIcon aria-hidden />
            {gt`Back when the limit resets`}
          </Button>
        ) : null}
        {triage.enabled ? (
          <Button
            size="xs"
            variant={done && !seen ? "default" : "outline"}
            disabled={triage.busy}
            aria-keyshortcuts="E"
            onClick={triage.settle}
          >
            {gt({ context: "button: files a finished thread away" })`Settle`}
            {current ? (
              <Kbd aria-hidden variant="button">
                E
              </Kbd>
            ) : null}
          </Button>
        ) : null}
        <CardTools entry={entry} current={current} triage={triage} />
      </Row>
    </>
  );
}

/**
 * A thread that stopped at the user. What takes one press is decided here; for
 * everything else the whole card opens the thread.
 */
export function GateCard(props: CardProps) {
  const gt = useGT();
  const m = useMessages();
  const headingId = useId();
  const { entry, now, current, live, supported, actions, onSelect, onOpen } = props;
  const triage = useThreadTriage(entry, supported, actions, now);
  const { status, label } = useDeckStatus(entry, now);
  const tools = <CardTools entry={entry} current={current} triage={triage} settle />;
  return (
    <article
      data-queue-card={entry.key}
      data-flip={entry.key}
      aria-labelledby={headingId}
      aria-current={current || undefined}
      // The letters and Enter have to act on the card that has the focus. A button pressed with the
      // mouse waits for its click: the key hints that appear would move it from under the pointer.
      onFocus={(event) => {
        if (!current && event.target.matches("a, :focus-visible")) onSelect();
      }}
      onClick={(event) => {
        const card = event.currentTarget;
        if (!(event.target instanceof Element) || !card.contains(event.target)) return;
        const control = event.target.closest("a, button");
        if (!control) {
          // Marking the command to copy it is not a wish to leave.
          if (window.getSelection()?.isCollapsed) onOpen(entry);
          return;
        }
        if (!control.matches("button")) return;
        onSelect();
        // The pressed button may leave with its thread; the card hands the focus on instead.
        if (!control.matches("[aria-haspopup]")) {
          card.querySelector("a")?.focus({ preventScroll: true });
        }
      }}
      className={cn(
        // As wide as the strip allows, short enough that the next thread shows when there is one.
        "group/card @container/list min-w-0 shrink-0 grow basis-[min(28rem,100%-3.5rem)] cursor-pointer rounded-xl border bg-card px-3.5 py-2.5 shadow-xs/5 dark:shadow-none",
        current ? "border-ring" : "border-border hover:border-foreground/25",
      )}
    >
      <div className="flex h-full flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 @sm/list:flex-nowrap">
          <h3
            id={headingId}
            dir="auto"
            className="order-last line-clamp-2 min-w-0 basis-full text-sm font-medium wrap-anywhere @sm/list:order-none @sm/list:line-clamp-1 @sm/list:flex-1 @sm/list:basis-0"
          >
            <ThreadLink
              entry={entry}
              onOpen={onOpen}
              data-workspace-focus-default={current ? "" : undefined}
              className="outline-none"
            >
              {entry.thread.title}
            </ThreadLink>
          </h3>
          <span className="contents @sm/list:order-first @sm/list:flex">
            <DeckStatusChip status={status}>{label}</DeckStatusChip>
          </span>
          <span className="ms-auto flex shrink-0 items-center gap-1.5 text-2xs whitespace-nowrap text-muted-foreground tabular-nums">
            {entry.offline ? (
              <span className="rounded-sm bg-muted px-1">
                <span aria-hidden>{gt`Offline`}</span>
                <span className="sr-only">{gt`Offline, status as of last connection`}</span>
              </span>
            ) : null}
            {deckDuration(overviewElapsedMs(overviewWaitingSince(entry), now), m)}
            <ModelIcon entry={entry} className="ms-1" />
          </span>
        </div>
        {entry.category === "request" ? (
          <StepInside entry={entry} onOpen={onOpen}>
            {tools}
          </StepInside>
        ) : !asksInside(entry) ? (
          <Result entry={entry} now={now} current={current} live={live} triage={triage} />
        ) : live ? (
          <Ask entry={entry} current={current} triage={triage} onOpen={onOpen} />
        ) : (
          <Row>{tools}</Row>
        )}
      </div>
    </article>
  );
}

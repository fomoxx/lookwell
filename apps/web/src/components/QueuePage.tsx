import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { pickableProjectGroups } from "@t3tools/client-runtime/state/project-grouping";
import { useGT, useMessages, plural, part } from "gt-react";
import { PlusIcon, Undo2Icon } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";

import { openCommandPalette } from "../commandPaletteBus";
import {
  threadUndoLabel,
  undoLatestThreadAction,
  useThreadUndoNotice,
} from "../hooks/showThreadUndoNotice";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { useThreadActions } from "../hooks/useThreadActions";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import { isEditableFocused } from "../lib/editableFocus";
import type { SidebarProjectSnapshot } from "../sidebarProjectGrouping";
import {
  useAllEnvironmentShellsBootstrapped,
  useDelegatedUnderParent,
  useQuietThreadShells,
  useServerConfigs,
} from "../state/entities";
import { primaryServerKeybindingsAtom } from "../state/server";
import { buildThreadRouteParams } from "../threadRoutes";
import { DeckPage } from "./deck/DeckPage";
import { asksInside, GateCard } from "./deck/GateCard";
import { GATE_GRID, GateHeader, GateLine } from "./deck/GateLine";
import {
  buildGateLanes,
  NO_SELECTION,
  type QueueSelection,
  resolveQueueSelection,
} from "./deck/queue.logic";
import { useMissingExcerpts } from "./deck/threadExcerpts";
import { useDeckNow } from "./deck/useDeckNow";
import { useGateMotion } from "./deck/useGateMotion";
import { useStripWheel } from "./deck/useStripWheel";
import { NoProjectsPrompt } from "./NoProjectsHero";
import { type OverviewEntry, overviewPageRows } from "./ProjectOverview.logic";
import { registerQueueSurface } from "./projectOverviewNavigation";
import { Button } from "./ui/button";

/** Outlives the page, so coming back from a thread finds the gate as it was left. */
const useQueueSelection = create<QueueSelection>(() => NO_SELECTION);

/** An answer sent by a key pressed for the previous thread would be the wrong answer. */
const ARM_AFTER_MS = 400;

/** Only answers to a request have to wait; the rest can be undone. */
function isArmed(target: HTMLElement, currentSince: number) {
  const shownAt = target.closest<HTMLElement>("[data-shown-at]")?.dataset.shownAt;
  return !shownAt || performance.now() - Math.max(Number(shownAt), currentSince) >= ARM_AFTER_MS;
}

/** The faded part of a row, where a card is not really readable. */
const STRIP_EDGE_PX = 36;

/** Cards that may load their thread at a time: open questions stay loaded, replies are read once. */
const MAX_LIVE_CARDS = 8;

/** The sidebar's New thread rules: one project starts there, several open the project picker. */
function useQueueNewThread(groups: readonly SidebarProjectSnapshot[]) {
  const context = useHandleNewThread();
  return (shiftKey: boolean) => {
    const actionContext = {
      activeDraftThread: context.activeDraftThread,
      activeThread: context.activeThread ?? undefined,
      defaultProjectRef: context.defaultProjectRef,
      handleNewThread: context.handleNewThread,
    };
    const pickable = pickableProjectGroups(groups).length;
    if (shiftKey || pickable <= 1) {
      void startNewThreadFromContext(actionContext).then((started) => {
        if (!started) openCommandPalette({ open: "new-thread-in" });
      });
      return;
    }
    openCommandPalette({ open: "new-thread-in" });
  };
}

function QueueUndo() {
  const notice = useThreadUndoNotice((state) => state.notice);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const m = useMessages();
  if (!notice) return null;
  return (
    <Button size="xs" variant="outline" onClick={undoLatestThreadAction}>
      <Undo2Icon aria-hidden />
      {threadUndoLabel(keybindings, m)}
    </Button>
  );
}

/** Measured by layout: a card still sliding into its place is drawn somewhere else. */
function showInStrip(card: HTMLElement) {
  const strip = card.closest<HTMLElement>("[data-queue-strip]");
  if (!strip) return;
  const start = card.offsetLeft - (card.previousElementSibling ? STRIP_EDGE_PX : 0);
  const end = card.offsetLeft + card.offsetWidth + STRIP_EDGE_PX - strip.clientWidth;
  if (strip.scrollLeft > start) strip.scrollLeft = start;
  else if (strip.scrollLeft < end) strip.scrollLeft = Math.min(start, end);
}

const cardOf = (root: HTMLElement | null, key: string | null) =>
  key === null
    ? null
    : (root?.querySelector<HTMLElement>(`[data-queue-card="${CSS.escape(key)}"]`) ?? null);

/** Every project is a line through one gate: the user. What stopped there can be let through here. */
export function QueuePage() {
  const gt = useGT();
  const now = useDeckNow();
  const navigate = useNavigate();
  const overview = useSidebarOverview();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const shownAt = useRef(0);
  const [openedAt] = useState(() => Date.now());
  const bootstrapped = useAllEnvironmentShellsBootstrapped();
  const serverConfigs = useServerConfigs();
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const { snoozeThread, settleThread } = useThreadActions();
  const actions = { snoozeThread, settleThread };
  const startNewThread = useQueueNewThread(overview.groups);
  const { selectedMachineId } = overview;
  const rows = overviewPageRows(overview, { environmentId: selectedMachineId }, now);
  const { lanes, settledToday } = buildGateLanes({
    groups: overview.groups,
    rows,
    threads,
    delegatedUnderParent,
    environmentId: selectedMachineId,
    now,
  });
  const waiting = lanes.flatMap((lane) =>
    lane.waiting.map(({ entry }) => ({ key: entry.key, laneKey: lane.key })),
  );
  const selection = resolveQueueSelection(useQueueSelection(), waiting);
  const { key: currentKey, waitingIndex, laneKey } = selection;
  const current = rows.waiting.find(({ entry }) => entry.key === currentKey)?.entry ?? null;
  const places = lanes
    .flatMap((lane) => [
      lane.key,
      ...lane.running.map(({ entry }) => `r${entry.key}`),
      ...lane.waiting.map(({ entry }) => `w${entry.key}`),
      ...lane.later.map(({ entry }) => `l${entry.key}`),
    ])
    .join("\n");
  useGateMotion(rootRef, places);
  useStripWheel(rootRef);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps the place in line that a leaving thread hands to its successor, across visits to this page
  useEffect(() => {
    useQueueSelection.setState({ key: currentKey, waitingIndex, laneKey });
  }, [currentKey, waitingIndex, laneKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a handled thread takes its focused button along; the keys and Enter have to land on the next card, not on whatever control is nearest
  useLayoutEffect(() => {
    shownAt.current = performance.now();
    const root = rootRef.current;
    if (!root) return;
    const card = cardOf(root, currentKey);
    const active = document.activeElement;
    if (!card) {
      if (active === document.body) root.focus({ preventScroll: true });
      return;
    }
    const left =
      !active ||
      active === document.body ||
      (root.contains(active) && !card.contains(active) && !isEditableFocused(active));
    if (left) card.querySelector("a")?.focus({ preventScroll: true });
    card.closest("[data-queue-lane]")?.scrollIntoView({ block: "nearest" });
  }, [currentKey]);

  const placeInLine = waiting
    .filter((place) => place.laneKey === laneKey)
    .findIndex((place) => place.key === currentKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only the native scroller can bring the card the keys act on into view, also after others lined up before it
  useLayoutEffect(() => {
    const card = placeInLine === -1 ? null : cardOf(rootRef.current, currentKey);
    if (card) showInStrip(card);
  }, [currentKey, placeInLine]);

  const select = (key: string) => {
    const index = waiting.findIndex((place) => place.key === key);
    if (index !== -1) useQueueSelection.setState({ ...waiting[index]!, waitingIndex: index });
  };
  const open = (entry: OverviewEntry) =>
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(entry.ref),
      // Only once the page has left: the way back leads to this thread, without a swap on the way out.
    }).then(() => select(entry.key));

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey) return;
    if (event.altKey || event.shiftKey || !(event.target instanceof Element)) return;
    const root = rootRef.current;
    if (!root || isEditableFocused(event.target)) return;
    // The focus may rest on the body or anywhere on this page; menus, dialogs and the sidebar
    // keep their own keys.
    const page = root.closest("[data-workspace-area]") ?? root;
    if (!event.target.contains(root) && !page.contains(event.target)) return;
    const onControl = event.target.closest("button, a, summary") !== null;
    const { key } = event;
    const go = (place: (typeof waiting)[number] | undefined) => {
      event.preventDefault();
      if (place) select(place.key);
    };
    const sideways = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
    const step = key === "j" ? 1 : key === "k" ? -1 : sideways;
    if (step !== 0) {
      const next = waiting[currentKey === null ? 0 : waitingIndex + step];
      go(sideways !== 0 && next?.laneKey !== laneKey ? undefined : next);
      return;
    }
    const heads = waiting.filter((place, index) => place.laneKey !== waiting[index - 1]?.laneKey);
    if (key === "ArrowDown" || key === "ArrowUp") {
      const at = heads.findIndex((place) => place.laneKey === laneKey);
      go(heads[at + (key === "ArrowDown" ? 1 : -1)]);
      return;
    }
    if (event.repeat) return;
    if (/^[1-9]$/.test(key)) {
      const lane = lanes[Number(key) - 1];
      if (!lane?.waiting[0]) return;
      event.preventDefault();
      if (current && lane.key === laneKey) open(current);
      else select(lane.waiting[0].entry.key);
      return;
    }
    const card = cardOf(root, currentKey);
    if (!card || !current) return;
    if (key === "Enter") {
      if (onControl) return;
      event.preventDefault();
      open(current);
      return;
    }
    if (!/^[a-z]$/.test(key)) return;
    const target = card.querySelector<HTMLElement>(
      `[aria-keyshortcuts="${key.toUpperCase()}"]:not(:disabled)`,
    );
    if (!target) return;
    event.preventDefault();
    if (isArmed(target, shownAt.current)) target.click();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- queue keys must work while the focus rests on the page body, which React handlers never see
  useEffect(() => {
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const count = waiting.length;
  // The head of every line loads first, then the threads behind it.
  const inOrder = [
    ...lanes.flatMap((lane) => lane.waiting.slice(0, 1)),
    ...lanes.flatMap((lane) => lane.waiting.slice(1)),
  ].map(({ entry }) => entry);
  const unread = useMissingExcerpts(inOrder);
  const loading = inOrder.filter(
    (entry) => asksInside(entry) || (entry.category !== "request" && unread.has(entry.key)),
  );
  const live = new Set(loading.slice(0, MAX_LIVE_CARDS).map(({ key }) => key));
  return (
    <DeckPage
      ref={registerQueueSurface}
      name="queue"
      title={gt({ context: "page that lists the threads waiting for the user" })`Queue`}
      overview={overview}
      summary={
        bootstrapped || count > 0 ? (
          <p className="text-xs text-muted-foreground tabular-nums">
            {count > 0
              ? gt`${plural({ count }, { one: part`${{ count }} thread waits for you`, other: part`${{ count }} threads wait for you` })}`
              : gt`Nothing waits for you`}
          </p>
        ) : null
      }
      actions={
        <>
          <QueueUndo />
          <Button size="xs" variant="outline" onClick={(event) => startNewThread(event.shiftKey)}>
            <PlusIcon aria-hidden />
            {gt`New thread`}
          </Button>
        </>
      }
    >
      <p role="status" className="sr-only">
        {current?.thread.title}
      </p>
      <div ref={rootRef} tabIndex={-1} className="flex flex-col outline-none">
        {lanes.length > 0 ? (
          <div className={GATE_GRID}>
            <GateHeader lanes={lanes} settledToday={settledToday} />
            <ol className="col-span-full grid grid-cols-subgrid">
              {lanes.map((lane, index) => (
                <GateLine
                  key={lane.key}
                  lane={lane}
                  digit={index < 9 ? index + 1 : undefined}
                  now={now}
                  openedAt={openedAt}
                  onOpen={open}
                >
                  {lane.waiting.map(({ entry }) => (
                    <GateCard
                      key={entry.key}
                      entry={entry}
                      supported={serverConfigs.has(entry.environmentId)}
                      actions={actions}
                      now={now}
                      current={entry.key === currentKey}
                      live={entry.key === currentKey || live.has(entry.key)}
                      onSelect={() => select(entry.key)}
                      onOpen={open}
                    />
                  ))}
                </GateLine>
              ))}
            </ol>
          </div>
        ) : bootstrapped && overview.groups.length > 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">
            {gt`No agent is working. Start a thread to get going.`}
          </p>
        ) : null}
      </div>
      {bootstrapped && overview.groups.length === 0 ? <NoProjectsPrompt /> : null}
    </DeckPage>
  );
}

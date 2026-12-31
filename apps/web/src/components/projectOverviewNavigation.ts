import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as Schema from "effect/Schema";
import { useLayoutEffect } from "react";

import { getLocalStorageItem, setLocalStorageItem } from "../hooks/useLocalStorage";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readHiddenThreadKeys, readThreadShell, readThreadShells } from "../state/entities";
import { environmentShell } from "../state/shell";
import { buildThreadRouteParams } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { findLastVisitedThread, findRecentOverviewThread } from "./ProjectOverview.logic";

export const OVERVIEW_RECENT_THREADS_STORAGE_KEY = "t3code:overview-recent-threads:v1";
const MAX_RECENT_THREADS = 10;
const RecentThreads = Schema.Array(ScopedThreadRef);
const scrollPositions = new WeakMap<AnyRouter, Map<string, number>>();
const unsavedThreads = new WeakMap<AnyRouter, readonly ScopedThreadRef[]>();

function readRecentThreads(router: AnyRouter) {
  const unsaved = unsavedThreads.get(router);
  if (unsaved) return unsaved;
  try {
    return (
      getLocalStorageItem(OVERVIEW_RECENT_THREADS_STORAGE_KEY, RecentThreads)?.slice(
        0,
        MAX_RECENT_THREADS,
      ) ?? []
    );
  } catch {
    return [];
  }
}

function writeRecentThreads(router: AnyRouter, threads: readonly ScopedThreadRef[]) {
  try {
    setLocalStorageItem(OVERVIEW_RECENT_THREADS_STORAGE_KEY, threads, RecentThreads);
    unsavedThreads.delete(router);
  } catch {
    unsavedThreads.set(router, threads);
  }
}

export function useRememberOverviewThread(ref: ScopedThreadRef | null) {
  const router = useRouter();
  const environmentId = ref?.environmentId;
  const threadId = ref?.threadId;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records the committed foreground session for the Overview route
  useLayoutEffect(() => {
    if (environmentId === undefined || threadId === undefined) return;
    const displayed = { environmentId, threadId };
    const key = threadKey(displayed);
    const recent = readRecentThreads(router);
    if (recent[0] && threadKey(recent[0]) === key) return;
    writeRecentThreads(
      router,
      [displayed, ...recent.filter((thread) => threadKey(thread) !== key)].slice(
        0,
        MAX_RECENT_THREADS,
      ),
    );
  }, [environmentId, threadId, router]);
}

export function forgetOverviewThread(router: AnyRouter, ref: ScopedThreadRef) {
  const recent = readRecentThreads(router);
  const key = threadKey(ref);
  const remaining = recent.filter((thread) => threadKey(thread) !== key);
  if (remaining.length !== recent.length) writeRecentThreads(router, remaining);
}

function readOverviewReturnThread(router: AnyRouter) {
  const hiddenKeys = readHiddenThreadKeys();
  const recentThread = findRecentOverviewThread(readRecentThreads(router), hiddenKeys, (ref) => {
    const shell = readThreadShell(ref);
    if (shell) return shell.deletedAt !== null || shell.archivedAt !== null;
    return appAtomRegistry
      .get(environmentShell.stateValueAtom(ref.environmentId))
      .removedAt.has(ref.threadId);
  });
  return (
    recentThread ??
    findLastVisitedThread(
      readThreadShells(),
      useUiStateStore.getState().threadLastVisitedAtById,
      hiddenKeys,
    )
  );
}

/** Overview and Queue: the pages that show every thread instead of one. */
export function isDeckPage(pathname: string) {
  return pathname === "/" || /^\/overview\/?$/.test(pathname);
}

let overviewLauncher: HTMLElement | null = null;
let queueSurface: HTMLElement | null = null;
let pendingOpenMotionAt = 0;
const OPEN_MOTION_WINDOW_MS = 1500;

export function registerOverviewLauncher(element: HTMLElement | null) {
  if (!element) return;
  overviewLauncher = element;
  return () => {
    if (overviewLauncher === element) overviewLauncher = null;
  };
}

// Transform and opacity only, so the whole move stays on the compositor.
const OPEN_MOTION = { duration: 260, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };
const CLOSE_MOTION = { duration: 180, easing: "cubic-bezier(0.4, 0, 1, 1)" };

/** Frames that grow the surface out of the floating launcher, or null when motion is off. */
function queueMotionFrames(surface: HTMLElement): Keyframe[] | null {
  if (!overviewLauncher || matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
  const from = overviewLauncher.getBoundingClientRect();
  const box = surface.getBoundingClientRect();
  if (from.width === 0 || box.width === 0) return null;
  const origin = `${from.left + from.width / 2 - box.left}px ${from.top + from.height / 2 - box.top}px`;
  return [
    { transformOrigin: origin, transform: "scale(0.94)", opacity: 0 },
    { transformOrigin: origin, transform: "scale(1)", opacity: 1 },
  ];
}

export function registerQueueSurface(element: HTMLElement | null) {
  if (!element) return;
  queueSurface = element;
  if (Date.now() - pendingOpenMotionAt < OPEN_MOTION_WINDOW_MS) {
    pendingOpenMotionAt = 0;
    const frames = queueMotionFrames(element);
    if (frames) element.animate(frames, OPEN_MOTION);
  }
  return () => {
    if (queueSurface === element) queueSurface = null;
  };
}

/** Trades places between Queue and the thread the user came from. */
export async function toggleQueue(router: AnyRouter) {
  if (router.state.location.pathname !== "/") {
    pendingOpenMotionAt = overviewLauncher ? Date.now() : 0;
    await router.navigate({ to: "/" });
    return;
  }
  const target = readOverviewReturnThread(router);
  if (!target) return;
  const surface = queueSurface;
  const frames = surface ? queueMotionFrames(surface) : null;
  const closing =
    surface && frames
      ? surface.animate(frames.toReversed(), { ...CLOSE_MOTION, fill: "forwards" })
      : null;
  await closing?.finished.catch(() => undefined);
  await router.navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(target),
  });
  // A redirect back to Queue keeps the surface mounted; uncover it.
  if (surface?.isConnected) closing?.cancel();
}

export function readDeckScroll(router: AnyRouter, key: string) {
  return scrollPositions.get(router)?.get(key) ?? 0;
}

export function rememberDeckScroll(router: AnyRouter, key: string, scrollTop: number) {
  const positions = scrollPositions.get(router) ?? new Map<string, number>();
  scrollPositions.set(router, positions.set(key, scrollTop));
}

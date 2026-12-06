import { useRouter, type AnyRouter } from "@tanstack/react-router";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import { ScopedThreadRef } from "@t3tools/contracts";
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
const scrollPositions = new WeakMap<AnyRouter, number>();
const scrollScopes = new WeakMap<AnyRouter, string>();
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

let overviewLauncher: HTMLElement | null = null;
let overviewSurface: HTMLElement | null = null;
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
function overviewMotionFrames(surface: HTMLElement): Keyframe[] | null {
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

export function registerOverviewSurface(element: HTMLElement | null) {
  if (!element) return;
  overviewSurface = element;
  if (Date.now() - pendingOpenMotionAt < OPEN_MOTION_WINDOW_MS) {
    pendingOpenMotionAt = 0;
    const frames = overviewMotionFrames(element);
    if (frames) element.animate(frames, OPEN_MOTION);
  }
  return () => {
    if (overviewSurface === element) overviewSurface = null;
  };
}

export async function toggleOverview(router: AnyRouter) {
  if (router.state.location.pathname !== "/") {
    pendingOpenMotionAt = overviewLauncher ? Date.now() : 0;
    await router.navigate({ to: "/" });
    return;
  }
  const target = readOverviewReturnThread(router);
  if (!target) return;
  const surface = overviewSurface;
  const frames = surface ? overviewMotionFrames(surface) : null;
  const closing =
    surface && frames
      ? surface.animate(frames.toReversed(), { ...CLOSE_MOTION, fill: "forwards" })
      : null;
  await closing?.finished.catch(() => undefined);
  await router.navigate({
    to: "/$environmentId/$threadId",
    params: buildThreadRouteParams(target),
  });
  // A redirect back to Overview keeps the surface mounted; uncover it.
  if (surface?.isConnected) closing?.cancel();
}

export function readOverviewScroll(router: AnyRouter, scopeKey?: string) {
  if (scopeKey !== undefined && scrollScopes.get(router) !== scopeKey) return 0;
  return scrollPositions.get(router) ?? 0;
}

export function rememberOverviewScroll(router: AnyRouter, scrollTop: number, scopeKey?: string) {
  scrollPositions.set(router, scrollTop);
  if (scopeKey !== undefined) scrollScopes.set(router, scopeKey);
}

import { useAtomValue } from "@effect/atom-react";
import { useLocation, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { CatIcon } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type Ref,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { Button } from "./ui/button";
import { LauncherDeck } from "./deck/LauncherDeck";
import { createCatMotion } from "./OverviewLauncher.motion";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { useOverviewWaitingCount } from "../hooks/useSidebarOverview";
import { useStableCallback } from "../hooks/useStableCallback";
import { useViewportSize } from "../hooks/useViewportSize";
import { cn } from "../lib/utils";
import { overviewShortcutLabelAtom } from "../state/overviewKeybindings";
import { isDeckPage, registerOverviewLauncher, toggleQueue } from "./projectOverviewNavigation";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "./ui/preview-card";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { useSidebar } from "./ui/sidebar";

export const OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY = "t3code:overview-launcher-position:v1";
const LAUNCHER_SIZE = 60;
const EDGE_MARGIN = 12;
const DRAG_THRESHOLD = 4;
// Bottom-right, clear of the status bar and of a composer that reaches the window's edge.
const DEFAULT_POSITION = { right: 20, bottom: 168 };
const CARD_OPEN_DELAY_MS = 220;
const CARD_CLOSE_DELAY_MS = 140;

/** Stored as the launcher's centre in viewport fractions so it survives window resizes. */
const LauncherPosition = Schema.NullOr(Schema.Struct({ x: Schema.Number, y: Schema.Number }));

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

function launcherOrigin(
  stored: { x: number; y: number } | null,
  viewport: { width: number; height: number },
) {
  const max = {
    x: viewport.width - LAUNCHER_SIZE - EDGE_MARGIN,
    y: viewport.height - LAUNCHER_SIZE - EDGE_MARGIN,
  };
  const left = stored
    ? stored.x * viewport.width - LAUNCHER_SIZE / 2
    : viewport.width - DEFAULT_POSITION.right - LAUNCHER_SIZE;
  const top = stored
    ? stored.y * viewport.height - LAUNCHER_SIZE / 2
    : viewport.height - DEFAULT_POSITION.bottom - LAUNCHER_SIZE;
  return { left: clamp(left, EDGE_MARGIN, max.x), top: clamp(top, EDGE_MARGIN, max.y) };
}

function useLauncherMotion() {
  return useLocalStorage("t3code:overview:launcher-motion", true, Schema.Boolean);
}

export function LauncherMotionToggle() {
  const gt = useGT();
  const { isMobile } = useSidebar();
  const [enabled, setEnabled] = useLauncherMotion();
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  if (isMobile || reduced) return null;
  const label = enabled ? gt`Pause cat animations` : gt`Enable cat animations`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          size="icon-xs"
          variant={enabled ? "secondary" : "ghost-muted"}
          aria-label={label}
          onClick={() => setEnabled(!enabled)}
        />
      }
    >
      <CatIcon aria-hidden />
    </SharedTooltipTrigger>
  );
}

export function OverviewLauncher({ visible }: { visible: boolean }) {
  const { isMobile } = useSidebar();
  if (!visible || isMobile) return null;
  return <OverviewLauncherButton />;
}

function OverviewLauncherButton() {
  const gt = useGT();
  const router = useRouter();
  const onDeck = useLocation({ select: (location) => isDeckPage(location.pathname) });
  const waiting = useOverviewWaitingCount();
  const shortcut = useAtomValue(overviewShortcutLabelAtom);
  const viewport = useViewportSize();
  const [stored, setStored] = useLocalStorage(
    OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY,
    null,
    LauncherPosition,
  );
  const [motionEnabled] = useLauncherMotion();
  const reduced = useMediaQuery("(prefers-reduced-motion: reduce)");
  const animated = motionEnabled && !reduced && !onDeck;
  const glyph = useRef<SVGSVGElement>(null);
  const motion = useRef<ReturnType<typeof createCatMotion> | null>(null);
  const previousWaiting = useRef(waiting);
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  const gesture = useRef<{
    id: number;
    holdTimer: number;
    held: boolean;
    pointerX: number;
    pointerY: number;
    left: number;
    top: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [cardOpen, setCardOpen] = useState(false);
  const origin = drag ?? launcherOrigin(stored, viewport);

  const getCenter = useStableCallback(() => ({
    x: origin.left + LAUNCHER_SIZE / 2,
    y: origin.top + LAUNCHER_SIZE / 2,
  }));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Keep the hidden launcher measurable without running timers or tracking the pointer.
  useEffect(() => {
    const svg = glyph.current;
    if (!svg || !animated) return;
    const cat = createCatMotion(svg, getCenter);
    motion.current = cat;
    return () => {
      cat.dispose();
      motion.current = null;
    };
  }, [animated, getCenter]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A single cue when the real waiting badge grows, including a scheduled wake.
  useEffect(() => {
    if (waiting > previousWaiting.current && !gesture.current) motion.current?.play("wake");
    previousWaiting.current = waiting;
  }, [waiting]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A route change can interrupt a long press before pointerup.
  useEffect(() => {
    if (onDeck) return;
    return () => {
      if (gesture.current) window.clearTimeout(gesture.current.holdTimer);
      gesture.current = null;
    };
  }, [onDeck]);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    suppressClick.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      id: event.pointerId,
      held: false,
      holdTimer: window.setTimeout(() => {
        const press = gesture.current;
        if (!press || press.moved || !motion.current) return;
        press.held = true;
        motion.current.play("purr");
      }, 450),
      pointerX: event.clientX,
      pointerY: event.clientY,
      left: origin.left,
      top: origin.top,
      moved: false,
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId || start.held) return;
    const dx = event.clientX - start.pointerX;
    const dy = event.clientY - start.pointerY;
    if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    window.clearTimeout(start.holdTimer);
    start.moved = true;
    setDrag({
      left: clamp(start.left + dx, EDGE_MARGIN, viewport.width - LAUNCHER_SIZE - EDGE_MARGIN),
      top: clamp(start.top + dy, EDGE_MARGIN, viewport.height - LAUNCHER_SIZE - EDGE_MARGIN),
    });
  };
  const onPointerEnd = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;
    window.clearTimeout(start.holdTimer);
    gesture.current = null;
    suppressClick.current = start.moved || start.held || event.type === "pointercancel";
    if (!start.moved || !drag) return;
    motion.current?.play("land");
    setStored({
      x: (drag.left + LAUNCHER_SIZE / 2) / viewport.width,
      y: (drag.top + LAUNCHER_SIZE / 2) / viewport.height,
    });
    setDrag(null);
  };

  const label =
    waiting > 0
      ? gt`Queue, ${{ count: waiting }} waiting`
      : gt({ context: "page that lists the threads waiting for the user" })`Queue`;
  return (
    <PreviewCard
      open={cardOpen && !onDeck && drag === null}
      onOpenChange={(open) => setCardOpen(open && gesture.current === null)}
    >
      <PreviewCardTrigger
        delay={CARD_OPEN_DELAY_MS}
        closeDelay={CARD_CLOSE_DELAY_MS}
        render={
          <button
            ref={registerOverviewLauncher}
            type="button"
            aria-label={label}
            inert={onDeck}
            data-overview-launcher=""
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onLostPointerCapture={onPointerEnd}
            onContextMenu={(event) => event.preventDefault()}
            onClick={(event) => {
              if (suppressClick.current && event.detail !== 0) {
                suppressClick.current = false;
                return;
              }
              setCardOpen(false);
              void toggleQueue(router);
            }}
            style={{
              left: origin.left,
              top: origin.top,
              width: LAUNCHER_SIZE,
              height: LAUNCHER_SIZE,
            }}
            className={cn(
              "group/launcher fixed z-40 flex touch-none cursor-pointer select-none items-center justify-center rounded-full outline-none [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              "bg-transparent motion-safe:hover:scale-105",
              // Keep the launcher's bounds for the Queue transition in both directions.
              onDeck && "invisible",
              drag
                ? "cursor-grabbing scale-105"
                : "motion-safe:transition-transform motion-safe:duration-200 motion-safe:active:scale-95",
            )}
          >
            <OverviewGlyph glyphRef={glyph} />
            {waiting > 0 ? (
              <span
                aria-hidden
                className="absolute end-0 bottom-0 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-foreground px-1 text-2xs font-semibold text-background tabular-nums ring-2 ring-background"
              >
                {waiting > 99 ? "99+" : waiting}
              </span>
            ) : null}
          </button>
        }
      />
      <PreviewCardPopup side="left" align="end" sideOffset={10}>
        <LauncherDeck shortcut={shortcut} onNavigate={() => setCardOpen(false)} />
      </PreviewCardPopup>
    </PreviewCard>
  );
}

function OverviewGlyph({ glyphRef }: { glyphRef: Ref<SVGSVGElement> }) {
  return (
    <svg
      ref={glyphRef}
      className="pointer-events-none size-full overflow-visible [&_[data-part]]:origin-center [&_[data-part]]:[transform-box:fill-box]"
      viewBox="2 1 64 60"
      aria-hidden="true"
      fill="var(--lookwell-face, currentColor)"
    >
      <g data-part="head">
        <path data-part="left" d="M5 34 5.8 11.4Q6 7.4 9.5 10L23.5 23 15 36Z" />
        <path data-part="right" d="M36 22 48.8 9.6Q51.5 7.2 52.4 11.4L56.8 33 46 34Z" />
        <path d="M5.1 35.2C5.5 24 10.7 18 29.5 18 42 18 50 19.3 55 25.6Q59.8 31 59.8 36.8C59.8 48.7 49.3 55 33.7 55H28.5C13.6 55 5.1 49 5.1 35.2Z" />
        <g data-part="eyes">
          <g fill="var(--lookwell-eyes, var(--background))">
            <ellipse cx="23.7" cy="34" rx="6.9" ry="7.3" />
            <ellipse cx="43.5" cy="34" rx="6.9" ry="7.3" />
          </g>
          <g data-part="gaze" className="motion-safe:transition-transform motion-safe:duration-100">
            <ellipse cx="24.7" cy="34" rx="2.85" ry="3.72" />
            <ellipse cx="44.5" cy="34" rx="2.85" ry="3.72" />
            <g fill="var(--lookwell-eyes, var(--background))">
              <circle cx="25.5" cy="32.3" r=".85" />
              <circle cx="45.3" cy="32.3" r=".85" />
            </g>
          </g>
        </g>
        <path
          data-part="smile"
          opacity="0"
          fill="none"
          stroke="var(--lookwell-eyes, var(--background))"
          strokeWidth="2.6"
          strokeLinecap="round"
          d="M19 35q4.6-5 9 0M39 35q4.6-5 9 0"
        />
        <path
          fill="var(--lookwell-eyes, var(--background))"
          d="M31.4 42.3h4.5q1.4 0 .5 1.2l-2 2.25q-.8.9-1.5 0l-2-2.25q-.9-1.2.5-1.2Z"
        />
      </g>
      <g data-part="paw" opacity="0">
        <path
          stroke="var(--background)"
          strokeWidth="1.5"
          d="M3 54Q-2 44 0 39C2 33 12 33 14 39L18 52Q18 60 10 60Q5 60 3 54Z"
        />
        <g fill="var(--lookwell-eyes, var(--background))">
          <circle cx="3.9" cy="40" r="1.6" />
          <circle cx="7.6" cy="38.8" r="1.6" />
          <circle cx="11" cy="40" r="1.6" />
          <ellipse cx="8" cy="45" rx="3.9" ry="3.1" />
        </g>
      </g>
      <g fill="var(--lookwell-spark, var(--info))">
        <path data-part="star" d="M61 2Q62 8 67 9Q62 10 61 16Q60 10 55 9Q60 8 61 2Z" />
        <path
          data-part="heart"
          opacity="0"
          d="M23 10C18 6 14 4 16 1Q19-2 23 2Q27-2 30 1C32 4 28 7 23 10Z"
        />
        <path
          data-part="sleep"
          opacity="0"
          stroke="currentColor"
          fill="none"
          strokeWidth="1.9"
          strokeLinejoin="round"
          d="M1 10h5l-5 5h5M10 0h8l-8 8h8"
        />
        <path
          data-part="alert"
          opacity="0"
          stroke="currentColor"
          fill="none"
          strokeLinecap="round"
          strokeWidth="2.5"
          d="M2 17 -4 14M6 9 3 3M14 6 14 1"
        />
      </g>
    </svg>
  );
}

import { useAtomValue } from "@effect/atom-react";
import { useLocation, useRouter } from "@tanstack/react-router";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { useOverviewWaitingCount } from "../hooks/useSidebarOverview";
import { useViewportSize } from "../hooks/useViewportSize";
import { cn } from "../lib/utils";
import { overviewShortcutLabelAtom } from "../state/overviewKeybindings";
import { registerOverviewLauncher, toggleOverview } from "./projectOverviewNavigation";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { useSidebar } from "./ui/sidebar";

export const OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY = "t3code:overview-launcher-position:v1";
const LAUNCHER_SIZE = 60;
const EDGE_MARGIN = 12;
const DRAG_THRESHOLD = 4;
// Bottom-right, clear of the 24px machine status bar.
const DEFAULT_POSITION = { right: 20, bottom: 44 };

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

export function OverviewLauncher({ visible }: { visible: boolean }) {
  const { isMobile } = useSidebar();
  if (!visible || isMobile) return null;
  return <OverviewLauncherButton />;
}

function OverviewLauncherButton() {
  const gt = useGT();
  const router = useRouter();
  const onOverview = useLocation({ select: (location) => location.pathname === "/" });
  const waiting = useOverviewWaitingCount();
  const shortcut = useAtomValue(overviewShortcutLabelAtom);
  const viewport = useViewportSize();
  const [stored, setStored] = useLocalStorage(
    OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY,
    null,
    LauncherPosition,
  );
  const [drag, setDrag] = useState<{ left: number; top: number } | null>(null);
  const gesture = useRef<{
    pointerX: number;
    pointerY: number;
    left: number;
    top: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const origin = drag ?? launcherOrigin(stored, viewport);

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      left: origin.left,
      top: origin.top,
      moved: false,
    };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = gesture.current;
    if (!start) return;
    const dx = event.clientX - start.pointerX;
    const dy = event.clientY - start.pointerY;
    if (!start.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    start.moved = true;
    setDrag({
      left: clamp(start.left + dx, EDGE_MARGIN, viewport.width - LAUNCHER_SIZE - EDGE_MARGIN),
      top: clamp(start.top + dy, EDGE_MARGIN, viewport.height - LAUNCHER_SIZE - EDGE_MARGIN),
    });
  };
  const onPointerEnd = () => {
    const start = gesture.current;
    gesture.current = null;
    if (!start?.moved || !drag) return;
    suppressClick.current = true;
    setStored({
      x: (drag.left + LAUNCHER_SIZE / 2) / viewport.width,
      y: (drag.top + LAUNCHER_SIZE / 2) / viewport.height,
    });
    setDrag(null);
  };

  const label = waiting > 0 ? gt`Overview, ${{ count: waiting }} waiting` : gt`Overview`;
  return (
    <SharedTooltipTrigger
      disabled={onOverview}
      label={shortcut ? gt`Toggle Overview (${{ shortcut }})` : gt`Toggle Overview`}
      render={
        <button
          ref={registerOverviewLauncher}
          type="button"
          aria-label={label}
          inert={onOverview}
          data-overview-launcher=""
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onClick={() => {
            // A drag that ends on the button still fires click; only a press toggles.
            if (suppressClick.current) {
              suppressClick.current = false;
              return;
            }
            void toggleOverview(router);
          }}
          style={{
            left: origin.left,
            top: origin.top,
            width: LAUNCHER_SIZE,
            height: LAUNCHER_SIZE,
          }}
          className={cn(
            "group/launcher fixed z-40 flex touch-none cursor-pointer select-none items-center justify-center rounded-full outline-none [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            "bg-transparent hover:scale-105",
            // Keep the launcher's bounds for the Overview transition in both directions.
            onOverview && "invisible",
            drag
              ? "cursor-grabbing scale-105"
              : "transition-transform duration-200 active:scale-95",
          )}
        >
          <OverviewGlyph />
          {waiting > 0 ? (
            <span
              aria-hidden
              className="absolute end-0 bottom-0 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-2xs font-semibold text-primary-foreground tabular-nums"
            >
              {waiting > 99 ? "99+" : waiting}
            </span>
          ) : null}
        </button>
      }
    />
  );
}

function OverviewGlyph() {
  return (
    <svg
      className="pointer-events-none size-full"
      viewBox="2 -3 64 55"
      aria-hidden="true"
      fill="var(--lookwell-face, currentColor)"
    >
      <path d="M3 32 4 7q.2-3.9 3.3-1.5L17 14q10-2 20 0l9-9q2.8-2.5 3.6 1.3L53 22q4 5 4 11c0 12-10 18-26 18h-5C11 51 3 45 3 32Z" />
      <g fill="var(--lookwell-eyes, var(--background))">
        <ellipse cx="21" cy="30" rx="6.7" ry="7.2" />
        <ellipse cx="41" cy="30" rx="6.7" ry="7.2" />
        <path d="M29 38.5h4q1.5 0 .6 1.2l-2 2.5q-.6.8-1.2 0l-2-2.5q-.9-1.2.6-1.2Z" />
      </g>
      <ellipse cx="24" cy="29.5" rx="2.8" ry="3.5" />
      <ellipse cx="44" cy="29.5" rx="2.8" ry="3.5" />
      <path
        fill="var(--lookwell-spark, var(--success))"
        d="M59 -2Q60 4 65 5Q60 6 59 12Q58 6 53 5Q58 4 59 -2Z"
      />
    </svg>
  );
}

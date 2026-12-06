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
import { LOOKWELL_CAT_PATH } from "./T3Wordmark";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { useSidebar } from "./ui/sidebar";

export const OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY = "t3code:overview-launcher-position:v1";
const LAUNCHER_SIZE = 44;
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
      label={shortcut ? gt`Toggle Overview (${{ shortcut }})` : gt`Toggle Overview`}
      render={
        <button
          ref={registerOverviewLauncher}
          type="button"
          aria-label={label}
          aria-pressed={onOverview}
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
            "group/launcher fixed z-40 flex touch-none cursor-pointer select-none items-center justify-center rounded-2xl outline-none [-webkit-app-region:no-drag] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            "shadow-xl/25 ring-1 ring-border/80",
            onOverview
              ? "bg-primary text-primary-foreground"
              : "bg-popover text-foreground hover:bg-accent",
            drag
              ? "cursor-grabbing scale-105"
              : "transition-[background-color,scale] duration-200 active:scale-95",
          )}
        >
          <OverviewGlyph open={onOverview} />
          {waiting > 0 ? (
            <span
              aria-hidden
              className="absolute -end-1.5 -top-1.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-warning px-1 text-2xs font-semibold text-warning-foreground tabular-nums shadow-sm ring-2 ring-background"
            >
              {waiting > 99 ? "99+" : waiting}
            </span>
          ) : null}
        </button>
      }
    />
  );
}

const EASE_OUT = "cubic-bezier(0.32, 0.72, 0, 1)";

/** The Lookwell cat; while Overview is open its pupils glance the other way. */
/** The Lookwell cat peeking in from the left edge, as on the app icon; open Overview turns its pupils. */
function OverviewGlyph({ open }: { open: boolean }) {
  const pupil = {
    transitionTimingFunction: EASE_OUT,
    ...(open ? { transform: "translateX(-2.3px)" } : {}),
  };
  return (
    <span aria-hidden className="absolute inset-0 overflow-hidden rounded-2xl">
      <svg viewBox="0 0 24 24" className="size-full">
        <g transform="translate(-4.2 1.1) scale(1.12)">
          <path fill="currentColor" fillRule="evenodd" d={LOOKWELL_CAT_PATH} />
          {[9.09, 15.74].map((cx) => (
            <ellipse
              key={cx}
              fill="currentColor"
              cx={cx}
              cy="13.17"
              rx=".92"
              ry="1.13"
              className="transition-transform duration-300"
              style={pupil}
            />
          ))}
        </g>
      </svg>
    </span>
  );
}

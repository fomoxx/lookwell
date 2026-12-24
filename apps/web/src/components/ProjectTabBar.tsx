import {
  closestCenter,
  DndContext,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { restrictToFirstScrollableAncestor, restrictToHorizontalAxis } from "@dnd-kit/modifiers";
import { horizontalListSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from "react";
import { useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import type { useSidebarOverview } from "../hooks/useSidebarOverview";
import { cn } from "../lib/utils";
import { observeResize } from "../lib/observeResize";
import { isElectron } from "../env";
import { COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS } from "../workspaceTitlebar";
import { ProjectFavicon } from "./ProjectFavicon";

type Overview = ReturnType<typeof useSidebarOverview>;

const TAB_DRAG_MODIFIERS = [restrictToHorizontalAxis, restrictToFirstScrollableAncestor];
const MOUSE_DRAG_ACTIVATION = { activationConstraint: { distance: 6 } };
const TOUCH_DRAG_ACTIVATION = { activationConstraint: { delay: 250, tolerance: 6 } };
const TAB_DRAG_ANNOUNCEMENTS = {
  onDragStart: () => undefined,
  onDragOver: () => undefined,
  onDragEnd: () => undefined,
  onDragCancel: () => undefined,
};

function ProjectTabButton({
  label,
  count,
  icon,
  className,
  ...props
}: ComponentPropsWithRef<"button"> & { label: string; count: number; icon?: ReactNode }) {
  return (
    <button
      {...props}
      type="button"
      className={cn(
        "group/tab flex h-7 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-medium text-muted-foreground outline-none transition-colors duration-100 hover:bg-sidebar-row-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-pressed:bg-foreground/10 aria-pressed:text-foreground",
        className,
      )}
    >
      {icon}
      {label}
      {count > 0 ? (
        <span
          aria-hidden
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-info/14 px-1 text-3xs font-semibold text-info-foreground tabular-nums group-aria-pressed/tab:bg-info group-aria-pressed/tab:text-white"
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}

function SortableProjectTab({
  projectKey,
  disabled,
  label,
  count,
  ...props
}: ComponentPropsWithRef<typeof ProjectTabButton> & { projectKey: string; disabled: boolean }) {
  const gt = useGT();
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: projectKey,
    disabled,
  });
  return (
    <ProjectTabButton
      {...props}
      {...listeners}
      ref={setNodeRef}
      label={label}
      count={count}
      aria-label={count > 0 ? gt`${{ project: label }}, ${{ count }} waiting` : label}
      data-waiting={count > 0 || undefined}
      title={disabled ? undefined : gt`Reorder with ${{ shortcut: "Alt+Shift+← / →" }}`}
      aria-keyshortcuts={disabled ? undefined : "Alt+Shift+ArrowLeft Alt+Shift+ArrowRight"}
      className={cn(
        !disabled && "cursor-grab select-none",
        isDragging && "relative z-10 cursor-grabbing",
      )}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    />
  );
}

export function ProjectTabBar({ overview }: { overview: Overview }) {
  const { tabs, selectedProjectKeys, selectProject, moveProject } = overview;
  const gt = useGT();
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ button: HTMLButtonElement; key: string; index: number } | null>(
    null,
  );
  const [announcement, setAnnouncement] = useState("");
  const selectedKey = selectedProjectKeys.length === 1 ? (selectedProjectKeys[0] ?? null) : null;
  const sensors = useSensors(
    useSensor(MouseSensor, MOUSE_DRAG_ACTIVATION),
    useSensor(TouchSensor, TOUCH_DRAG_ACTIVATION),
  );
  const tabKeys = tabs.map(({ group }) => group.projectKey);
  const [edges, setEdges] = useState({
    left: false,
    right: false,
    leftWaiting: false,
    rightWaiting: false,
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the native scroll viewport and converts vertical wheel input
  useEffect(() => {
    const viewport = scrollRef.current;
    const track = viewport?.firstElementChild;
    if (!viewport || !track) return;
    const hasWaiting = tabs.some((tab) => tab.waitingCount > 0);
    const measure = () => {
      const left = viewport.scrollLeft > 1;
      const right = viewport.scrollLeft + viewport.clientWidth < viewport.scrollWidth - 1;
      const bounds = viewport.getBoundingClientRect();
      const waiting = hasWaiting ? [...track.querySelectorAll<HTMLElement>("[data-waiting]")] : [];
      const leftWaiting =
        left && waiting.some((tab) => tab.getBoundingClientRect().left < bounds.left);
      const rightWaiting =
        right && waiting.some((tab) => tab.getBoundingClientRect().right > bounds.right);
      setEdges((previous) =>
        previous.left === left &&
        previous.right === right &&
        previous.leftWaiting === leftWaiting &&
        previous.rightWaiting === rightWaiting
          ? previous
          : { left, right, leftWaiting, rightWaiting },
      );
    };
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const scale =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? viewport.clientWidth
            : 1;
      const before = viewport.scrollLeft;
      viewport.scrollLeft += event.deltaY * scale;
      if (before !== viewport.scrollLeft) event.preventDefault();
    };
    const stopObserving = observeResize([viewport, track], measure);
    viewport.addEventListener("wheel", wheel, { passive: false });
    viewport.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      stopObserving();
      viewport.removeEventListener("scroll", measure);
      viewport.removeEventListener("wheel", wheel);
    };
  }, [tabs]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the selected project into the native viewport
  useEffect(() => {
    if (selectedKey === null) return;
    const viewport = scrollRef.current;
    const tab = viewport?.querySelector('[aria-pressed="true"]');
    if (!viewport || !tab) return;
    const bounds = viewport.getBoundingClientRect();
    const selected = tab.getBoundingClientRect();
    if (selected.left < bounds.left + 20 || selected.width > bounds.width - 40) {
      viewport.scrollLeft += selected.left - bounds.left - 20;
    } else if (selected.right > bounds.right - 20) {
      viewport.scrollLeft += selected.right - bounds.right + 20;
    }
  }, [selectedKey]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moving a keyed DOM node can clear focus
  useLayoutEffect(() => {
    const pending = pendingFocus.current;
    if (!pending || tabs[pending.index]?.group.projectKey !== pending.key) return;
    pendingFocus.current = null;
    pending.button.focus({ preventScroll: true });
    pending.button.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tabs]);

  const page = (direction: 1 | -1) => {
    const viewport = scrollRef.current;
    if (viewport) viewport.scrollBy({ left: direction * viewport.clientWidth * 0.85 });
  };
  const move = (from: number, to: number) => {
    const source = tabs[from]?.group;
    const target = tabs[to]?.group;
    if (!source || !target || source === target) return;
    moveProject(source.projectKey, target.projectKey);
    setAnnouncement(
      gt`${{ project: source.displayName }} moved to position ${{ position: to + 1 }} of ${{ count: tabs.length }}.`,
    );
  };
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) move(tabKeys.indexOf(String(active.id)), tabKeys.indexOf(String(over.id)));
  };

  return (
    <nav
      aria-label={gt`Project tabs`}
      className={cn(
        "@container/project-bar flex min-h-(--workspace-topbar-height) min-w-0 shrink-0 items-center gap-2 border-b border-border bg-background px-3",
        isElectron && "drag-region wco:pr-(--workspace-native-controls-inset)",
        COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-1 [-webkit-app-region:no-drag]">
        <ProjectTabButton
          label={gt({ context: "all projects tab" })`All`}
          count={0}
          aria-pressed={selectedProjectKeys.length === 0}
          onClick={() => selectProject(null)}
        />
        <div className="relative min-w-0 flex-1">
          <div
            ref={scrollRef}
            className={cn(
              "overflow-x-auto [--project-tab-fade-start:calc(100%-var(--spacing)*5)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
              edges.left && "mask-l-from-(--project-tab-fade-start)",
              edges.right && "mask-r-from-(--project-tab-fade-start)",
            )}
          >
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              modifiers={TAB_DRAG_MODIFIERS}
              accessibility={{ announcements: TAB_DRAG_ANNOUNCEMENTS }}
              onDragEnd={handleDragEnd}
            >
              <SortableContext items={tabKeys} strategy={horizontalListSortingStrategy}>
                <div className="flex w-max items-center gap-1">
                  {tabs.map(({ group, waitingCount: count }, index) => (
                    <SortableProjectTab
                      key={group.projectKey}
                      projectKey={group.projectKey}
                      label={group.displayName}
                      count={count}
                      icon={
                        group.isScratch || !group.memberProjects[0] ? undefined : (
                          <ProjectFavicon
                            project={group.memberProjects[0]}
                            fallbackProjects={group.memberProjects.slice(1)}
                            monogramTitle={group.displayName}
                            className="size-3.5 opacity-75 group-hover/tab:opacity-100 group-aria-pressed/tab:opacity-100"
                          />
                        )
                      }
                      disabled={tabs.length < 2}
                      aria-pressed={selectedProjectKeys.includes(group.projectKey)}
                      onClick={() => selectProject(group.projectKey)}
                      onKeyDown={(event) => {
                        if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey)
                          return;
                        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                        const direction = event.key === "ArrowLeft" ? -1 : 1;
                        const target = index + direction;
                        event.preventDefault();
                        event.stopPropagation();
                        if (!tabs[target]) return;
                        pendingFocus.current = {
                          button: event.currentTarget,
                          key: group.projectKey,
                          index: target,
                        };
                        move(index, target);
                      }}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          </div>
          {([-1, 1] as const).map((direction) => {
            const left = direction === -1;
            if (!(left ? edges.left : edges.right)) return null;
            return (
              <button
                key={direction}
                type="button"
                aria-label={left ? gt`Scroll project tabs left` : gt`Scroll project tabs right`}
                onClick={() => page(direction)}
                className={cn(
                  "absolute inset-y-0 flex w-5 cursor-pointer items-center justify-center rounded-sm bg-background/85 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  left ? "left-0" : "right-0",
                )}
              >
                {left ? (
                  <ChevronLeftIcon aria-hidden className="size-3.5" />
                ) : (
                  <ChevronRightIcon aria-hidden className="size-3.5" />
                )}
                {(left ? edges.leftWaiting : edges.rightWaiting) ? (
                  <span
                    aria-label={gt`Waiting threads out of view`}
                    role="img"
                    className="absolute end-0 top-0 size-1.5 rounded-full bg-info"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      <span className="sr-only" role="status">
        {announcement}
      </span>
    </nav>
  );
}

import { type RefObject, useEffect } from "react";

/** Wheel events closer together than this belong to one turn of the wheel. */
const GESTURE_GAP_MS = 200;
/** How long the row takes to cover most of the way, so that a notch glides instead of jumping. */
const GLIDE_MS = 55;

/** The row that belongs to what is under the pointer, if it has anywhere to go. */
function stripUnder(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const area = target.closest("[data-queue-sideways]");
  const strip = area?.parentElement?.querySelector<HTMLElement>("[data-queue-strip]");
  if (!area || !strip || strip.scrollWidth - strip.clientWidth <= 1) return null;
  // A long command scrolls in its own box; it has to stay readable before it is approved.
  for (let box: Element | null = target; box && box !== area; box = box.parentElement) {
    if (box.scrollHeight - box.clientHeight <= 1) continue;
    if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return null;
  }
  return strip;
}

/**
 * Over a project's threads the wheel moves the waiting ones sideways, while the working ones keep
 * their place; everywhere else it scrolls the page.
 * Where a turn of the wheel began decides for all of it, so a row that slides under the pointer
 * while the page scrolls does not grab it.
 */
export function useStripWheel(root: RefObject<HTMLElement | null>) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- React attaches wheel handlers as passive, and those cannot keep the page still
  useEffect(() => {
    const page = root.current?.closest<HTMLElement>("[data-overview-scroll]");
    if (!page) return;
    let strip: HTMLElement | null = null;
    let lastAt = Number.NEGATIVE_INFINITY;
    let goal = 0;
    let frame = 0;
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const glide = (row: HTMLElement) => {
      let before = performance.now();
      const step = (now: number) => {
        const left = goal - row.scrollLeft;
        const share = 1 - Math.exp(-Math.max(now - before, 1) / GLIDE_MS);
        before = now;
        // The browser rounds the position, so the last pixel is taken in one go.
        const next = Math.abs(left) < 2 ? goal : row.scrollLeft + left * share;
        row.scrollLeft = Math.abs(left) < 2 ? next : left > 0 ? Math.ceil(next) : Math.floor(next);
        frame = next === goal ? 0 : requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    };
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.defaultPrevented) return;
      const fresh = event.timeStamp - lastAt > GESTURE_GAP_MS;
      lastAt = event.timeStamp;
      if (fresh) {
        const next = stripUnder(event.target);
        if (next !== strip) stop();
        strip = next;
      }
      if (!strip?.isConnected) return;
      // Already sideways: a trackpad, or Shift with the wheel. The browser does that better.
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
        stop();
        return;
      }
      event.preventDefault();
      const unit =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? 16
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? strip.clientWidth
            : 1;
      const from = frame === 0 ? strip.scrollLeft : goal;
      const end = strip.scrollWidth - strip.clientWidth;
      goal = Math.min(end, Math.max(0, from + event.deltaY * unit));
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) strip.scrollLeft = goal;
      else if (frame === 0) glide(strip);
    };
    page.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      stop();
      page.removeEventListener("wheel", onWheel);
    };
  }, [root]);
}

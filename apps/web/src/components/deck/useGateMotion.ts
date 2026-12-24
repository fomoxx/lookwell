import { type RefObject, useLayoutEffect, useRef } from "react";

const MOVE = { duration: 220, easing: "cubic-bezier(0.32, 0.72, 0, 1)" };

/** Where a thread stands on the page, however far the page or its own line has been scrolled. */
interface Spot {
  readonly x: number;
  readonly y: number;
  readonly strip: Element | null;
}

/**
 * Lets a thread be seen travelling: an answered one slides from the gate back to In progress.
 * Runs only when `places` changes, so moving the selection stays instant.
 */
export function useGateMotion(root: RefObject<HTMLElement | null>, places: string) {
  const last = useRef<{ places: string; spots: ReadonlyMap<string, Spot> } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only the DOM knows where a thread stood before this commit moved it
  useLayoutEffect(() => {
    // A thread is drawn once per layout; the copies for other widths are hidden and have no box.
    const elements = [...(root.current?.querySelectorAll<HTMLElement>("[data-flip]") ?? [])].filter(
      (element) => element.offsetWidth > 0,
    );
    const origin = root.current?.getBoundingClientRect();
    if (!origin) return;
    const spots = new Map(
      elements.map((element): [string, Spot] => {
        const { left, top } = element.getBoundingClientRect();
        const strip = element.closest("[data-queue-strip]");
        return [
          element.dataset.flip!,
          { x: left - origin.left + (strip?.scrollLeft ?? 0), y: top - origin.top, strip },
        ];
      }),
    );
    const before = last.current;
    last.current = { places, spots };
    if (!before || before.places === places) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const element of elements) {
      const from = before.spots.get(element.dataset.flip!);
      const to = spots.get(element.dataset.flip!)!;
      if (!from) {
        element.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
        continue;
      }
      const moved = from.strip !== to.strip;
      const x =
        from.x - to.x + (moved ? (to.strip?.scrollLeft ?? 0) - (from.strip?.scrollLeft ?? 0) : 0);
      const y = from.y - to.y;
      if (Math.abs(x) + Math.abs(y) < 2) continue;
      element.animate(
        [{ transform: `translate(${x}px, ${y}px)` }, { transform: "translate(0, 0)" }],
        MOVE,
      );
    }
  });
}

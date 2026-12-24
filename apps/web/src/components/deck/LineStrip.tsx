import { useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { observeResize } from "../../lib/observeResize";
import { cn } from "../../lib/utils";

/**
 * A row that scrolls sideways: by wheel (`useStripWheel`), swipe or trackpad, or with the buttons
 * that show up on the side that has more.
 */
export function LineStrip({ children }: { children: ReactNode }) {
  const gt = useGT();
  const ref = useRef<HTMLDivElement | null>(null);
  const [more, setMore] = useState({ left: false, right: false });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- only the native scroller knows what does not fit
  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const measure = () => {
      const left = strip.scrollLeft > 1;
      const right = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 1;
      setMore((previous) =>
        previous.left === left && previous.right === right ? previous : { left, right },
      );
    };
    const stopObserving = observeResize([strip], measure);
    const comings = new MutationObserver(measure);
    comings.observe(strip, { childList: true });
    strip.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      stopObserving();
      comings.disconnect();
      strip.removeEventListener("scroll", measure);
    };
  }, []);

  return (
    <div className="relative min-w-0 flex-1 self-center">
      <div
        ref={ref}
        data-queue-strip=""
        className={cn(
          // Positioned, or the hidden labels in the cards would escape it and widen the page.
          "relative flex items-stretch gap-2 overflow-x-auto overscroll-x-contain [--strip-fade:calc(100%-var(--spacing)*9)] scroll-px-9 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          more.left && "mask-l-from-(--strip-fade)",
          more.right && "mask-r-from-(--strip-fade)",
        )}
      >
        {children}
      </div>
      {([-1, 1] as const).map((direction) => {
        const left = direction === -1;
        if (!(left ? more.left : more.right)) return null;
        const Chevron = left ? ChevronLeftIcon : ChevronRightIcon;
        return (
          <button
            key={direction}
            type="button"
            aria-label={left ? gt`Scroll left` : gt`Scroll right`}
            onClick={() => {
              const strip = ref.current;
              const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
              strip?.scrollBy({
                left: direction * strip.clientWidth * 0.8,
                behavior: reduced ? "auto" : "smooth",
              });
            }}
            className={cn(
              "absolute top-1/2 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-border bg-popover text-foreground shadow-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring pointer-coarse:hidden",
              left ? "left-0" : "right-0",
            )}
          >
            <Chevron aria-hidden className="size-4" />
          </button>
        );
      })}
    </div>
  );
}

import type { ComponentPropsWithRef, ReactNode } from "react";

import { cn } from "../../lib/utils";

export const DECK_SCROLL =
  "overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/** One instrument on the deck: a hairline plate with a labelled header strip. */
export function DeckPanel({ className, ...props }: ComponentPropsWithRef<"section">) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xs/5 dark:border-t-foreground/14 dark:shadow-none",
        className,
      )}
      {...props}
    />
  );
}

export function DeckHeader({ className, ...props }: ComponentPropsWithRef<"div">) {
  return (
    <div
      className={cn(
        "flex min-h-9 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-1",
        className,
      )}
      {...props}
    />
  );
}

export const DECK_TITLE = "text-xs font-semibold tracking-tight text-foreground";

export function DeckCount({ children, active = true }: { children: ReactNode; active?: boolean }) {
  return (
    <span
      // A new number arrives as a new element, so a handled thread is seen leaving the count.
      key={String(children)}
      aria-hidden
      className={cn(
        "inline-flex h-4.5 min-w-4.5 items-center justify-center rounded-md px-1.5 text-2xs font-semibold tabular-nums motion-safe:animate-step-in",
        active ? "bg-foreground text-background" : "bg-foreground/8 text-muted-foreground",
      )}
    >
      {children}
    </span>
  );
}

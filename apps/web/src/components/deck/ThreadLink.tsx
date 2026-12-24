import { Link } from "@tanstack/react-router";
import type { ComponentPropsWithRef } from "react";

import { buildThreadRouteParams } from "../../threadRoutes";
import type { OverviewEntry } from "../ProjectOverview.logic";

/** Opens a thread. A real link, so it can also go to a new tab. */
export function ThreadLink({
  entry,
  onOpen,
  onClick,
  ...props
}: Omit<ComponentPropsWithRef<"a">, "href" | "target"> & {
  entry: OverviewEntry;
  onOpen: (entry: OverviewEntry) => void;
}) {
  return (
    <Link
      {...props}
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(entry.ref)}
      onClick={(event) => {
        onClick?.(event);
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpen(entry);
      }}
    />
  );
}

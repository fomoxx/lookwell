import { Link, useLocation } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { useSidebarOverview } from "../../hooks/useSidebarOverview";
import { buildThreadRouteParams, isThreadRoutePathname } from "../../threadRoutes";
import {
  overviewElapsedMs,
  overviewPageRows,
  overviewWaitingSince,
} from "../ProjectOverview.logic";
import { Kbd } from "../ui/kbd";
import { DeckCount } from "./DeckPanel";
import { deckDuration } from "./deckDuration";
import { queueBays } from "./queue.logic";
import { DeckStatusGlyph } from "./statusLanguage";
import { useDeckNow } from "./useDeckNow";

const SHOWN = 5;

/** The head of the queue, one hover away from any thread: answer the next one without the detour. */
export function LauncherDeck({
  shortcut,
  onNavigate,
}: {
  shortcut: string | null;
  onNavigate: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const now = useDeckNow();
  const { waiting, running } = overviewPageRows(useSidebarOverview(), {}, now);
  const pathname = useLocation({ select: (location) => location.pathname });
  // The open thread is already in front of the user; the card is for whoever is next.
  const { blocked, ready } = queueBays(waiting);
  const next = [...blocked, ...ready].filter(
    ({ entry }) => !isThreadRoutePathname(pathname, entry.ref),
  );
  return (
    <div className="flex w-80 max-w-full flex-col text-xs">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <span className="font-semibold">{gt`Waiting for you`}</span>
        <DeckCount active={waiting.length > 0}>{waiting.length}</DeckCount>
        <span className="ms-auto inline-flex items-center gap-1 text-2xs text-muted-foreground tabular-nums">
          <DeckStatusGlyph status="running" className="size-3" />
          {gt`Running ${{ count: running.length }}`}
        </span>
      </div>
      {next.length > 0 ? (
        <ul className="p-1">
          {next.slice(0, SHOWN).map(({ entry, project }) => (
            <li key={entry.key}>
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams(entry.ref)}
                preload={false}
                onClick={onNavigate}
                className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 outline-none hover:bg-foreground/6 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <DeckStatusGlyph status={entry.category} className="size-4" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span dir="auto" className="truncate font-medium">
                    {entry.thread.title}
                  </span>
                  <span dir="auto" className="truncate text-2xs text-muted-foreground">
                    {project ?? gt`No project`}
                  </span>
                </span>
                <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                  {deckDuration(overviewElapsedMs(overviewWaitingSince(entry), now), m)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-3 py-4 text-center text-muted-foreground">{gt`Nothing waiting for you`}</p>
      )}
      <div className="flex items-center gap-2 border-t border-border px-3 py-1.5 text-2xs text-muted-foreground">
        {next.length > SHOWN ? (
          <span className="tabular-nums">{gt`${{ count: next.length - SHOWN }} more`}</span>
        ) : null}
        <span className="ms-auto inline-flex items-center gap-1.5">
          {gt`Toggle Queue`}
          {shortcut ? <Kbd>{shortcut}</Kbd> : null}
        </span>
      </div>
    </div>
  );
}

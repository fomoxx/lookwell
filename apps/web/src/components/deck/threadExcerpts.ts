import type { OrchestrationV2ThreadProjection } from "@t3tools/contracts/orchestrationV2";
import * as Option from "effect/Option";
import { useEffect } from "react";
import { create } from "zustand";

import { useEnvironmentThread } from "../../state/threads";
import type { OverviewEntry } from "../ProjectOverview.logic";
import { messageExcerpt } from "./queue.logic";

/**
 * The first words of each finished run's reply. The thread list does not carry them, so a card
 * loads its thread once, keeps the line, and lets the subscription go.
 */
const useExcerpts = create<Readonly<Record<string, string>>>(() => ({}));

const MAX_EXCERPTS = 200;

function excerptKey({ key, thread }: OverviewEntry) {
  const run = thread.latestRun;
  return `${key}:${run?.runId ?? ""}:${run?.completedAt ?? ""}`;
}

export function useExcerpt(entry: OverviewEntry): string | undefined {
  return useExcerpts((excerpts) => excerpts[excerptKey(entry)]);
}

/** Which of these threads still have to be loaded for their first words. */
export function useMissingExcerpts(entries: readonly OverviewEntry[]): ReadonlySet<string> {
  const excerpts = useExcerpts();
  return new Set(
    entries.filter((entry) => excerpts[excerptKey(entry)] === undefined).map(({ key }) => key),
  );
}

/** What the agent said since it was last asked; an earlier reply would read as the answer. */
function latestReply(projection: OrchestrationV2ThreadProjection): string {
  const items = projection.visibleTurnItems;
  const askedAt = items.findLastIndex(({ item }) => item.type === "user_message");
  const reply = items.findLast(
    ({ item }, index) => index > askedAt && item.type === "assistant_message" && item.text !== "",
  )?.item;
  return reply?.type === "assistant_message" ? reply.text : "";
}

export function ExcerptLoader({ entry }: { entry: OverviewEntry }) {
  const { data, error, status } = useEnvironmentThread(entry.environmentId, entry.thread.id);
  const projection = Option.getOrNull(data);
  const runId = entry.thread.latestRun?.runId;
  // A thread opened before starts from what this browser remembers, which can be a run behind.
  const upToDate =
    projection !== null &&
    (status === "live" ||
      runId === undefined ||
      projection.runs.some(({ id, completedAt }) => id === runId && completedAt !== null));
  const text = upToDate
    ? messageExcerpt(latestReply(projection))
    : Option.isSome(error)
      ? ""
      : null;
  const key = excerptKey(entry);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves the line out of the subscription, so the subscription can end
  useEffect(() => {
    if (text === null) return;
    useExcerpts.setState(
      (excerpts) => ({
        ...Object.fromEntries(Object.entries(excerpts).slice(-(MAX_EXCERPTS - 1))),
        [key]: text,
      }),
      true,
    );
  }, [key, text]);
  return null;
}

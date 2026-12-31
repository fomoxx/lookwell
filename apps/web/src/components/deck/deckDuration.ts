import { formatWorkingDurationLabel } from "@t3tools/client-runtime/state/models";

import type { MessageResolver } from "../../i18n/messages";
import { formatRelativeElapsed } from "@t3tools/client-runtime/relative-time";

/** Durations as the deck prints them: "<1m", "34m", "2h 5m", then whole days. */
export function deckDuration(ms: number, m: MessageResolver) {
  if (ms < 60_000) return `<${formatWorkingDurationLabel(60_000, m)}`;
  if (ms >= 86_400_000) return formatRelativeElapsed(ms, m).value;
  return formatWorkingDurationLabel(ms, m);
}

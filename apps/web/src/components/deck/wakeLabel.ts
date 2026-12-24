import { isIndefiniteSnooze } from "@t3tools/client-runtime/state/thread-settled";
import { msg, useMessages } from "gt-react";

import { useClientSettings } from "../../hooks/useSettings";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatShortTimestamp } from "../../timestampFormat";

/** When a snoozed thread comes back, as "Today 16:46"; null when only the user can wake it. */
export function useWakeLabel(until: string, now: number): string | null {
  const m = useMessages();
  const locale = useFormattingLocale();
  const format = useClientSettings((settings) => settings.timestampFormat);
  if (isIndefiniteSnooze(until)) return null;
  const date = new Date(until);
  const today = new Date(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(today.getDate() + 1);
  const day =
    date.toDateString() === today.toDateString()
      ? m(msg("Today"))
      : date.toDateString() === tomorrow.toDateString()
        ? m(msg("Tomorrow"))
        : date.toLocaleDateString(locale, {
            month: "short",
            day: "numeric",
            ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
          });
  return `${day} ${formatShortTimestamp(until, format, locale)}`;
}

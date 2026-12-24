import { useNowMinute } from "../../hooks/useNowMinute";

/** The shared minute clock as a number, so every duration on the deck ticks over together. */
export function useDeckNow() {
  const minute = useNowMinute();
  return Date.parse(`${minute}:00.000Z`);
}

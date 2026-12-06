import type { ClockStore } from "@t3tools/client-runtime/clock";

import { LIVE_REFRESH_MIN_INTERVAL_MS } from "../hooks/useLiveRefresh";

const interval = LIVE_REFRESH_MIN_INTERVAL_MS;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;

function scheduleTick() {
  timer = setTimeout(
    () => {
      scheduleTick();
      for (const listener of listeners) listener();
    },
    interval - (Date.now() % interval),
  );
}

export const machineTrendClock: ClockStore<number> = {
  getSnapshot: () => Math.floor(Date.now() / interval) * interval,
  subscribe(listener) {
    listeners.add(listener);
    if (timer === undefined) scheduleTick();
    return () => {
      listeners.delete(listener);
      if (listeners.size > 0) return;
      clearTimeout(timer);
      timer = undefined;
    };
  },
};

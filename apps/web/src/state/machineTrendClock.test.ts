import { expect, it, vi } from "vite-plus/test";

import { machineTrendClock } from "./machineTrendClock";

it("shares one clock aligned to ten-second boundaries and stops after the last unsubscribe", () => {
  vi.useFakeTimers();
  using _timers = { [Symbol.dispose]: () => vi.useRealTimers() };
  vi.setSystemTime(2_500);
  expect(vi.getTimerCount()).toBe(0);

  const first = vi.fn();
  const second = vi.fn();
  using subscriptions = new DisposableStack();
  const unsubscribeFirst = machineTrendClock.subscribe(first);
  const unsubscribeSecond = machineTrendClock.subscribe(second);
  subscriptions.defer(unsubscribeFirst);
  subscriptions.defer(unsubscribeSecond);
  expect(vi.getTimerCount()).toBe(1);

  vi.advanceTimersByTime(7_499);
  expect(first).not.toHaveBeenCalled();
  expect(second).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(1);
  expect(machineTrendClock.getSnapshot()).toBe(10_000);

  unsubscribeFirst();
  vi.advanceTimersByTime(10_000);
  expect(first).toHaveBeenCalledTimes(1);
  expect(second).toHaveBeenCalledTimes(2);
  unsubscribeSecond();
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(10_000);
  expect(second).toHaveBeenCalledTimes(2);
  expect(machineTrendClock.getSnapshot()).toBe(30_000);
});

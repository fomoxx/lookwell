import { describe, expect, it } from "vite-plus/test";

import {
  EMPTY_MACHINE_READINGS,
  EMPTY_MACHINE_SAMPLES,
  displayedMachineSample,
  isMachineUsageHigh,
  latestMachineSample,
  machineTrendRuns,
  orderedMachineSamples,
  recordMachineHeartbeat,
  recordMachineResourceRead,
  recordMachineSample,
} from "./machineStatus.logic";

function resources(sampledAt: number, cpuUtilization: number | null = 0.27) {
  return {
    sampledAt,
    cpuUtilization,
    cpuCount: 4,
    availableMemoryBytes: 25,
    totalMemoryBytes: 100,
  };
}

describe("machine samples", () => {
  it("retains the latest 60 reads in order, skipping duplicate and offline samples", () => {
    const first = recordMachineSample(EMPTY_MACHINE_SAMPLES, true, resources(1, null), 101);
    expect(latestMachineSample(first)).toEqual({
      sampledAt: 1,
      receivedAt: 101,
      cpu: null,
      memory: 0.75,
    });
    expect(recordMachineSample(first, true, resources(1), 102)).toBe(first);
    expect(recordMachineSample(first, false, resources(2), 102)).toBe(first);

    let ring = first;
    for (let sampledAt = 2; sampledAt <= 62; sampledAt++) {
      ring = recordMachineSample(ring, true, resources(sampledAt), sampledAt + 100);
    }
    expect(orderedMachineSamples(ring).map((sample) => sample.sampledAt)).toEqual(
      Array.from({ length: 60 }, (_, index) => index + 3),
    );
    expect(latestMachineSample(ring)?.sampledAt).toBe(62);
  });

  it.each([
    [null, false],
    [0.849, false],
    [0.85, true],
    [1, true],
  ])("applies the warning threshold to %s: %s", (value, high) =>
    expect(isMachineUsageHigh(value)).toBe(high),
  );

  it("clears the online reading on failure and advances the trend through missed samples", () => {
    const first = recordMachineResourceRead(EMPTY_MACHINE_READINGS, true, resources(1), 10_000);
    const failed = recordMachineResourceRead(first, true, null, 10_000);
    expect(displayedMachineSample(failed, true)).toBeUndefined();
    expect(displayedMachineSample(failed, false)?.cpu).toBe(0.27);
    expect(failed.samples).toBe(first.samples);
    const [run] = machineTrendRuns(failed.samples, "cpu", 30_000, 10_000);
    expect(run?.[0]?.[0]).toBeCloseTo(1 - 20_000 / 600_000);

    const recovered = recordMachineResourceRead(failed, true, resources(2, 0.5), 40_000);
    expect(displayedMachineSample(recovered, true)?.cpu).toBe(0.5);
    expect(
      machineTrendRuns(recovered.samples, "cpu", 40_000, 10_000).map((run) => run.length),
    ).toEqual([1, 1]);
    expect(machineTrendRuns(recovered.samples, "cpu", 650_000, 10_000)).toEqual([]);
  });
});

describe("machine heartbeat", () => {
  it("keeps one status per minute, leaves missed minutes empty and ages out a full hour", () => {
    const first = recordMachineHeartbeat(null, true, 60_000);
    expect(first.states).toHaveLength(60);
    expect(first.states.slice(-3)).toEqual([null, null, "online"]);
    expect(recordMachineHeartbeat(first, true, 66_000)).toBe(first);

    const disconnected = recordMachineHeartbeat(first, false, 70_000);
    expect(disconnected.states.slice(-3)).toEqual([null, null, "offline"]);
    expect(disconnected.offlineMinutes).toBe(0);
    expect(disconnected.offlineIsLowerBound).toBe(false);
    const resumed = recordMachineHeartbeat(disconnected, false, 240_000);
    expect(resumed.states.slice(-5)).toEqual([null, "offline", null, null, "offline"]);
    expect(resumed.offlineMinutes).toBe(2);
    const nextHour = recordMachineHeartbeat(resumed, true, 240_000 + 60 * 60_000);
    expect(nextHour.states.slice(0, -1).every((state) => state === null)).toBe(true);
    expect(nextHour.states.at(-1)).toBe("online");
    expect(nextHour.offlineMinutes).toBeNull();
  });

  it("tracks a lower bound for a machine already offline on load and clears it on reconnect", () => {
    const startup = recordMachineHeartbeat(null, false, 60_000);
    expect(startup).toMatchObject({ offlineMinutes: 0, offlineIsLowerBound: true });
    let heartbeat = startup;
    for (let minute = 1; minute <= 13; minute++) {
      heartbeat = recordMachineHeartbeat(heartbeat, false, (minute + 1) * 60_000);
    }
    expect(heartbeat).toMatchObject({
      connected: false,
      connectionObservedAt: 60_000,
      offlineMinutes: 13,
      offlineIsLowerBound: true,
    });
    const reconnected = recordMachineHeartbeat(heartbeat, true, 841_000);
    expect(reconnected).toMatchObject({
      connected: true,
      connectionObservedAt: 841_000,
      offlineMinutes: null,
      offlineIsLowerBound: false,
    });
    expect(recordMachineHeartbeat(reconnected, false, 842_000)).toMatchObject({
      connected: false,
      connectionObservedAt: 842_000,
      offlineMinutes: 0,
      offlineIsLowerBound: false,
    });
  });
});

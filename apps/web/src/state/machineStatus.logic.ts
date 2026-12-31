import type { HostResourcesSnapshot } from "@t3tools/contracts/resourceTelemetry";
const MACHINE_SAMPLE_LIMIT = 60;
export const MACHINE_HEARTBEAT_LIMIT = 60;
const MINUTE_MS = 60_000;

interface MachineSample {
  readonly sampledAt: number;
  readonly receivedAt: number;
  readonly cpu: number | null;
  readonly memory: number | null;
}

export interface MachineSampleRing {
  readonly samples: readonly MachineSample[];
  readonly next: number;
}

export const EMPTY_MACHINE_SAMPLES: MachineSampleRing = { samples: [], next: 0 };

interface MachineResourceReadings {
  readonly samples: MachineSampleRing;
  readonly available: boolean;
}

export const EMPTY_MACHINE_READINGS: MachineResourceReadings = {
  samples: EMPTY_MACHINE_SAMPLES,
  available: false,
};

export function latestMachineSample(ring: MachineSampleRing) {
  return ring.samples[(ring.next + MACHINE_SAMPLE_LIMIT - 1) % MACHINE_SAMPLE_LIMIT];
}

export function orderedMachineSamples(ring: MachineSampleRing) {
  return ring.samples.length < MACHINE_SAMPLE_LIMIT
    ? ring.samples
    : [...ring.samples.slice(ring.next), ...ring.samples.slice(0, ring.next)];
}

export function recordMachineSample(
  ring: MachineSampleRing,
  connected: boolean,
  resources: HostResourcesSnapshot | null,
  receivedAt: number,
): MachineSampleRing {
  if (!connected || !resources || latestMachineSample(ring)?.sampledAt === resources.sampledAt) {
    return ring;
  }
  const samples = ring.samples.slice();
  samples[ring.next] = {
    sampledAt: resources.sampledAt,
    receivedAt,
    cpu: resources.cpuUtilization,
    memory:
      resources.totalMemoryBytes === 0
        ? null
        : Math.max(0, 1 - resources.availableMemoryBytes / resources.totalMemoryBytes),
  };
  return { samples, next: (ring.next + 1) % MACHINE_SAMPLE_LIMIT };
}

export function recordMachineResourceRead(
  previous: MachineResourceReadings,
  connected: boolean,
  resources: HostResourcesSnapshot | null,
  receivedAt: number,
): MachineResourceReadings {
  const samples = recordMachineSample(previous.samples, connected, resources, receivedAt);
  const available = connected && resources !== null;
  return samples === previous.samples && available === previous.available
    ? previous
    : { samples, available };
}

export function displayedMachineSample(readings: MachineResourceReadings, connected: boolean) {
  return !connected || readings.available ? latestMachineSample(readings.samples) : undefined;
}

export function machineTrendRuns(
  samples: MachineSampleRing,
  metric: "cpu" | "memory",
  now: number,
  intervalMs: number,
) {
  const windowMs = MACHINE_SAMPLE_LIMIT * intervalMs;
  const end = Math.max(now, latestMachineSample(samples)?.receivedAt ?? now);
  const runs: [position: number, usage: number, receivedAt: number][][] = [];
  let run: (typeof runs)[number] = [];
  let previousAt = 0;
  for (const sample of orderedMachineSamples(samples)) {
    const age = end - sample.receivedAt;
    if (age > windowMs) continue;
    const value = sample[metric];
    if (value === null || sample.receivedAt - previousAt > 1.5 * intervalMs) run = [];
    previousAt = sample.receivedAt;
    if (value === null) continue;
    if (run.length === 0) runs.push(run);
    run.push([1 - age / windowMs, value, sample.receivedAt]);
  }
  return runs;
}

type HeartbeatState = "online" | "offline" | null;
export interface MachineHeartbeat {
  readonly minute: number | null;
  readonly connected: boolean;
  readonly connectionObservedAt: number;
  readonly offlineMinutes: number | null;
  readonly offlineIsLowerBound: boolean;
  readonly states: readonly HeartbeatState[];
}

export const EMPTY_MACHINE_HEARTBEAT = Array.from(
  { length: MACHINE_HEARTBEAT_LIMIT },
  (): HeartbeatState => null,
);

export function recordMachineConnection(
  previous: MachineHeartbeat | null,
  connected: boolean,
  now: number,
): MachineHeartbeat {
  if (previous?.connected === connected) return previous;
  return {
    minute: previous?.minute ?? null,
    states: previous?.states ?? EMPTY_MACHINE_HEARTBEAT,
    connected,
    connectionObservedAt: now,
    offlineMinutes: connected ? null : 0,
    offlineIsLowerBound: !connected && previous === null,
  };
}

export function recordMachineHeartbeat(
  previous: MachineHeartbeat | null,
  connected: boolean,
  now: number,
): MachineHeartbeat {
  const connection = recordMachineConnection(previous, connected, now);
  const minute = Math.floor(now / MINUTE_MS);
  const latest = connected ? "online" : "offline";
  const offlineMinutes = connected
    ? null
    : Math.max(0, Math.floor((now - connection.connectionObservedAt) / MINUTE_MS));
  const elapsed = minute - (connection.minute ?? minute);
  if (
    connection.minute !== null &&
    elapsed === 0 &&
    connection.states.at(-1) === latest &&
    connection.offlineMinutes === offlineMinutes
  ) {
    return connection;
  }
  const retained =
    elapsed >= 0 ? connection.states.slice(elapsed, elapsed === 0 ? -1 : undefined) : [];
  const states: readonly HeartbeatState[] = [
    ...retained,
    ...EMPTY_MACHINE_HEARTBEAT.slice(retained.length + 1),
    latest,
  ];
  return { ...connection, minute, offlineMinutes, states };
}

export const MACHINE_USAGE_HIGH = 0.85;

export function isMachineUsageHigh(value: number | null): boolean {
  return value !== null && value >= MACHINE_USAGE_HIGH;
}

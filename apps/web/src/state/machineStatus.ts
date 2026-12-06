import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";
import { WS_METHODS, type EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { connectionAtomRuntime } from "../connection/runtime";
import { EMPTY_MACHINE_READINGS, type MachineHeartbeat } from "./machineStatus.logic";

export const machineResourceReadingsAtom = Atom.family((_environmentId: EnvironmentId) =>
  Atom.make(EMPTY_MACHINE_READINGS).pipe(Atom.keepAlive),
);

export const machineHeartbeatAtom = Atom.family((_environmentId: EnvironmentId) =>
  Atom.make<MachineHeartbeat | null>(null).pipe(Atom.keepAlive),
);

export const machineResourceHistory = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "web-machine-resource-history",
  tag: WS_METHODS.serverGetResourceTelemetryHistory,
  idleTtlMs: 0,
  staleTimeMs: 0,
});

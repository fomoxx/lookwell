import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { expect, it } from "vite-plus/test";

import { makeThreadFixture } from "../test-fixtures";
import { buildSidebarProjectSnapshots } from "../sidebarProjectGrouping";
import {
  activeQuickLaunchProjectKeys,
  countQuickLaunchRootConflicts,
  defaultQuickLaunchMachine,
  defaultQuickLaunchProject,
  defaultQuickLaunchScratchMachine,
  quickLaunchMachines,
  quickLaunchScratchMachines,
  shouldShowQuickLaunchMachines,
} from "./QuickLaunch.logic";

const desk = EnvironmentId.make("desk");
const remote = EnvironmentId.make("remote");
const offline = EnvironmentId.make("offline");
const spare = EnvironmentId.make("spare");
const at = "2026-01-01T00:00:00.000Z";

function project(name: string, environmentId: EnvironmentId, id = name) {
  return {
    environmentId,
    id: ProjectId.make(id),
    workspaceRoot: `/workspace/${name}`,
    title: name,
    repositoryIdentity: {
      canonicalKey: `github.com/example/${name}`,
      locator: {
        source: "git-remote" as const,
        remoteName: "origin",
        remoteUrl: `https://github.com/example/${name}.git`,
      },
      rootPath: `/workspace/${name}`,
    },
    defaultModelSelection: null,
    createdAt: at,
    updatedAt: at,
    scripts: [],
  };
}

const alpha = project("alpha", desk);
const alphaRemote = project("alpha", remote, "alpha-copy");
const alphaOffline = project("alpha", offline, "alpha-offline");
const beta = project("beta", spare);
const groups = buildSidebarProjectSnapshots({
  projects: [alpha, alphaRemote, alphaOffline, beta],
  settings: { sidebarProjectGroupingMode: "repository_path", sidebarProjectGroupingOverrides: {} },
  primaryEnvironmentId: desk,
  resolveEnvironmentLabel: () => null,
});
const first = groups.find((group) => group.id === alpha.id)!;
const second = groups.find((group) => group.id === beta.id)!;
const alphaRef = scopeProjectRef(desk, alpha.id);
const betaRef = scopeProjectRef(spare, beta.id);
const machines = [
  { environmentId: desk, connection: { phase: "connected" } },
  { environmentId: remote, connection: { phase: "connected" } },
  { environmentId: offline, connection: { phase: "offline" } },
  { environmentId: spare, connection: { phase: "connected" } },
] as const;

it("honors an explicit logical or physical project, then the current and recent projects", () => {
  expect(defaultQuickLaunchProject(groups, second.projectKey, alphaRef, null)).toBe(
    second.projectKey,
  );
  expect(defaultQuickLaunchProject(groups, "remote:alpha-copy", betaRef, null)).toBe(
    first.projectKey,
  );
  expect(defaultQuickLaunchProject(groups, undefined, alphaRef, betaRef)).toBe(first.projectKey);
  expect(defaultQuickLaunchProject(groups, undefined, null, betaRef)).toBe(second.projectKey);
  expect(defaultQuickLaunchProject(groups, undefined, alphaRef, betaRef, remote)).toBe(
    first.projectKey,
  );
  expect(defaultQuickLaunchProject(groups, undefined, alphaRef, betaRef, spare)).toBe(
    second.projectKey,
  );
  expect(
    defaultQuickLaunchProject(groups, undefined, alphaRef, betaRef, EnvironmentId.make("none")),
  ).toBeNull();
  expect(defaultQuickLaunchProject(groups, "removed", alphaRef, betaRef)).toBeUndefined();
  expect(defaultQuickLaunchProject(groups, null, alphaRef, betaRef)).toBeNull();
  expect(defaultQuickLaunchProject([], undefined, alphaRef, betaRef)).toBeNull();
});

it("offers all online machines for scratch and prefers the current machine over the primary", () => {
  const options = quickLaunchScratchMachines(
    machines.map((machine) => ({
      ...machine,
      serverConfig: { scratchWorkspaceRoot: "/workspace/scratch" },
    })),
    new Set([desk, remote, offline]),
  );
  expect(options.map(({ machine, unavailable }) => [machine.environmentId, unavailable])).toEqual([
    [desk, null],
    [remote, null],
    [spare, "unavailable"],
  ]);
  expect(defaultQuickLaunchScratchMachine(options, remote, desk)).toBe(remote);
  expect(defaultQuickLaunchScratchMachine(options, spare, desk)).toBe(desk);
  expect(defaultQuickLaunchScratchMachine(options.slice(1), null, desk)).toBe(remote);
});

it("lists only machines with a project copy, including offline copies", () => {
  const choices = quickLaunchMachines(first, machines, alphaRef);
  expect(choices.map(({ project, unavailable }) => [project?.id, unavailable])).toEqual([
    [alpha.id, null],
    [alphaRemote.id, null],
    [alphaOffline.id, "offline"],
  ]);
  expect(shouldShowQuickLaunchMachines(choices)).toBe(true);
  expect(
    shouldShowQuickLaunchMachines(
      choices.filter(({ machine }) => machine.environmentId !== remote),
    ),
  ).toBe(true);
  expect(shouldShowQuickLaunchMachines(quickLaunchMachines(second, machines, betaRef))).toBe(false);
  expect(shouldShowQuickLaunchMachines(quickLaunchMachines(second, machines, betaRef), 2)).toBe(
    true,
  );
});

it("prefers the current online machine for the same project, then the latest usable thread, then the first usable machine", () => {
  const choices = quickLaunchMachines(first, machines, alphaRef);
  const recent = [alphaRemote, alphaOffline].map(({ environmentId, id }, index) =>
    makeThreadFixture({
      environmentId,
      projectId: id,
      updatedAt: `2026-01-0${index + 2}T00:00:00.000Z`,
    }),
  );
  expect(defaultQuickLaunchMachine(first, choices, recent, alphaRef)).toBe(desk);
  expect(defaultQuickLaunchMachine(first, choices, recent, alphaRef, remote)).toBe(remote);
  expect(defaultQuickLaunchMachine(first, choices, recent, alphaRef, offline)).toBe(desk);
  expect(defaultQuickLaunchMachine(first, choices, recent, betaRef)).toBe(remote);
  expect(defaultQuickLaunchMachine(first, choices, [], betaRef)).toBe(desk);
  expect(defaultQuickLaunchMachine(first, choices.slice(2), recent, alphaRef)).toBeNull();
});

it("keeps projects with unsettled threads handy and counts only active root runs on the chosen machine", () => {
  const shell = makeThreadFixture({ environmentId: desk, projectId: alpha.id });
  const running = {
    ...shell,
    runtime: {
      status: "running" as const,
      activeRunId: null,
      providerInstanceId: shell.providerInstanceId,
      providerName: null,
      lastError: null,
      updatedAt: at,
    },
  };
  const settled = makeThreadFixture({ environmentId: spare, projectId: beta.id, settledAt: at });
  expect(activeQuickLaunchProjectKeys(groups, [running, settled])).toEqual(
    new Set([first.projectKey]),
  );
  expect(
    countQuickLaunchRootConflicts(alpha, [
      running,
      { ...running, worktreePath: "/workspace/tree" },
      { ...running, environmentId: remote },
      { ...running, archivedAt: at },
      { ...running, runtime: null },
    ]),
  ).toBe(1);
});

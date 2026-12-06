import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts";
import { createContext, use, useEffect, useState, type ReactNode } from "react";

import {
  buildProjectOverview,
  rememberOverviewProjectOrder,
} from "../components/ProjectOverview.logic";
import { useSnoozeWakeClock } from "../components/Sidebar.logic";
import { resolveSidebarProjectScopeKeys } from "../sidebarProjectGrouping";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../state/environments";
import { useDelegatedUnderParent, useQuietThreadShells } from "../state/entities";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { useUiStateStore } from "../uiStateStore";
import { useClientSettings } from "./useSettings";
import { useSidebarProjectGroups } from "./useSidebarProjectGroups";

const SidebarOverviewContext = createContext<ReturnType<typeof useBuildSidebarOverview> | null>(
  null,
);
const OverviewWaitingCountContext = createContext(0);

export function SidebarOverviewProvider({ children }: { children: ReactNode }) {
  const overview = useBuildSidebarOverview();
  return (
    <SidebarOverviewContext value={overview}>
      <OverviewWaitingCountContext value={overview.waitingCount}>
        {children}
      </OverviewWaitingCountContext>
    </SidebarOverviewContext>
  );
}

export function useSidebarOverview() {
  const overview = use(SidebarOverviewContext);
  if (!overview) throw new Error("Sidebar overview requires SidebarOverviewProvider");
  return overview;
}

export function useOptionalSidebarOverview() {
  return use(SidebarOverviewContext);
}

export function useOverviewWaitingCount() {
  return use(OverviewWaitingCountContext);
}

function selectSidebarOverviewProject(projectKey: string | null) {
  const state = useUiStateStore.getState();
  const keys = projectKey === null ? [] : [projectKey];
  if (
    state.sidebarProjectScopeKeys.length === keys.length &&
    state.sidebarProjectScopeKeys[0] === keys[0]
  )
    return;
  useThreadSelectionStore.getState().clearSelection();
  state.setSidebarProjectScopeKeys(keys);
}

function useBuildSidebarOverview() {
  const groups = useSidebarProjectGroups();
  const environments = useEnvironmentIdentities();
  const persistedKeys = useUiStateStore((state) => state.sidebarProjectScopeKeys);
  const localVisits = useUiStateStore((state) => state.threadLastVisitedAtById);
  const projectOrder = useUiStateStore((state) => state.projectOrder);
  const settings = useClientSettings(selectProjectGroupingSettings);
  const threads = useQuietThreadShells();
  const delegatedUnderParent = useDelegatedUnderParent();
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const wakeClock = useSnoozeWakeClock(threads);
  const [selectedMachineId, setSelectedMachineId] = useState<EnvironmentId | null>(null);
  const [expandedProjectKeys, setExpandedProjectKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const overview = buildProjectOverview({
    groups,
    projectOrder,
    threads,
    connectedEnvironmentIds,
    delegatedUnderParent,
    localVisits,
    now: new Date(wakeClock).toISOString(),
  });
  const { groups: orderedGroups, tabs, visibleGroupKeys } = overview;
  const rememberedOrder = rememberOverviewProjectOrder(
    projectOrder,
    orderedGroups,
    visibleGroupKeys,
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- records projects when they first appear so their positions survive reloads
  useEffect(() => {
    if (rememberedOrder === projectOrder) return;
    useUiStateStore.setState((state) => {
      const nextOrder =
        state.projectOrder === projectOrder
          ? rememberedOrder
          : rememberOverviewProjectOrder(state.projectOrder, orderedGroups, visibleGroupKeys);
      return nextOrder === state.projectOrder ? state : { projectOrder: nextOrder };
    });
  }, [projectOrder, rememberedOrder, orderedGroups, visibleGroupKeys]);

  const moveProject = (draggedKey: string, targetKey: string) => {
    const dragged = tabs.find(({ group }) => group.projectKey === draggedKey);
    const target = tabs.find(({ group }) => group.projectKey === targetKey);
    if (!dragged || !target || dragged === target) return;
    const state = useUiStateStore.getState();
    state.reorderProjects(
      rememberOverviewProjectOrder(state.projectOrder, orderedGroups, visibleGroupKeys),
      dragged.group.memberProjects.map((member) => member.physicalProjectKey),
      target.group.memberProjects.map((member) => member.physicalProjectKey),
    );
  };
  const selectedProjectKeys = resolveSidebarProjectScopeKeys({
    groups,
    keys: persistedKeys,
    settings,
  }).filter((key) => tabs.some((tab) => tab.group.projectKey === key));
  const effectiveMachineId =
    selectedMachineId !== null &&
    environments.some((environment) => environment.environmentId === selectedMachineId)
      ? selectedMachineId
      : null;
  const toggleProjectExpanded = (key: string) => {
    setExpandedProjectKeys((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  return {
    ...overview,
    projectGroups: groups,
    selectedProjectKeys,
    selectedMachineId: effectiveMachineId,
    selectProject: selectSidebarOverviewProject,
    selectMachine: setSelectedMachineId,
    expandedProjectKeys,
    toggleProjectExpanded,
    moveProject,
  };
}

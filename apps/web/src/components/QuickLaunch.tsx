import { useAtomValue } from "@effect/atom-react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useLocale, useMessages, plural, part } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { takeCommandPaletteOpener } from "../commandPaletteStore";
import {
  composerDraftHasUserContent,
  useComposerDraftStore,
  type DraftId,
} from "../composerDraftStore";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useHostResources } from "../hooks/useHostResources";
import { useScratchProject } from "../hooks/useScratchProject";
import { useClientSettings } from "../hooks/useSettings";
import { useOptionalSidebarOverview } from "../hooks/useSidebarOverview";
import { cn, newDraftId } from "../lib/utils";
import { subscribeQuickLaunch, type QuickLaunchOpenDetail } from "../quickLaunchBus";
import {
  buildSidebarProjectSnapshots,
  resolveSidebarProjectScopeKeys,
  resolveSidebarScopedProjectGroups,
} from "../sidebarProjectGrouping";
import { readThreadShells, useQuietThreadShells, useProjects } from "../state/entities";
import {
  useEnvironments,
  usePrimaryEnvironmentId,
  type EnvironmentPresentation,
} from "../state/environments";
import { machineResourceReadingsAtom } from "../state/machineStatus";
import { displayedMachineSample, isMachineUsageHigh } from "../state/machineStatus.logic";
import { useEnvironmentsWithScope } from "../state/session";
import { buildThreadRouteParams } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import ChatView from "./ChatView";
import { MachineDot } from "./MachineStatusMetrics";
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
import { Button } from "./ui/button";
import { Dialog, DialogPortal, DialogViewport } from "./ui/dialog";
import { Kbd } from "./ui/kbd";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "./ui/menu";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";
import { toastManager } from "./ui/toast";

interface LaunchSelection {
  readonly draftId: DraftId;
  readonly projectKey: string | null | undefined;
  readonly environmentId: EnvironmentId | null;
  readonly preferredEnvironmentId?: EnvironmentId | null;
  readonly projectPicker: "always" | "hidden" | "changing";
  readonly preparingScratch?: boolean;
}

function findComposerEditor(element: HTMLElement | null) {
  return element?.querySelector<HTMLElement>('[data-testid="composer-editor"]');
}

function focusComposerIfPopupFocused(element: HTMLElement) {
  const editor = findComposerEditor(element);
  if (!editor) return false;
  if (document.activeElement === element) editor.focus();
  return true;
}

function MachineChipMetrics({
  environmentId,
  runningCount,
}: {
  environmentId: EnvironmentId;
  runningCount: number;
}) {
  const gt = useGT();
  const locale = useLocale();
  const query = useHostResources(environmentId, true);
  const readings = useAtomValue(machineResourceReadingsAtom(environmentId));
  const cached = displayedMachineSample(readings, true);
  const cpu = query.error ? null : (query.data?.cpuUtilization ?? cached?.cpu ?? null);
  const memory = query.error
    ? null
    : query.data
      ? query.data.totalMemoryBytes > 0
        ? Math.max(0, 1 - query.data.availableMemoryBytes / query.data.totalMemoryBytes)
        : null
      : (cached?.memory ?? null);
  const highCpu = isMachineUsageHigh(cpu);
  const highMemory = isMachineUsageHigh(memory);
  const formatPercent = (value: number) =>
    new Intl.NumberFormat(locale, { style: "percent" }).format(value);
  if (cpu === null && memory === null && runningCount === 0) return null;
  return (
    <span className="flex shrink-0 items-center gap-1 text-2xs text-muted-foreground tabular-nums">
      {cpu !== null ? (
        <span className={cn(highCpu && "font-medium text-warning-foreground")}>
          {formatPercent(cpu)}
        </span>
      ) : null}
      {cpu !== null && memory !== null ? <span aria-hidden>·</span> : null}
      {memory !== null ? (
        <span className={cn(highMemory && "font-medium text-warning-foreground")}>
          {formatPercent(memory)}
        </span>
      ) : null}
      {runningCount > 0 ? (
        <span className="text-success-foreground">{gt`Running ${{ count: runningCount }}`}</span>
      ) : null}
    </span>
  );
}

function MachineChip({
  machine,
  unavailable,
  runningCount,
  selected,
  sending,
  onSelect,
}: {
  machine: EnvironmentPresentation;
  unavailable: "offline" | "unavailable" | null;
  runningCount: number;
  selected: boolean;
  sending: boolean;
  onSelect: () => void;
}) {
  const gt = useGT();
  return (
    <Button
      variant={selected ? "secondary" : "outline"}
      size="xs"
      className="min-w-0 max-w-full"
      disabled={sending || unavailable !== null}
      aria-pressed={selected}
      onClick={onSelect}
    >
      <MachineDot connected={unavailable !== "offline"} />
      <span className="truncate">{machine.label}</span>
      {unavailable === "offline" ? (
        <span className="shrink-0 text-2xs text-muted-foreground">
          <T>Offline</T>
        </span>
      ) : null}
      {unavailable === "unavailable" ? (
        <span className="shrink-0 text-2xs text-muted-foreground">{gt`Unavailable`}</span>
      ) : null}
      {unavailable === null ? (
        <MachineChipMetrics environmentId={machine.environmentId} runningCount={runningCount} />
      ) : null}
    </Button>
  );
}

export function QuickLaunchHost() {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const overview = useOptionalSidebarOverview();
  const [selection, setSelection] = useState<LaunchSelection | null>(null);
  const [sending, setSending] = useState(false);
  const savedDraftId = useRef<DraftId | null>(null);
  const scratchRequest = useRef<AbortController | null>(null);
  const popup = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const changeProjectButton = useRef<HTMLButtonElement>(null);
  const projects = useProjects();
  const groupingSettings = useClientSettings(selectProjectGroupingSettings);
  const primaryEnvironmentId = usePrimaryEnvironmentId();
  const { environments } = useEnvironments();
  const writable = useEnvironmentsWithScope(environments, AuthOrchestrationOperateScope);
  const { startScratchThread } = useScratchProject();
  const threadContext = useHandleNewThread();
  const currentThread = threadContext.activeThread ?? threadContext.activeDraftThread;
  const current = currentThread
    ? scopeProjectRef(currentThread.environmentId, currentThread.projectId)
    : null;
  const groups = buildSidebarProjectSnapshots(
    {
      projects,
      groupScratchProjects: true,
      settings: groupingSettings,
      primaryEnvironmentId,
      resolveEnvironmentLabel: () => null,
    },
    messages,
  ).filter((project) => !project.archived);
  const group = groups.find((project) => project.projectKey === selection?.projectKey);
  const scratch = selection?.projectKey === null;
  const scratchMachines = quickLaunchScratchMachines(environments, writable);
  const defaultScratchMachine = defaultQuickLaunchScratchMachine(
    scratchMachines,
    selection?.preferredEnvironmentId ?? currentThread?.environmentId ?? null,
    primaryEnvironmentId,
  );
  const projectMachines = quickLaunchMachines(group, environments, current);
  const machines = scratch ? scratchMachines : projectMachines;
  const defaultMachine =
    selection?.environmentId === null
      ? scratch
        ? defaultScratchMachine
        : defaultQuickLaunchMachine(
            group,
            projectMachines,
            readThreadShells(),
            current,
            selection.preferredEnvironmentId,
          )
      : null;
  const selectedMachine = selection?.environmentId ?? defaultMachine;
  const target = machines.find((entry) => entry.machine.environmentId === selectedMachine);
  const draft = useComposerDraftStore((store) =>
    selection ? store.getDraftSession(selection.draftId) : null,
  );
  const scratchProjectForDraft = (candidate: typeof draft) => {
    const project = projects.find(
      ({ environmentId, id }) =>
        environmentId === candidate?.environmentId && id === candidate.projectId,
    );
    return project &&
      isScratchProject(
        project,
        environments.find(({ environmentId }) => environmentId === project.environmentId)
          ?.serverConfig?.scratchWorkspaceRoot,
      )
      ? project
      : undefined;
  };
  const draftProject = scratch ? scratchProjectForDraft(draft) : target?.project;
  const draftReady =
    draft &&
    draftProject &&
    target &&
    (!scratch || target.unavailable === null) &&
    draft.environmentId === target.machine.environmentId &&
    draft.projectId === draftProject.id;

  const chooseTarget = (
    nextSelection: Omit<LaunchSelection, "environmentId" | "preparingScratch">,
    environmentId?: EnvironmentId,
  ) => {
    const { draftId, projectKey } = nextSelection;
    scratchRequest.current?.abort();
    scratchRequest.current = null;
    const previous = useComposerDraftStore.getState().getDraftSession(draftId);
    if (projectKey === null) {
      const nextEnvironmentId =
        environmentId ??
        defaultQuickLaunchScratchMachine(
          scratchMachines,
          nextSelection.preferredEnvironmentId ?? currentThread?.environmentId ?? null,
          primaryEnvironmentId,
        );
      if (
        nextEnvironmentId === null ||
        (previous?.environmentId === nextEnvironmentId && scratchProjectForDraft(previous))
      ) {
        setSelection({
          ...nextSelection,
          environmentId: nextEnvironmentId,
          preparingScratch: false,
        });
        return;
      }
      const request = new AbortController();
      scratchRequest.current = request;
      setSelection({ ...nextSelection, environmentId: nextEnvironmentId, preparingScratch: true });
      void startScratchThread(nextEnvironmentId, {
        independentDraftId: draftId,
        signal: request.signal,
      }).finally(() => {
        if (request.signal.aborted) return;
        scratchRequest.current = null;
        setSelection((current) => current && { ...current, preparingScratch: false });
      });
      return;
    }
    const nextGroup = groups.find((candidate) => candidate.projectKey === projectKey);
    const nextMachines = quickLaunchMachines(nextGroup, environments, current);
    const nextEnvironmentId =
      environmentId ??
      defaultQuickLaunchMachine(
        nextGroup,
        nextMachines,
        readThreadShells(),
        current,
        nextSelection.preferredEnvironmentId,
      );
    const next = nextMachines.find(
      ({ machine, unavailable }) =>
        machine.environmentId === nextEnvironmentId && unavailable === null,
    )?.project;
    if (next) {
      if (previous?.environmentId !== next.environmentId || previous.projectId !== next.id) {
        void threadContext.handleNewThread(scopeProjectRef(next.environmentId, next.id), {
          independentDraftId: draftId,
        });
      }
    }
    setSelection({ ...nextSelection, environmentId: nextEnvironmentId, preparingScratch: false });
  };
  const onOpen = useEffectEvent((detail: QuickLaunchOpenDetail) => {
    if (
      sending ||
      (selection && detail.projectKey === undefined && detail.environmentId === undefined)
    ) {
      return;
    }
    if (!selection) {
      const active = document.activeElement;
      opener.current = active?.closest("[data-command-palette]")
        ? takeCommandPaletteOpener()
        : active instanceof HTMLElement
          ? active
          : null;
    }
    const previousId = savedDraftId.current;
    const store = useComposerDraftStore.getState();
    const previous =
      previousId &&
      detail.projectKey === undefined &&
      detail.environmentId === undefined &&
      composerDraftHasUserContent(store.getComposerDraft(previousId))
        ? store.getDraftSession(previousId)
        : null;
    const draftId = previousId ?? newDraftId();
    savedDraftId.current = draftId;
    const preferredEnvironmentId = detail.environmentId ?? null;
    const targetProjectKey =
      detail.projectKey === undefined
        ? resolveSidebarScopedProjectGroups(
            groups,
            resolveSidebarProjectScopeKeys({
              groups,
              keys: useUiStateStore.getState().sidebarProjectScopeKeys,
              settings: groupingSettings,
            }),
          )[0]?.projectKey
        : detail.projectKey;
    const projectKey = defaultQuickLaunchProject(
      groups,
      targetProjectKey,
      current,
      threadContext.defaultProjectRef,
      preferredEnvironmentId,
    );
    const previousMachine =
      previous &&
      (projectKey === null
        ? scratchProjectForDraft(previous)
        : previous.logicalProjectKey === projectKey)
        ? (projectKey === null
            ? scratchMachines
            : quickLaunchMachines(
                groups.find((candidate) => candidate.projectKey === projectKey),
                environments,
                current,
              )
          ).find(
            ({ machine, unavailable }) =>
              machine.environmentId === previous.environmentId && unavailable === null,
          )
        : undefined;
    chooseTarget(
      {
        draftId,
        projectKey,
        preferredEnvironmentId,
        projectPicker:
          typeof detail.projectKey === "string" && projectKey !== undefined ? "hidden" : "always",
      },
      previousMachine?.machine.environmentId,
    );
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- receives open requests from shortcuts and workspace controls
  useEffect(() => {
    const unsubscribe = subscribeQuickLaunch((detail) => onOpen(detail));
    return () => {
      unsubscribe();
      scratchRequest.current?.abort();
    };
  }, [scratchRequest]);
  const chooseDefaultTarget = useEffectEvent((environmentId: EnvironmentId) => {
    if (selection?.environmentId === null && environmentId === defaultMachine) {
      chooseTarget(selection, environmentId);
    }
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an online machine can finish connecting after the popup opens
  useEffect(() => {
    if (!defaultMachine) return;
    const frame = requestAnimationFrame(() => chooseDefaultTarget(defaultMachine));
    return () => cancelAnimationFrame(frame);
  }, [defaultMachine]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus the editor if the popup was waiting for a draft
  useEffect(() => {
    const element = popup.current;
    if (!draftReady || !element) return;
    if (focusComposerIfPopupFocused(element)) return;
    const observer = new MutationObserver(() => {
      if (focusComposerIfPopupFocused(element)) observer.disconnect();
    });
    observer.observe(element, {
      childList: true,
      subtree: true,
      attributeFilter: ["data-testid"],
    });
    return () => observer.disconnect();
  }, [draftReady]);

  if (!selection) return null;
  const projectName = scratch ? gt`No project` : group?.displayName;
  const scopedProject = selection.projectPicker !== "always" ? projectName : undefined;
  const showProjectPicker = selection.projectPicker !== "hidden" || projectName === undefined;
  const onSubmitted = (threadRef: ScopedThreadRef, open: boolean) => {
    if (useComposerDraftStore.getState().getDraftSession(selection.draftId)) {
      useComposerDraftStore.getState().clearDraftThread(selection.draftId);
    }
    savedDraftId.current = null;
    setSelection(null);
    setSending(false);
    const openThread = () =>
      void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(threadRef) });
    if (open) openThread();
    else
      toastManager.add({
        type: "success",
        title: scratch
          ? gt`Started a new thread without a project`
          : gt`Started a new thread in ${{ project: projectName ?? draftProject?.title ?? "" }}`,
        actionProps: {
          children: gt({ context: "verb, opens the background thread" })`Open`,
          onClick: openThread,
        },
      });
  };

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (details.reason === "escape-key") {
          details.event.stopPropagation();
          if (details.event.repeat || details.event.keyCode === 229) {
            details.cancel();
            return;
          }
        }
        if (sending) return details.cancel();
        scratchRequest.current?.abort();
        scratchRequest.current = null;
        setSelection(null);
      }}
    >
      <DialogPortal>
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/20" />
        <DialogViewport className="grid-rows-[minmax(0,1fr)] items-start">
          <DialogPrimitive.Popup
            ref={popup}
            data-quick-launch=""
            initialFocus={() => findComposerEditor(popup.current) ?? popup.current ?? true}
            finalFocus={() =>
              opener.current?.isConnected
                ? opener.current
                : (document.querySelector<HTMLElement>("[data-app-modal]") ?? true)
            }
            onFocus={(event) => {
              if (event.target === event.currentTarget) {
                const element = event.currentTarget;
                queueMicrotask(() => focusComposerIfPopupFocused(element));
              }
            }}
            className="mt-10 flex max-h-[calc(100%-2.5rem)] w-full max-w-[45rem] flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl outline-none sm:mt-20 sm:max-h-[calc(100%-5rem)]"
          >
            <div className="flex min-w-0 items-center gap-2">
              <DialogPrimitive.Title className="min-w-0 truncate text-base font-semibold">
                {scopedProject ? gt`New thread · ${{ project: scopedProject }}` : gt`New thread`}
              </DialogPrimitive.Title>
              {scopedProject ? (
                <Button
                  ref={changeProjectButton}
                  variant="ghost-muted"
                  size="xs"
                  aria-expanded={showProjectPicker}
                  disabled={sending}
                  onClick={() =>
                    setSelection({
                      ...selection,
                      projectPicker: showProjectPicker ? "hidden" : "changing",
                    })
                  }
                >
                  {gt`Change project`}
                </Button>
              ) : null}
              <Kbd className="ms-auto" aria-hidden="true">
                Esc
              </Kbd>
            </div>
            {showProjectPicker ? (
              <QuickLaunchProjectPicker
                groups={groups}
                projectKey={selection.projectKey}
                preferredEnvironmentId={selection.preferredEnvironmentId ?? null}
                sending={sending}
                onSelect={(projectKey) => {
                  chooseTarget(
                    {
                      ...selection,
                      projectKey,
                      projectPicker: selection.projectPicker === "always" ? "always" : "hidden",
                    },
                    projectKey === selection.projectKey
                      ? (selection.environmentId ?? undefined)
                      : undefined,
                  );
                  if (selection.projectPicker === "changing") {
                    requestAnimationFrame(() => changeProjectButton.current?.focus());
                  }
                }}
              />
            ) : null}
            {scratch || shouldShowQuickLaunchMachines(projectMachines, environments.length) ? (
              <div className="flex min-w-0 items-start gap-2">
                <span className="shrink-0 pt-1 text-xs text-muted-foreground">{gt`Machine`}</span>
                <div role="group" aria-label={gt`Machine`} className="flex min-w-0 flex-wrap gap-1">
                  {machines.map(({ machine, unavailable }) => (
                    <MachineChip
                      key={machine.environmentId}
                      machine={machine}
                      unavailable={unavailable}
                      runningCount={
                        overview?.countsByEnvironment.get(machine.environmentId)?.running ?? 0
                      }
                      selected={machine.environmentId === selectedMachine}
                      sending={sending}
                      onSelect={() => chooseTarget(selection, machine.environmentId)}
                    />
                  ))}
                </div>
              </div>
            ) : null}
            {target?.project && draft?.envMode !== "worktree" ? (
              <QuickLaunchConflictWarning project={target.project} />
            ) : null}
            {draftReady ? (
              <ChatView
                draftId={selection.draftId}
                environmentId={draft.environmentId}
                threadId={draft.threadId}
                routeKind="draft"
                forceExpandedMobileComposer
                quickLaunch={{ onSendingChange: setSending, onSubmitted }}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {scratch ? (
                  selection.preparingScratch ? (
                    gt`Loading`
                  ) : target?.unavailable === null ? (
                    gt`Could not start without a project`
                  ) : (
                    gt`No machine available`
                  )
                ) : !group ? (
                  gt`Choose a project above to start a thread`
                ) : (
                  <T>No online machine has this project.</T>
                )}
              </p>
            )}
          </DialogPrimitive.Popup>
        </DialogViewport>
      </DialogPortal>
    </Dialog>
  );
}

function QuickLaunchProjectPicker({
  groups,
  projectKey,
  preferredEnvironmentId,
  sending,
  onSelect,
}: {
  groups: ReturnType<typeof buildSidebarProjectSnapshots>;
  projectKey: string | null | undefined;
  preferredEnvironmentId: EnvironmentId | null;
  sending: boolean;
  onSelect: (key: string | null) => void;
}) {
  const gt = useGT();
  const threads = useQuietThreadShells();
  const active = activeQuickLaunchProjectKeys(groups, threads);
  const namedProjects = groups.filter((group) => !group.isScratch);
  const selectedProject = namedProjects.find((group) => group.projectKey === projectKey);
  const hasPreferredMachine = (group: (typeof namedProjects)[number]) =>
    preferredEnvironmentId !== null &&
    group.memberProjectRefs.some((ref) => ref.environmentId === preferredEnvironmentId);
  const projectChips = [
    ...(selectedProject ? [selectedProject] : []),
    ...namedProjects.filter(
      (group) =>
        group.projectKey !== projectKey &&
        (hasPreferredMachine(group) ||
          (preferredEnvironmentId === null && active.has(group.projectKey))),
    ),
  ];
  const shown = new Set(projectChips.map((group) => group.projectKey));
  const other = namedProjects.filter((group) => !shown.has(group.projectKey));
  return (
    <div className="flex min-w-0 items-start gap-2">
      <span className="shrink-0 pt-1 text-xs text-muted-foreground">{gt`Project`}</span>
      <div role="group" aria-label={gt`Project`} className="flex min-w-0 flex-wrap gap-1">
        {projectChips.map((group) => (
          <Button
            key={group.projectKey}
            variant={group.projectKey === projectKey ? "secondary" : "outline"}
            size="xs"
            className="min-w-0 max-w-full"
            aria-pressed={group.projectKey === projectKey}
            disabled={sending}
            onClick={() => onSelect(group.projectKey)}
          >
            <span className="truncate">{group.displayName}</span>
          </Button>
        ))}
        {other.length > 0 ? (
          <Menu>
            <MenuTrigger render={<Button size="xs" variant="outline" disabled={sending} />}>
              <T>Other projects</T>
              <ChevronDownIcon aria-hidden="true" />
            </MenuTrigger>
            <MenuPopup align="start">
              {other.map((group) => (
                <MenuItem key={group.projectKey} onClick={() => onSelect(group.projectKey)}>
                  {group.displayName}
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        ) : null}
        <Button
          variant={projectKey === null ? "secondary" : "outline"}
          size="xs"
          aria-pressed={projectKey === null}
          disabled={sending}
          onClick={() => onSelect(null)}
        >
          {gt`No project`}
        </Button>
      </div>
    </div>
  );
}

function QuickLaunchConflictWarning({
  project,
}: {
  project: NonNullable<ReturnType<typeof quickLaunchMachines>[number]["project"]>;
}) {
  const gt = useGT();
  const threads = useQuietThreadShells();
  const count = countQuickLaunchRootConflicts(project, threads);
  if (count === 0) return null;
  const warning = gt`${plural({ count }, { one: part`${{ count }} thread is already running in the main directory on this machine and may edit the same files.`, other: part`${{ count }} threads are already running in the main directory on this machine and may edit the same files.` })}`;
  return (
    <SharedTooltipTrigger
      label={warning}
      render={<p className="truncate text-xs text-muted-foreground">{warning}</p>}
    />
  );
}

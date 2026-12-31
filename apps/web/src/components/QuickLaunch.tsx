import { useAtomValue } from "@effect/atom-react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { isScratchProject } from "@t3tools/client-runtime/state/projects";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, useMessages, plural, part } from "gt-react";
import { CheckIcon, ChevronDownIcon, TriangleAlertIcon } from "lucide-react";
import { Fragment, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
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
  useEnvironmentMachines,
  useEnvironments,
  usePrimaryEnvironmentId,
  type EnvironmentPresentation,
} from "../state/environments";
import { machineResourceReadingsAtom } from "../state/machineStatus";
import { displayedMachineSample } from "../state/machineStatus.logic";
import { useEnvironmentsWithScope } from "../state/session";
import { buildThreadRouteParams } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import ChatView from "./ChatView";
import { LedMeter } from "./deck/LedMeter";
import { DeckStatusGlyph } from "./deck/statusLanguage";
import { EnvironmentMachineIcon } from "./EnvironmentMachineIcon";
import { MachinePercentage } from "./MachineStatusMetrics";
import { ProjectFavicon, type ProjectFaviconProject } from "./ProjectFavicon";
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

const CHOICE_CLASS =
  "relative flex min-w-0 max-w-full cursor-pointer items-center rounded-lg border border-border bg-card/40 text-xs text-muted-foreground outline-none transition-colors duration-100 hover:border-foreground/25 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-default disabled:opacity-50 disabled:hover:border-border aria-pressed:border-foreground/70 aria-pressed:bg-foreground/8 aria-pressed:text-foreground pointer-coarse:min-h-11";

function MachineMetrics({
  environmentId,
  runningCount,
}: {
  environmentId: EnvironmentId;
  runningCount: number;
}) {
  const gt = useGT();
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
  return (
    <span className="grid grid-cols-[auto_minmax(2.5rem,1fr)_4ch] items-center gap-x-1.5 gap-y-1 text-2xs leading-none tabular-nums">
      {(["cpu", "memory"] as const).map((metric) => {
        const value = metric === "cpu" ? cpu : memory;
        return (
          <Fragment key={metric}>
            <span className="text-muted-foreground">{metric === "cpu" ? gt`CPU` : gt`RAM`}</span>
            <LedMeter value={value} />
            <span className="text-end">
              <MachinePercentage value={value} />
            </span>
          </Fragment>
        );
      })}
      {runningCount > 0 ? (
        <span className="col-span-full inline-flex items-center gap-1 text-muted-foreground">
          <DeckStatusGlyph status="running" className="size-2.5" />
          {gt`Running ${{ count: runningCount }}`}
        </span>
      ) : null}
    </span>
  );
}

/** A machine as a small instrument, so the idle one is easy to pick. */
function MachineChoice({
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
  const kind = useEnvironmentMachines().get(machine.environmentId) ?? "server";
  return (
    <button
      type="button"
      disabled={sending || unavailable !== null}
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(CHOICE_CLASS, "w-full flex-col items-stretch gap-2 px-2.5 py-2 text-start")}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <EnvironmentMachineIcon kind={kind} aria-hidden className="size-4 shrink-0" />
        <span dir="auto" className="min-w-0 flex-1 truncate font-medium">
          {machine.label}
        </span>
        {selected ? <CheckIcon aria-hidden className="size-3.5 shrink-0" /> : null}
      </span>
      {unavailable === "offline" ? (
        <span className="text-2xs">
          <T>Offline</T>
        </span>
      ) : null}
      {unavailable === "unavailable" ? <span className="text-2xs">{gt`Unavailable`}</span> : null}
      {unavailable === null ? (
        <MachineMetrics environmentId={machine.environmentId} runningCount={runningCount} />
      ) : null}
    </button>
  );
}

function ProjectChoice({
  label,
  project,
  selected,
  sending,
  onSelect,
}: {
  label: string;
  project?: ProjectFaviconProject | undefined;
  selected: boolean;
  sending: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={selected}
      disabled={sending}
      onClick={onSelect}
      className={cn(CHOICE_CLASS, "h-7 gap-1.5 px-2.5 font-medium")}
    >
      {project ? <ProjectFavicon project={project} className="size-3.5" /> : null}
      <span className="truncate">{label}</span>
    </button>
  );
}

function LaunchField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-2xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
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
        <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/30 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 dark:bg-black/55" />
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
            className="mt-10 flex max-h-[calc(100%-2.5rem)] w-full max-w-[45rem] flex-col gap-3.5 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-popover p-4 text-popover-foreground shadow-2xl outline-none transition-[opacity,scale] duration-150 ease-out [--background:var(--popover)] data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0 motion-reduce:transition-none sm:mt-20 sm:max-h-[calc(100%-5rem)]"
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
              <LaunchField label={gt`Machine`}>
                <div
                  role="group"
                  aria-label={gt`Machine`}
                  className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] items-stretch gap-1.5"
                >
                  {machines.map(({ machine, unavailable }) => (
                    <MachineChoice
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
              </LaunchField>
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
    <LaunchField label={gt`Project`}>
      <div role="group" aria-label={gt`Project`} className="flex min-w-0 flex-wrap gap-1.5">
        {projectChips.map((group) => (
          <ProjectChoice
            key={group.projectKey}
            label={group.displayName}
            project={group.memberProjects[0]}
            selected={group.projectKey === projectKey}
            sending={sending}
            onSelect={() => onSelect(group.projectKey)}
          />
        ))}
        {other.length > 0 ? (
          <Menu>
            <MenuTrigger
              render={<Button size="compact" variant="ghost-muted" disabled={sending} />}
            >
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
        <ProjectChoice
          label={gt`No project`}
          selected={projectKey === null}
          sending={sending}
          onSelect={() => onSelect(null)}
        />
      </div>
    </LaunchField>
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
      render={
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-warning-foreground">
          <TriangleAlertIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="truncate">{warning}</span>
        </p>
      }
    />
  );
}

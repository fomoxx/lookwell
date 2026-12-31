import { AuthPreviewOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import type { AnyRouter } from "@tanstack/react-router";
import { msg, mSource, type M } from "gt-react";

import { stackedThreadToast, toastManager } from "~/components/ui/toast";
import { isPreviewAvailableFor } from "../browser/previewRuntime";
import { isCommandPaletteOpen, openCommandPalette } from "../commandPaletteBus";
import { dispatchCommandPalette, useCommandPaletteStore } from "../commandPaletteStore";
import { useComposerDraftStore } from "../composerDraftStore";
import { dispatchPreviewAction, type PreviewAction } from "../components/preview/previewActionBus";
import { toggleQueue } from "../components/projectOverviewNavigation";
import { isAppModalPage } from "../components/sidebar/mainAppLocation";
import { isMobileViewport } from "../components/ui/sidebar";
import { isBrowserSurfaceFocused, isPanelFindAvailable } from "../lib/previewFocus";
import { isTerminalFocused } from "../lib/terminalFocus";
import { isQuickLaunchOpen, openQuickLaunch } from "../quickLaunchBus";
import {
  createNewThreadHandler,
  readLastUsedProjectKey,
  resolveDefaultProjectRef,
} from "../hooks/useHandleNewThread";
import { createScratchProjectActions } from "../hooks/useScratchProject";
import { getClientSettings } from "../hooks/useSettings";
import { startNewThreadFromContext } from "../lib/chatThreadActions";
import { readNewThreadProjectRef } from "../lib/newThreadProject";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { isRightPanelOpen, selectActiveRightPanel, useRightPanelStore } from "../rightPanelStore";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readProjects, readThreadShell } from "../state/entities";
import {
  matchesOverviewShortcut,
  overviewKeybindingAtom,
  overviewShortcutConflicts,
} from "../state/overviewKeybindings";
import { defaultProjectFallbackReadyAtom } from "../state/projects";
import { readPagePanelRef } from "../state/pagePanel";
import { environmentPresentations } from "../state/presentation";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { primaryServerKeybindingsAtom, serverEnvironment } from "../state/server";
import { readEnvironmentScope } from "../state/session";
import { selectThreadTerminalUiState, useTerminalUiStateStore } from "../terminalUiStateStore";
import { useThreadSelectionStore } from "../threadSelectionStore";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { blockConfirmationShortcut, type CommandHandler, type CommandHandlers, registerCommands } from "./dispatcher";

const CHAT_ROUTE_ID = "/_chat";

/**
 * Chat and preview commands follow the foreground chat view. The Queue
 * command also works from modal pages such as Settings and Usage.
 */
export function installChatRouteCommands(router: AnyRouter, m: M = mSource): () => void {
  const handleNewThread = createNewThreadHandler(router);
  const scratch = createScratchProjectActions({
    environments: () =>
      [...appAtomRegistry.get(environmentPresentations.presentationsAtom)].map(
        ([environmentId, presentation]) => ({ ...presentation, environmentId }),
      ),
    primaryEnvironmentId: () => appAtomRegistry.get(primaryEnvironmentIdAtom),
    registry: appAtomRegistry,
    handleNewThread,
  });

  const readRouteTarget = () => resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  const readRouteThreadRef = () => {
    const target = readRouteTarget();
    return target?.kind === "server" ? target.threadRef : null;
  };
  const readRouteEnvironmentId = () => {
    const target = readRouteTarget();
    if (!target) return null;
    return target.kind === "server"
      ? target.threadRef.environmentId
      : (useComposerDraftStore.getState().getDraftSession(target.draftId)?.environmentId ?? null);
  };
  const readPreviewOpen = () => {
    const threadRef = readRouteThreadRef();
    // Store-only on purpose: the URL-aware arbitration lives in ChatView's
    // preview toggle, which the action bus reaches.
    return threadRef
      ? selectActiveRightPanel(useRightPanelStore.getState().byThreadKey, threadRef) === "preview"
      : false;
  };
  const readThreadContext = () => {
    const lastUsedProjectKey = readLastUsedProjectKey();
    const target = readRouteTarget();
    const drafts = useComposerDraftStore.getState();
    const activeThread = target?.kind === "server" ? readThreadShell(target.threadRef) : null;
    const activeDraftThread = target
      ? target.kind === "server"
        ? drafts.getDraftThread(target.threadRef)
        : drafts.getDraftSession(target.draftId)
      : null;
    return {
      activeDraftThread,
      activeThread: activeThread ?? undefined,
      defaultProjectRef: resolveDefaultProjectRef(
        readProjects(),
        useUiStateStore.getState().projectOrder,
        lastUsedProjectKey,
        appAtomRegistry.get(defaultProjectFallbackReadyAtom(lastUsedProjectKey)),
        selectProjectGroupingSettings(getClientSettings()),
      ),
      handleNewThread: (ref: ScopedProjectRef) => handleNewThread(readNewThreadProjectRef(ref)),
    };
  };
  const canOperatePreview = (environmentId: EnvironmentId) =>
    readEnvironmentScope(environmentId, AuthPreviewOperateScope);

  const claim = (event: KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const startNewLocal: CommandHandler = (event) => {
    claim(event);
    // With no current or open project, such as when every project is archived, pick one.
    void startNewThreadFromContext(readThreadContext()).then((started) => {
      if (!started) openCommandPalette({ open: "new-thread-in" });
    });
  };

  const previewCommand =
    (action: PreviewAction): CommandHandler =>
    (event) => {
      claim(event);
      const environmentId = readRouteEnvironmentId();
      if (environmentId && canOperatePreview(environmentId)) dispatchPreviewAction(action);
    };

  const inAppWorkspace = () =>
    router.state.matches.some((match) => match.routeId === CHAT_ROUTE_ID);
  const noLaunchOverlay = () => !isCommandPaletteOpen() && !isQuickLaunchOpen();
  const browserCommands: CommandHandlers = {
    "preview.refresh": previewCommand("refresh"),
    "preview.focusUrl": previewCommand("focus-url"),
    "preview.zoomIn": previewCommand("zoom-in"),
    "preview.zoomOut": previewCommand("zoom-out"),
    "preview.resetZoom": previewCommand("reset-zoom"),
  };
  const unregisterQuickLaunch = registerCommands(
    {
      "chat.new": (event) => {
        claim(event);
        openQuickLaunch();
      },
      "chat.newWithoutProject": (event) => {
        if (isMobileViewport()) return false;
        claim(event);
        openQuickLaunch({ projectKey: null });
      },
    },
    {
      when: () =>
        !useCommandPaletteStore.getState().open &&
        !isQuickLaunchOpen() &&
        (inAppWorkspace() || router.state.matches.some((match) => match.routeId === "/welcome")),
    },
  );
  const unregisterChat = registerCommands(
    {
      ...browserCommands,
      "chat.newLocal": startNewLocal,
      "chat.newWithoutProject": (event) => {
        if (!isMobileViewport()) return false;
        const { activeThread, activeDraftThread } = readThreadContext();
        const environmentId = scratch.scratchEnvironmentId(
          activeThread?.environmentId ?? activeDraftThread?.environmentId ?? null,
        );
        if (environmentId === null) return;
        claim(event);
        void scratch.startScratchThread(environmentId);
      },
      "preview.toggle": (event) => {
        claim(event);
        const threadRef = readRouteThreadRef();
        if (!threadRef || (!canOperatePreview(threadRef.environmentId) && !readPreviewOpen())) {
          return;
        }
        if (!isPreviewAvailableFor(threadRef.environmentId)) {
          toastManager.add(
            stackedThreadToast({
              type: "info",
              title: m(msg("Preview is desktop-only")),
              description: m(msg("Open T3 Code in the desktop app to use the in-app preview.")),
            }),
          );
          return;
        }
        dispatchPreviewAction("toggle-panel");
      },
      "preview.find": (event) => {
        claim(event);
        dispatchPreviewAction("find");
      },
    },
    {
      when: () =>
        inAppWorkspace() &&
        noLaunchOverlay() &&
        !router.state.matches.some((match) => isAppModalPage(match.pathname)),
      available: (command) => {
        if (command in browserCommands) return isBrowserSurfaceFocused();
        if (command !== "preview.find") return true;
        if (!isPanelFindAvailable()) return false;
        const environmentId = readRouteEnvironmentId();
        return environmentId !== null && canOperatePreview(environmentId);
      },
      context: () => {
        const threadRef = readRouteThreadRef();
        return {
          terminalOpen: threadRef
            ? selectThreadTerminalUiState(
                useTerminalUiStateStore.getState().terminalUiStateByThreadKey,
                threadRef,
              ).terminalOpen
            : false,
          rightPanelOpen: isRightPanelOpen(
            threadRef ?? readPagePanelRef(router.state.location.pathname),
          ),
          previewOpen: readPreviewOpen(),
          draftThreadRoute: readRouteTarget()?.kind === "draft",
        };
      },
      onKeyDown: (event) => {
        if (event.key !== "Escape") return false;
        const selection = useThreadSelectionStore.getState();
        if (selection.selectedThreadKeys.size === 0) return false;
        event.preventDefault();
        selection.clearSelection();
      },
    },
  );
  const unregisterOverview = registerCommands(
    {},
    {
      when: inAppWorkspace,
      capture: true,
      onKeyDown: (event) => {
        const binding = appAtomRegistry.get(overviewKeybindingAtom);
        const platform = navigator.platform;
        if (
          event.isComposing ||
          event.keyCode === 229 ||
          !binding.shortcut ||
          !matchesOverviewShortcut(event, binding, platform, isTerminalFocused())
        )
          return false;
        const environmentId = readRouteEnvironmentId();
        const projectKeybindings =
          environmentId === null
            ? undefined
            : appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId))?.keybindings;
        if (
          overviewShortcutConflicts(
            binding.shortcut,
            appAtomRegistry.get(primaryServerKeybindingsAtom),
            platform,
            projectKeybindings ? [projectKeybindings] : [],
          ).length > 0
        )
          return false;
        if (blockConfirmationShortcut(event)) return;
        claim(event);
        if (isCommandPaletteOpen()) dispatchCommandPalette({ _tag: "SetOpen", open: false });
        if (!event.repeat) void toggleQueue(router);
      },
    },
  );
  return () => {
    unregisterOverview();
    unregisterChat();
    unregisterQuickLaunch();
  };
}

// oxlint-disable t3code/no-mock-soup-in-tests -- these mocks predate the rule; the upstream allowlist does not know this fork's test files
import { RegistryContext } from "@effect/atom-react";
import { Navigate, useLocation } from "@tanstack/react-router";
import { minuteTick } from "@t3tools/client-runtime/clock";
import { asLaunchingThread } from "@t3tools/client-runtime/state/thread-inbox";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  EMPTY_ENVIRONMENT_THREAD_STATE,
  hiddenThreadKeys,
  NO_HIDDEN_THREADS,
} from "@t3tools/client-runtime/state/threads";
import { AuthDiagnosticsReadScope } from "@t3tools/contracts/auth";
import { EnvironmentId, NodeId, ProjectId, ProviderSessionId, RunId, RuntimeRequestId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ResourceTelemetryHistory } from "@t3tools/contracts/resourceTelemetry";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import type { ReactNode } from "react";
import { expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";
import { create } from "zustand";

import { act, render, type Screen } from "../../test/render";
import { useHandleNewThread } from "../hooks/useHandleNewThread";
import { useHostResources } from "../hooks/useHostResources";
import { useSidebarOverview } from "../hooks/useSidebarOverview";
import { useThreadActions } from "../hooks/useThreadActions";
import appCss from "../index.css?inline";
import { subscribeQuickLaunch } from "../quickLaunchBus";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../state/environments";
import {
  readHiddenThreadKeys,
  readThreadShell,
  readThreadShells,
  useAnyEnvironmentHiding,
  useHiddenThreadKeys,
  useProjects,
  useQuietThreadShell,
  useQuietThreadShells,
  useServerConfigs,
} from "../state/entities";
import { machineHeartbeatAtom, machineResourceHistory } from "../state/machineStatus";
import { machineTrendClock } from "../state/machineTrendClock";
import { readEnvironmentScope, useEnvironmentScope } from "../state/session";
import { useEnvironmentShellStatus } from "../state/shell";
import { threadFamilies, useEnvironmentThread } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { makeThreadFixture, makeThreadProjectionFixture } from "../test-fixtures";
import { isThreadHiddenByTagFilter, isThreadRoutePathname } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { AppSidebarLayout } from "./AppSidebarLayout";
import { OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY } from "./OverviewLauncher";
import { ProjectOverviewPage } from "./ProjectOverviewPage";
import { ProjectTabBar } from "./ProjectTabBar";
import { QueuePage } from "./QueuePage";
import { ThreadRouteView } from "./ThreadRouteView";
import {
  OVERVIEW_RECENT_THREADS_STORAGE_KEY,
  toggleQueue,
  useRememberOverviewThread,
} from "./projectOverviewNavigation";
import { SharedTooltipProvider } from "./ui/shared-tooltip";
import { SidebarInset } from "./ui/sidebar";
import { ToastProvider } from "./ui/toast";

// Exercise the production shell and tab bar with shell fixtures; opening a thread stands in for a chat subscription.
vi.mock(import("./Sidebar"), async () => {
  const { SidebarChromeFooter } = await import("./sidebar/SidebarChrome");
  const { SidebarDeckNav } = await import("./sidebar/SidebarDeckNav");
  const { SidebarContent } = await import("./ui/sidebar");
  return {
    default: () => (
      <>
        <SidebarDeckNav />
        <SidebarContent />
        <SidebarChromeFooter isElectron={false} />
      </>
    ),
  };
});
vi.mock("../state/environments", { spy: true });
vi.mock("../hooks/useHandleNewThread", { spy: true });
vi.mock("../hooks/useHostResources", { spy: true });
vi.mock("../hooks/useThreadActions", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("../state/machineStatus", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../state/shell", { spy: true });
vi.mock("../state/threads", { spy: true });
vi.mock("../state/use-orchestration-command", { spy: true });
vi.mock("./ChatView", () => ({ default: () => null }));

const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("remote");
const createdAt = "2026-12-05T04:48:00Z";

function project(id: string, environmentId = local) {
  return {
    id: ProjectId.make(id),
    title: id,
    workspaceRoot: `/repo/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt,
    updatedAt: createdAt,
    scripts: [],
    environmentId,
  };
}

function thread(owner: ReturnType<typeof project>, id: string, title: string, review = false) {
  return makeThreadFixture({
    id: ThreadId.make(id),
    title,
    projectId: owner.id,
    environmentId: owner.environmentId,
    runtime: null,
    ...(review
      ? {
          lastVisitedAt: "2026-12-05T04:40:00Z",
          latestRun: {
            runId: RunId.make(id),
            status: "completed",
            requestedAt: createdAt,
            startedAt: createdAt,
            completedAt: createdAt,
            assistantMessageId: null,
          },
        }
      : {}),
  });
}

function ChatFixture() {
  const overview = useSidebarOverview();
  const pathname = useLocation({ select: (location) => location.pathname });
  const ref =
    useQuietThreadShells()
      .map((thread) => scopeThreadRef(thread.environmentId, thread.id))
      .find((candidate) => isThreadRoutePathname(pathname, candidate)) ?? null;
  const hidden = ref !== null && isThreadHiddenByTagFilter(ref, readHiddenThreadKeys());
  useRememberOverviewThread(hidden ? null : ref);
  if (hidden) return <Navigate to="/" replace />;
  return (
    <SidebarInset className="h-svh min-h-0 md:h-dvh">
      <ProjectTabBar overview={overview} />
    </SidebarInset>
  );
}

function AppFixture({ chat = <ChatFixture /> }: { chat?: ReactNode }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const view =
    pathname === "/" ? <QueuePage /> : pathname === "/overview" ? <ProjectOverviewPage /> : chat;
  return (
    <ToastProvider>
      <SharedTooltipProvider>
        <AppSidebarLayout>{view}</AppSidebarLayout>
      </SharedTooltipProvider>
    </ToastProvider>
  );
}

/** The card the queue keys act on. */
function currentCard() {
  return document.querySelector<HTMLElement>("[data-queue-card][aria-current]")!;
}

function launcherButton(screen: Screen, name = "Queue") {
  return screen.getByRole("button", { name, exact: true });
}

function setup(projects: ReturnType<typeof project>[]) {
  vi.mocked(useEnvironmentThread).mockReturnValue(EMPTY_ENVIRONMENT_THREAD_STATE);
  const state = useUiStateStore.getState();
  const savedStorage = ["chat_thread_sidebar_open", OVERVIEW_RECENT_THREADS_STORAGE_KEY].map(
    (key) => [key, localStorage.getItem(key)] as const,
  );
  for (const [key] of savedStorage) localStorage.removeItem(key);
  useUiStateStore.setState({
    projectOrder: [],
    sidebarProjectScopeKeys: [],
    threadLastVisitedAtById: {},
  });
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  vi.mocked(readHiddenThreadKeys).mockReturnValue(NO_HIDDEN_THREADS);
  vi.mocked(readThreadShells).mockReturnValue([]);
  vi.mocked(readThreadShell).mockImplementation(
    (ref) =>
      readThreadShells().find(
        (thread) => thread.environmentId === ref.environmentId && thread.id === ref.threadId,
      ) ?? null,
  );
  vi.mocked(useProjects).mockReturnValue(projects);
  vi.mocked(useServerConfigs).mockReturnValue(new Map());
  vi.mocked(useThreadActions).mockReturnValue({ settleThread: vi.fn() } as never);
  vi.mocked(useConnectedEnvironmentIds).mockReturnValue([local]);
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId: local, label: "Studio" },
    { environmentId: remote, label: "Remote" },
  ]);
  vi.mocked(useEnvironmentScope).mockImplementation(
    (_environmentId, scope) => scope !== AuthDiagnosticsReadScope,
  );
  vi.mocked(useHostResources).mockImplementation((_environmentId, connected) => ({
    data: connected
      ? {
          sampledAt: 1_000,
          cpuUtilization: 0.27,
          cpuCount: 4,
          availableMemoryBytes: 24,
          totalMemoryBytes: 100,
        }
      : null,
    dataUpdatedAt: 1_000,
    error: null,
    failure: null,
    isPending: false,
    isSuccess: connected,
    refresh: vi.fn(),
  }));
  return {
    [Symbol.dispose]() {
      style.remove();
      useUiStateStore.setState(state);
      for (const [key, value] of savedStorage) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
      vi.resetAllMocks();
    },
  };
}

it("opens Queue from the floating launcher and keeps the queue across sidebar project tab changes", async () => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  const beta = project("beta", remote);
  using _fixture = setup([alpha, beta]);
  using _minute = vi.spyOn(minuteTick, "getSnapshot").mockReturnValue("2026-11-11T12:18");
  const running = asLaunchingThread(thread(beta, "running", "Remote processing"));
  const threads = [
    {
      ...thread(alpha, "older", "Older session"),
      lastVisitedAt: "2026-11-10T12:00:00.000Z",
    },
    {
      ...thread(beta, "request", "Remote request"),
      hasPendingUserInput: true,
      lastVisitedAt: "2026-11-11T12:00:00.000Z",
    },
    {
      ...running,
      runtime: {
        ...running.runtime!,
        status: "running" as const,
        activityStartedAt: "2026-11-11T12:00:00.000Z",
      },
    },
  ];
  vi.mocked(useQuietThreadShells).mockReturnValue(threads);
  vi.mocked(readThreadShells).mockReturnValue(threads);

  await using screen = await render(<AppFixture />, { router: "/remote/request" });
  await act(() => screen.router!.navigate({ href: "/local/older" }));
  const tabs = screen.getByRole("navigation", { name: "Project tabs" });
  const sidebar = screen.getByRole("navigation", { name: "Threads" });
  const launcher = launcherButton(screen, "Queue, 1 waiting");
  await expect.element(launcher).toBeVisible();
  const footer = screen.getByRole("contentinfo");
  await expect.element(footer).toBeVisible();
  await expect.element(footer.getByRole("button", { name: /Queue/ })).not.toBeInTheDocument();
  await expect.element(sidebar).toBeVisible();

  await launcher.click();
  await expect.element(launcher).not.toBeInTheDocument();
  expect(screen.router!.state.location.pathname).toBe("/");
  await expect.element(sidebar).toBeVisible();
  const remoteWork = screen
    .getByRole("listitem", { name: "beta: 1 waiting, 1 running" })
    .getByRole("link", { name: /^Remote processing/ });
  await expect.element(remoteWork).toBeVisible();

  const allTab = tabs.getByRole("button", { name: "All", exact: true });
  const alphaTab = tabs.getByRole("button", { name: "alpha" });
  await expect.element(allTab).toHaveAttribute("aria-pressed", "true");
  await alphaTab.click();
  await expect.element(alphaTab).toHaveAttribute("aria-pressed", "true");
  await expect.element(allTab).toHaveAttribute("aria-pressed", "false");
  expect(useUiStateStore.getState().sidebarProjectScopeKeys).toHaveLength(1);
  expect(screen.router!.state.location.pathname).toBe("/");
  await expect.element(screen.getByRole("heading", { name: "Queue", level: 1 })).toBeVisible();
  await expect.element(tabs.getByRole("button", { name: /^beta/ })).toBeVisible();
  await expect.element(remoteWork).toBeVisible();

  await allTab.click();
  await expect.element(allTab).toHaveAttribute("aria-pressed", "true");
  await expect.element(tabs.getByRole("button", { name: /^beta/ })).toBeVisible();
  await expect.element(remoteWork).toBeVisible();

  const sidebarToggle = screen.getByRole("button", { name: "Toggle main sidebar" });
  await sidebarToggle.click();
  await expect.element(sidebarToggle).toHaveAttribute("aria-pressed", "false");

  await act(() => toggleQueue(screen.router!));
  await expect.element(launcher).toBeVisible();
  expect(screen.router!.state.location.pathname).toBe("/local/older");
  await expect.element(sidebarToggle).toHaveAttribute("aria-pressed", "false");

  await alphaTab.click();
  await expect.element(alphaTab).toHaveAttribute("aria-pressed", "true");
  expect(screen.router!.state.location.pathname).toBe("/local/older");
  await sidebarToggle.click();
  await expect.element(sidebar).toBeVisible();
});

it.each(["launch", "removed"])("returns from Queue with a %s session", async (scenario) => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  const older = thread(alpha, "older", "Older session");
  const latest = {
    ...thread(alpha, "latest", "Latest visit"),
    lastVisitedAt: "2026-11-11T12:00:00.000Z",
  };
  vi.mocked(useQuietThreadShells).mockReturnValue([older, latest]);
  vi.mocked(readThreadShells).mockReturnValue([latest]);

  await using screen = await render(<AppFixture />, {
    router: scenario === "launch" ? "/" : "/local/older",
  });
  const launcher = launcherButton(screen);
  if (scenario === "removed") {
    await launcher.click();
    vi.mocked(readThreadShells).mockReturnValue([{ ...older, deletedAt: createdAt }, latest]);
  }
  await expect.element(launcher).not.toBeInTheDocument();
  await act(() => toggleQueue(screen.router!));
  await expect.element(launcher).toBeVisible();
  expect(screen.router!.state.location.pathname).toBe("/local/latest");
});

it("returns to the previously displayed session after a reload that omits its shell", async () => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  const older = {
    ...thread(alpha, "older", "Older settled session"),
    settledOverride: "settled" as const,
    lastVisitedAt: "2026-11-12T12:00:00.000Z",
  };
  const loaded = {
    ...thread(alpha, "loaded", "Loaded session"),
    lastVisitedAt: "2026-11-11T12:00:00.000Z",
  };
  vi.mocked(useQuietThreadShells).mockReturnValue([older, loaded]);
  vi.mocked(readThreadShells).mockReturnValue([older, loaded]);

  {
    await using screen = await render(<AppFixture />, { router: "/local/older" });
    await launcherButton(screen).click();
    await expect.element(screen.getByRole("heading", { name: "Queue" })).toBeVisible();
  }

  vi.mocked(useQuietThreadShells).mockReturnValue([loaded]);
  vi.mocked(readThreadShells).mockReturnValue([loaded]);
  await using screen = await render(<AppFixture />, { router: "/" });
  const launcher = launcherButton(screen);
  await act(() => toggleQueue(screen.router!));
  await expect.element(launcher).toBeVisible();
  expect(screen.router!.state.location.pathname).toBe("/local/older");
});

it("returns to Birch when the tag filter hides the more recently displayed Atlas", async () => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  const birch = thread(alpha, "birch", "Birch");
  const atlas = { ...thread(alpha, "atlas", "Atlas"), tags: ["hide-me"] };
  vi.mocked(useQuietThreadShells).mockReturnValue([atlas, birch]);
  vi.mocked(readThreadShells).mockReturnValue([atlas, birch]);

  await using screen = await render(<AppFixture />, { router: "/local/birch" });
  await act(() => screen.router!.navigate({ href: "/local/atlas" }));
  const launcher = launcherButton(screen);
  await launcher.click();
  await expect.element(launcher).not.toBeInTheDocument();

  vi.mocked(readHiddenThreadKeys).mockReturnValue(
    hiddenThreadKeys([
      {
        environmentId: local,
        hiddenTags: ["hide-me"],
        threads: [{ ...atlas.source, tags: atlas.tags }, birch.source],
      },
    ]),
  );
  await act(() => toggleQueue(screen.router!));
  await expect.element(launcher).toBeVisible();
  expect(screen.router!.state.location.pathname).toBe("/local/birch");
});

function ThreadFixture({ threads }: { threads: readonly ScopedThreadRef[] }) {
  const pathname = useLocation({ select: (location) => location.pathname });
  const threadRef = threads.find((ref) => isThreadRoutePathname(pathname, ref));
  return threadRef ? <ThreadRouteView target={{ kind: "server", threadRef }} /> : null;
}

it("forgets Atlas when its off-shell route is rejected and opens Birch on the next press", async () => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  const birch = thread(alpha, "birch", "Birch");
  const birchRef = scopeThreadRef(local, birch.id);
  const atlasRef = scopeThreadRef(local, ThreadId.make("atlas"));
  localStorage.setItem(OVERVIEW_RECENT_THREADS_STORAGE_KEY, JSON.stringify([atlasRef, birchRef]));

  const projection = makeThreadProjectionFixture();
  const atlasDetail = {
    ...EMPTY_ENVIRONMENT_THREAD_STATE,
    status: "live" as const,
    data: Option.some({
      ...projection,
      thread: {
        ...projection.thread,
        id: atlasRef.threadId,
        projectId: alpha.id,
        settledOverride: "settled" as const,
        tags: ["hide-me"],
      },
    }),
  };
  vi.mocked(useQuietThreadShells).mockReturnValue([birch]);
  vi.mocked(readThreadShells).mockReturnValue([birch]);
  vi.mocked(useQuietThreadShell).mockImplementation((ref) =>
    ref?.threadId === birch.id ? birch : null,
  );
  vi.mocked(useAnyEnvironmentHiding).mockReturnValue(true);
  vi.mocked(useHiddenThreadKeys).mockReturnValue(NO_HIDDEN_THREADS);
  vi.mocked(useEnvironmentShellStatus).mockReturnValue("live");
  vi.mocked(useEnvironmentThread).mockImplementation((_environmentId, id) =>
    id === atlasRef.threadId ? atlasDetail : EMPTY_ENVIRONMENT_THREAD_STATE,
  );
  using _family = vi.spyOn(threadFamilies, "mount").mockReturnValue(() => {});

  await using screen = await render(
    <AppFixture chat={<ThreadFixture threads={[atlasRef, birchRef]} />} />,
    { router: "/" },
  );
  await act(() => toggleQueue(screen.router!));
  await vi.waitFor(() => {
    expect(screen.router!.state.location.pathname).toBe("/");
    expect(JSON.parse(localStorage.getItem(OVERVIEW_RECENT_THREADS_STORAGE_KEY)!)).toEqual([
      birchRef,
    ]);
  });
  expect(screen.router!.state.location.state.__TSR_index).toBe(1);
  await act(() => toggleQueue(screen.router!));
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/local/birch"));
});

it("redirects to Queue when a filter hides a thread after a successful Queue return", async () => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  const atlas = thread(alpha, "atlas", "Atlas");
  const birch = thread(alpha, "birch", "Birch");
  const atlasRef = scopeThreadRef(local, atlas.id);
  const birchRef = scopeThreadRef(local, birch.id);
  const threads = [atlasRef, birchRef];
  localStorage.setItem(OVERVIEW_RECENT_THREADS_STORAGE_KEY, JSON.stringify(threads));
  vi.mocked(useQuietThreadShells).mockReturnValue([atlas, birch]);
  vi.mocked(readThreadShells).mockReturnValue([atlas, birch]);
  vi.mocked(useQuietThreadShell).mockImplementation((ref) =>
    ref?.threadId === atlas.id ? atlas : ref?.threadId === birch.id ? birch : null,
  );
  vi.mocked(useHiddenThreadKeys).mockReturnValue(NO_HIDDEN_THREADS);
  vi.mocked(useEnvironmentShellStatus).mockReturnValue("live");

  await using screen = await render(<AppFixture chat={<ThreadFixture threads={threads} />} />, {
    router: "/",
  });
  await act(() => toggleQueue(screen.router!));
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/local/atlas"));

  const hidden = hiddenThreadKeys([
    {
      environmentId: local,
      hiddenTags: ["hide-me"],
      threads: [{ ...atlas.source, tags: ["hide-me"] }, birch.source],
    },
  ]);
  vi.mocked(readHiddenThreadKeys).mockReturnValue(hidden);
  vi.mocked(useHiddenThreadKeys).mockReturnValue(hidden);
  await screen.rerender(<AppFixture chat={<ThreadFixture threads={threads} />} />);
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/"));
  expect(JSON.parse(localStorage.getItem(OVERVIEW_RECENT_THREADS_STORAGE_KEY)!)).toEqual([
    birchRef,
  ]);
});

it("keeps idle threads out and finds the same thread at the gate after a visit", async () => {
  await page.viewport(1280, 480);
  const projects = ["alpha", "beta", "gamma", "delta", "epsilon"].map((name) => project(name));
  using _fixture = setup(projects);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    thread(projects[0]!, "idle", "Idle thread"),
    ...projects.flatMap((owner) =>
      Array.from({ length: 3 }, (_, i) =>
        thread(owner, `${owner.title}-${i}`, `Review ${owner.title} ${i}`, true),
      ),
    ),
  ]);
  await using screen = await render(<AppFixture />, { router: "/" });
  const lines = screen.getByRole("listitem", { name: /3 waiting, 0 running/ });
  await expect.element(lines.first()).toBeVisible();
  expect(lines.elements()).toHaveLength(5);
  await expect.element(screen.getByText("Idle thread")).not.toBeInTheDocument();
  await userEvent.keyboard("jjjjjjjjjjjjjj");
  const title = currentCard().querySelector("h3")!.textContent!;
  expect(title).toMatch(/^Review epsilon/);
  await expect.element(screen.getByRole("heading", { name: title })).toBeInViewport();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(screen.router!.state.location.pathname).toMatch(/^\/local\/epsilon-\d$/),
  );
  await act(() => screen.router!.navigate({ href: "/" }));
  await expect.element(screen.getByRole("heading", { name: title })).toBeVisible();
  expect(currentCard().querySelector("h3")!.textContent).toBe(title);
});

it("drags the Queue launcher without toggling and remembers where it was dropped", async () => {
  await page.viewport(1280, 600);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  using _storage = {
    [Symbol.dispose]: () => localStorage.removeItem(OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY),
  };
  vi.mocked(useQuietThreadShells).mockReturnValue([thread(alpha, "active", "Active thread")]);

  await using screen = await render(<AppFixture />, { router: "/local/active" });
  const launcher = launcherButton(screen);
  await expect.element(launcher).toBeVisible();
  const before = launcher.element().getBoundingClientRect();
  await userEvent.dragAndDrop(launcher, screen.getByRole("navigation", { name: "Project tabs" }));

  expect(screen.router!.state.location.pathname).toBe("/local/active");
  const after = launcher.element().getBoundingClientRect();
  expect(after.top).toBeLessThan(before.top - 100);
  const stored = JSON.parse(localStorage.getItem(OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY)!);
  expect(stored.x).toBeCloseTo((after.left + after.width / 2) / innerWidth, 2);
  expect(stored.y).toBeCloseTo((after.top + after.height / 2) / innerHeight, 2);

  await launcher.click();
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/"));
  await expect.element(launcher).not.toBeInTheDocument();
  await act(() => screen.router!.history.back());
  await expect.element(launcher).toBeVisible();
  const restored = launcher.element().getBoundingClientRect();
  expect(restored.left + restored.width / 2).toBeCloseTo(stored.x * innerWidth);
  expect(restored.top + restored.height / 2).toBeCloseTo(stored.y * innerHeight);
});

it.each(["/local/active", "/issues"])("opens Queue from %s on narrow screens", async (path) => {
  await page.viewport(390, 700);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  vi.mocked(useQuietThreadShells).mockReturnValue([thread(alpha, "active", "Active thread")]);
  const handleNewThread = vi.fn(async () => undefined);
  vi.mocked(useHandleNewThread).mockReturnValue({
    activeDraftThread: null,
    activeThread: null,
    defaultProjectRef: { environmentId: local, projectId: alpha.id },
    defaultProjectFallbackReady: true,
    handleNewThread,
    routeDraftId: null,
    routeThreadRef: null,
  } as never);

  await using screen = await render(<AppFixture />, { router: path });
  await expect
    .element(screen.getByRole("button", { name: "Machine status: Studio" }))
    .not.toBeInTheDocument();
  const toggle = screen.getByRole("button", { name: "Toggle main sidebar" });
  await toggle.click();
  const sidebar = page.getByRole("navigation", { name: "Threads" });
  if (path === "/issues")
    await expect.element(sidebar.getByRole("button", { name: "Back" })).toBeVisible();
  await sidebar.getByRole("link", { name: "Queue", exact: true }).click();
  await expect.element(screen.getByRole("heading", { name: "Queue" })).toBeVisible();
  await expect.element(launcherButton(screen)).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "New thread", exact: true }).click();
  expect(handleNewThread).toHaveBeenCalledWith({ environmentId: local, projectId: alpha.id });
  expect(screen.router!.state.location.pathname).toBe("/");
  await toggle.click();
  await expect.element(sidebar.getByRole("link", { name: "Queue", exact: true })).toBeVisible();
});

it("keeps the panels on Overview and the projects on Queue, one sidebar link apart", async () => {
  await page.viewport(1280, 800);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  vi.mocked(useQuietThreadShells).mockReturnValue([thread(alpha, "done", "Finished task", true)]);
  await using screen = await render(<AppFixture />, { router: "/overview" });
  const sidebar = screen.getByRole("navigation", { name: "Threads" });
  const machines = screen.getByRole("region", { name: "Machines" });
  const throughput = screen.getByRole("heading", { name: /^Throughput/ });
  const waiting = screen.getByRole("listitem", { name: "alpha: 1 waiting, 0 running" });
  await expect.element(screen.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await expect.element(throughput).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "Active hours" })).toBeVisible();
  await expect
    .element(
      machines.getByRole("button", { name: /^Remote/ }).getByText("Offline", { exact: true }),
    )
    .toBeVisible();
  await expect.element(waiting).not.toBeInTheDocument();
  // No gate on screen, so its keys do nothing here.
  await userEvent.keyboard("1");
  expect(screen.router!.state.location.pathname).toBe("/overview");

  await sidebar.getByRole("link", { name: "Queue, 1 waiting" }).click();
  await expect.element(waiting).toBeVisible();
  await expect.element(machines).not.toBeInTheDocument();
  await expect.element(throughput).not.toBeInTheDocument();
  await sidebar.getByRole("link", { name: "Overview", exact: true }).click();
  await screen.getByRole("link", { name: /^Waiting for you/ }).click();
  await expect.element(waiting).toBeVisible();
  // A digit goes to that project; its thread is already the current one, so it opens.
  await userEvent.keyboard("1");
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/local/done"));
});

it("keeps opened completions in line until settled and carries the machine filter from Overview to Queue", async () => {
  await page.viewport(1280, 800);
  const alpha = project("alpha");
  const beta = project("beta", remote);
  using _fixture = setup([alpha, beta]);
  vi.mocked(useConnectedEnvironmentIds).mockReturnValue([local, remote]);
  vi.mocked(useServerConfigs).mockReturnValue(new Map([[local, {} as never]]));
  const completedUnread = thread(alpha, "done", "Finished task", true);
  const alphaBacklog = asLaunchingThread(thread(alpha, "backlog", "Alpha running"));
  const remoteWaiting = {
    ...thread(beta, "remote-wait", "Remote reply"),
    hasPendingUserInput: true,
  };
  const remoteRunning = asLaunchingThread(thread(beta, "remote-run", "Remote active"));
  const useThreads = create<{ threads: readonly EnvironmentThreadShell[] }>(() => ({
    threads: [completedUnread, alphaBacklog, remoteWaiting, remoteRunning],
  }));
  const settleThread = vi.fn(async (ref: ScopedThreadRef) => {
    useThreads.setState((state) => ({
      threads: state.threads.map((item) =>
        item.environmentId === ref.environmentId && item.id === ref.threadId
          ? { ...item, settledOverride: "settled" as const }
          : item,
      ),
    }));
    return { _tag: "Success" as const };
  });
  vi.mocked(useThreadActions).mockReturnValue({ settleThread } as never);
  vi.mocked(useQuietThreadShells).mockImplementation(() => useThreads((state) => state.threads));

  await using screen = await render(<AppFixture />);
  const alphaLine = screen.getByRole("listitem", { name: /^alpha/ });
  const betaLine = screen.getByRole("listitem", { name: /^beta/ });
  await expect.element(alphaLine.getByText("Completed")).toBeVisible();
  await expect.element(betaLine.getByText("Your reply needed")).toBeVisible();

  await act(() =>
    useThreads.setState({
      threads: [
        { ...completedUnread, lastVisitedAt: createdAt },
        alphaBacklog,
        remoteWaiting,
        remoteRunning,
      ],
    }),
  );
  await expect.element(alphaLine.getByText("Follow up", { exact: true }).first()).toBeVisible();
  await alphaLine.getByRole("button", { name: /^Settle/ }).click();
  expect(settleThread).toHaveBeenCalledWith({ environmentId: local, threadId: completedUnread.id });
  await expect.element(alphaLine.getByText("All clear")).toBeVisible();
  await vi.waitFor(() =>
    expect(currentCard().querySelector("h3")!.textContent).toBe("Remote reply"),
  );

  const remoteCard = screen
    .getByRole("region", { name: "Machines" })
    .getByRole("button", { name: /^Remote/ });
  await act(() => screen.router!.navigate({ href: "/overview" }));
  await remoteCard.click();
  await expect.element(remoteCard).toHaveAttribute("aria-pressed", "true");
  await act(() => screen.router!.navigate({ href: "/" }));
  await expect.element(betaLine).toBeVisible();
  await expect.element(alphaLine).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Clear machine filter: Remote" }).click();
  await expect.element(alphaLine).toBeVisible();
});

it("works the queue from the keyboard and finishes a project before the next one", async () => {
  await page.viewport(1280, 800);
  const alpha = project("alpha");
  const beta = project("beta");
  using _fixture = setup([alpha, beta]);
  vi.mocked(useServerConfigs).mockReturnValue(new Map([[local, {} as never]]));
  const useThreads = create<{ threads: readonly EnvironmentThreadShell[] }>(() => ({
    threads: [
      thread(alpha, "a1", "Alpha one", true),
      thread(alpha, "a2", "Alpha two", true),
      thread(beta, "b1", "Beta one", true),
    ],
  }));
  const leave = (change: Partial<EnvironmentThreadShell>) =>
    vi.fn(async (ref: ScopedThreadRef, _until?: string) => {
      useThreads.setState(({ threads }) => ({
        threads: threads.map((item) => (item.id === ref.threadId ? { ...item, ...change } : item)),
      }));
      return { _tag: "Success" as const };
    });
  const settleThread = leave({ settledOverride: "settled" });
  const snoozeThread = leave({
    snoozedAt: "2099-01-01T00:00:00.000Z",
    snoozedUntil: "2099-01-02T00:00:00.000Z",
  });
  vi.mocked(useThreadActions).mockReturnValue({ settleThread, snoozeThread } as never);
  vi.mocked(useQuietThreadShells).mockImplementation(() => useThreads((state) => state.threads));

  await using screen = await render(<AppFixture />);
  const alphaLine = screen.getByRole("listitem", { name: /^alpha/ });
  await expect.element(alphaLine).toBeVisible();
  const title = () => currentCard().querySelector("h3")!.textContent;
  const first = title();
  await userEvent.keyboard("j");
  const second = title();
  expect([first, second].toSorted()).toEqual(["Alpha one", "Alpha two"]);
  await userEvent.keyboard("j");
  expect(title()).toBe("Beta one");

  // From the last thread of a project, the ones still standing before it come first.
  await userEvent.keyboard("k");
  await userEvent.keyboard("e");
  await vi.waitFor(() => expect(title()).toBe(first));
  await userEvent.keyboard("s");
  await expect.element(page.getByRole("menu")).toBeVisible();
  await userEvent.keyboard("1");
  await vi.waitFor(() => expect(snoozeThread).toHaveBeenCalledTimes(1));
  expect(snoozeThread.mock.calls[0]![1]).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  await vi.waitFor(() => expect(title()).toBe("Beta one"));
  await userEvent.keyboard("e");
  await vi.waitFor(() => expect(currentCard()).toBeNull());
  expect(settleThread).toHaveBeenCalledTimes(2);
  expect(screen.router!.state.location.pathname).toBe("/");
});

it("answers an approval by key, but not one that just replaced another thread", async () => {
  await page.viewport(1280, 800);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  vi.mocked(useServerConfigs).mockReturnValue(new Map([[local, {} as never]]));
  vi.mocked(readEnvironmentScope).mockReturnValue(true);
  const asking = { ...thread(alpha, "asking", "Run the migration"), hasPendingApprovals: true };
  vi.mocked(useQuietThreadShells).mockReturnValue([asking]);
  const respond = vi.fn(async () => AsyncResult.success(undefined));
  vi.mocked(useOrchestrationCommand).mockReturnValue(respond as never);
  const requestId = RuntimeRequestId.make("migrate");
  const projection = makeThreadProjectionFixture();
  vi.mocked(useEnvironmentThread).mockReturnValue({
    ...EMPTY_ENVIRONMENT_THREAD_STATE,
    status: "live",
    data: Option.some({
      ...projection,
      thread: { ...projection.thread, id: asking.id },
      runtimeRequests: [
        {
          id: requestId,
          nodeId: NodeId.make("node"),
          providerTurnId: null,
          nativeRequestRef: null,
          kind: "command",
          status: "pending",
          responseCapability: { type: "live", providerSessionId: ProviderSessionId.make("s") },
          createdAt: DateTime.makeUnsafe(createdAt),
          resolvedAt: null,
        },
      ],
    }),
  });
  await using screen = await render(<AppFixture />);
  await expect.element(screen.getByRole("button", { name: "Approve" })).toBeVisible();
  using now = vi.spyOn(performance, "now");
  const shownAt = Number(document.querySelector<HTMLElement>("[data-shown-at]")!.dataset.shownAt);
  now.mockReturnValue(shownAt + 100);
  await userEvent.keyboard("y");
  expect(respond).not.toHaveBeenCalled();
  now.mockReturnValue(shownAt + 1_000);
  await userEvent.keyboard("y");
  expect(respond).toHaveBeenCalledExactlyOnceWith({
    environmentId: local,
    input: { threadId: asking.id, requestId, decision: "accept" },
  });
});

it("opens a thread from its card, from further down the line and while it works", async () => {
  await page.viewport(1280, 800);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  vi.mocked(useServerConfigs).mockReturnValue(new Map([[local, {} as never]]));
  vi.mocked(useQuietThreadShells).mockReturnValue([
    thread(alpha, "one", "Task one", true),
    thread(alpha, "two", "Task two", true),
    asLaunchingThread(thread(alpha, "running", "Still working")),
  ]);
  await using screen = await render(<AppFixture />);
  const line = screen.getByRole("listitem", { name: "alpha: 2 waiting, 1 running" });
  await expect.element(line).toBeVisible();
  const opens = async (press: () => Promise<void>) => {
    await press();
    await vi.waitFor(() => expect(screen.router!.state.location.pathname).not.toBe("/"));
    const { pathname } = screen.router!.state.location;
    await act(() => screen.router!.navigate({ href: "/" }));
    await expect.element(line).toBeVisible();
    return pathname;
  };
  const front = currentCard().querySelector("h3")!.textContent!;
  const behind = front === "Task one" ? "Task two" : "Task one";
  const pathOf = (title: string) => title.replace("Task ", "/local/");
  // The card's empty space, away from the title.
  const box = page.elementLocator(currentCard());
  expect(await opens(() => box.click({ position: { x: 6, y: 6 } }))).toBe(pathOf(front));
  expect(await opens(() => line.getByRole("link", { name: behind }).click())).toBe(pathOf(behind));
  // Back from there, the keys act on it, ready to settle it.
  await vi.waitFor(() => expect(currentCard().querySelector("h3")!.textContent).toBe(behind));
  expect(
    await opens(() =>
      line
        .getByRole("link", { name: /^Still working/ })
        .first()
        .click(),
    ),
  ).toBe("/local/running");
});

it("reserves space for the machine bar across Queue and chat and opens the dashboard by pointer or keyboard", async () => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  vi.mocked(useQuietThreadShells).mockReturnValue([
    { ...thread(alpha, "waiting", "Review plan"), hasPendingApprovals: true },
  ]);
  await using screen = await render(<AppFixture />, { router: "/" });
  const studioStatus = screen.getByRole("button", { name: "Machine status: Studio" });
  const remoteStatus = screen.getByRole("button", { name: "Machine status: Remote" });
  const tabs = screen.getByRole("navigation", { name: "Project tabs" });
  const launcher = launcherButton(screen, "Queue, 1 waiting");
  const dashboard = page.getByRole("dialog", { name: "Machines" });

  await expect.element(launcher).not.toBeInTheDocument();
  await expect.element(studioStatus).toBeVisible();
  await expect.element(remoteStatus).toBeVisible();
  expect(studioStatus.element().closest("footer")).toBe(remoteStatus.element().closest("footer"));
  await expect.element(remoteStatus.getByText("Offline", { exact: true })).toBeVisible();
  await studioStatus.click();
  await expect.element(dashboard.getByRole("row", { name: /Remote Offline/ })).toBeVisible();
  await expect
    .element(
      dashboard
        .getByRole("row", { name: /Studio Online/ })
        .getByRole("cell", { name: "Running 0 · Waiting for you 1" }),
    )
    .toBeVisible();
  expect(dashboard.element().getBoundingClientRect().bottom).toBeLessThan(
    studioStatus.element().getBoundingClientRect().top,
  );
  await dashboard.getByRole("button", { name: "View threads on Studio" }).click();
  await expect.element(dashboard).not.toBeInTheDocument();
  await expect.element(studioStatus).toHaveAttribute("aria-pressed", "true");

  const open = vi.fn();
  using _launch = { [Symbol.dispose]: subscribeQuickLaunch(open) };
  await studioStatus.click();
  await dashboard.getByRole("button", { name: "New thread on Studio" }).click();
  expect(open).toHaveBeenCalledWith({ environmentId: local });
  await expect.element(dashboard).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Clear machine filter: Studio" }).click();

  await screen.getByRole("link", { name: "Review plan" }).click();
  await expect.element(studioStatus).toBeVisible();
  await expect.element(launcher).toBeVisible();
  const alphaTab = tabs.getByRole("button", { name: "alpha, 1 waiting" });
  await expect.element(alphaTab).toHaveAttribute("aria-pressed", "false");
  await alphaTab.click();
  await expect.element(alphaTab).toHaveAttribute("aria-pressed", "true");
  expect(screen.router!.state.location.pathname).toBe("/local/waiting");

  studioStatus.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(dashboard).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(dashboard).not.toBeInTheDocument();

  const sidebar = screen.getByRole("navigation", { name: "Threads" });
  const settings = sidebar.getByRole("button", { name: "Settings" });
  await expect.element(settings).toBeVisible();
  const statusTop = studioStatus.element().getBoundingClientRect().top;
  expect(sidebar.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(statusTop);
  await launcher.click();
  await expect.element(launcher).not.toBeInTheDocument();
  expect(
    screen.getByRole("region", { name: "Queue" }).element().getBoundingClientRect().bottom,
  ).toBeLessThanOrEqual(statusTop);
  await settings.click();
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/settings"));
  await expect.element(studioStatus).not.toBeInTheDocument();

  await act(() => screen.router!.navigate({ href: "/draft/test-draft" }));
  await expect.element(studioStatus).toBeVisible();
  await page.viewport(600, 480);
  await expect.element(studioStatus).not.toBeInTheDocument();
});

it.each([768, 1920])("keeps the dashboard and heartbeats inside a %dpx viewport", async (width) => {
  await page.viewport(width, 480);
  using _fixture = setup([]);
  vi.mocked(useQuietThreadShells).mockReturnValue([]);
  await using screen = await render(<AppFixture />);
  await screen.getByRole("button", { name: "Machine status: Studio" }).click();
  const dashboard = page.getByRole("dialog", { name: "Machines" });
  await expect.element(dashboard).toBeVisible();
  await vi.waitFor(() => {
    const popup = dashboard.element();
    const positioner = popup.closest<HTMLElement>('[data-slot="popover-positioner"]');
    expect(popup.getBoundingClientRect().width).toBeCloseTo(
      positioner!.getBoundingClientRect().width,
    );
    const right = popup.getBoundingClientRect().right;
    expect(right).toBeLessThanOrEqual(width);
    const heartbeats = dashboard.getByRole("img", { name: /min without data/ }).elements();
    expect(heartbeats).toHaveLength(2);
    for (const heartbeat of heartbeats) {
      const heartbeatRight = heartbeat.getBoundingClientRect().right;
      expect(heartbeatRight).toBeLessThanOrEqual(width);
      expect(heartbeatRight).toBeLessThanOrEqual(right);
    }
  });
});

it.each(["settings", "narrow viewport"])(
  "pauses heartbeats while hidden by %s and still observes disconnects",
  async (hiddenBy) => {
    await page.viewport(1280, 480);
    using _fixture = setup([]);
    vi.mocked(useQuietThreadShells).mockReturnValue([]);
    const useConnected = create<readonly EnvironmentId[]>(() => [local]);
    vi.mocked(useConnectedEnvironmentIds).mockImplementation(useConnected);
    const registry = AtomRegistry.make();
    using _registry = { [Symbol.dispose]: () => registry.dispose() };
    const listeners = new Set<() => void>();
    using _minute = vi.spyOn(minuteTick, "subscribe").mockImplementation((listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    });
    using now = vi.spyOn(Date, "now").mockReturnValue(60_000);
    const tick = (at: number) =>
      act(() => {
        now.mockReturnValue(at);
        for (const listener of listeners) listener();
      });

    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <AppFixture />
      </RegistryContext.Provider>,
    );
    const status = screen.getByRole("button", { name: "Machine status: Studio" });
    const heartbeat = machineHeartbeatAtom(local);
    await expect.element(status).toBeVisible();
    const original = registry.get(heartbeat)!;
    expect(original.states.at(-1)).toBe("online");

    if (hiddenBy === "settings") {
      await act(() => screen.router!.navigate({ href: "/settings/general" }));
    } else {
      await page.viewport(767, 480);
    }
    await expect.element(status).not.toBeInTheDocument();

    await tick(120_000);
    expect(registry.get(heartbeat)).toBe(original);
    now.mockReturnValue(135_000);
    await act(() => useConnected.setState([], true));
    const disconnected = registry.get(heartbeat);
    expect(disconnected).toMatchObject({ connected: false, connectionObservedAt: 135_000 });
    expect(disconnected?.states).toBe(original.states);
    await tick(315_000);
    expect(registry.get(heartbeat)).toBe(disconnected);

    if (hiddenBy === "settings") {
      await act(() => screen.router!.navigate({ href: "/" }));
    } else {
      await page.viewport(1280, 480);
    }
    await expect.element(status.getByText("Offline 3 min", { exact: true })).toBeVisible();
    expect(registry.get(heartbeat)?.states.slice(-5)).toEqual([
      "online",
      null,
      null,
      null,
      "offline",
    ]);
  },
);

it("uses the same breakpoint for machine status, subscriptions, and layout at a larger default font size", async () => {
  await page.viewport(800, 480);
  const defaultFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  await using _font = { [Symbol.asyncDispose]: () => commands.setDefaultFontSize(defaultFontSize) };
  await commands.setDefaultFontSize(18);
  using _fixture = setup([]);
  vi.mocked(useQuietThreadShells).mockReturnValue([]);
  const registry = AtomRegistry.make();
  using _registry = { [Symbol.dispose]: () => registry.dispose() };
  const minuteListeners = new Set<() => void>();
  using _minute = vi.spyOn(minuteTick, "subscribe").mockImplementation((listener) => {
    minuteListeners.add(listener);
    return () => minuteListeners.delete(listener);
  });
  using trend = vi.spyOn(machineTrendClock, "subscribe");
  using now = vi.spyOn(Date, "now").mockReturnValue(60_000);

  await using screen = await render(
    <RegistryContext.Provider value={registry}>
      <AppFixture />
    </RegistryContext.Provider>,
  );
  const status = screen.getByRole("button", { name: "Machine status: Studio" });
  const wrapper = screen.container.querySelector('[data-slot="sidebar-wrapper"]')!;
  const reservedHeight = () =>
    getComputedStyle(wrapper).getPropertyValue("--app-status-bar-height");
  const heartbeat = machineHeartbeatAtom(local);
  const tick = (at: number) =>
    act(() => {
      now.mockReturnValue(at);
      for (const listener of minuteListeners) listener();
    });
  expect(getComputedStyle(document.documentElement).fontSize).toBe("18px");
  expect(matchMedia("(min-width: 48rem)").matches).toBe(false);
  const initialHeartbeat = registry.get(heartbeat);
  await tick(120_000);
  expect(registry.get(heartbeat)).toBe(initialHeartbeat);
  expect(initialHeartbeat?.states.at(-1)).toBeNull();
  expect(screen.container.querySelector("[data-machine-status-bar]")).toBeNull();
  expect(reservedHeight()).toBe("0px");
  expect(useHostResources).not.toHaveBeenCalled();
  expect(trend).not.toHaveBeenCalled();

  await page.viewport(1280, 480);
  await expect.element(status).toBeVisible();
  expect(reservedHeight()).toBe("24px");
  expect(useHostResources).toHaveBeenCalledWith(local, true);
  expect(trend).toHaveBeenCalled();
  await tick(180_000);
  expect(registry.get(heartbeat)?.states.slice(-3)).toEqual([null, "online", "online"]);
});

it("shows the same online readings in both views after a host resource read fails", async () => {
  await page.viewport(1280, 480);
  using _fixture = setup([]);
  vi.mocked(useQuietThreadShells).mockReturnValue([]);
  using _clock = vi.spyOn(machineTrendClock, "getSnapshot").mockReturnValue(20_000);
  const useReadFailed = create(() => false);
  const read = vi.mocked(useHostResources).getMockImplementation()!;
  vi.mocked(useHostResources).mockImplementation((environmentId, connected) => {
    const failed = useReadFailed();
    const query = read(environmentId, connected);
    return {
      ...query,
      data: query.data ? { ...query.data, sampledAt: 20_000, availableMemoryBytes: 10 } : null,
      dataUpdatedAt: 20_000,
      error: failed ? "Read failed" : null,
      isSuccess: connected && !failed,
    };
  });

  await using screen = await render(<AppFixture />, { router: "/overview" });
  const status = screen.getByRole("button", { name: "Machine status: Studio" });
  const chartMachine = screen
    .getByRole("region", { name: "Machines" })
    .getByRole("button", { name: /^Studio/ });
  await expect.element(chartMachine.getByText("27%", { exact: true })).toBeVisible();
  await expect.element(chartMachine.getByText("90%", { exact: true })).toBeVisible();
  await status.click();
  const studio = page
    .getByRole("dialog", { name: "Machines" })
    .getByRole("row", { name: /Studio Online/ });
  await expect.element(status.getByText("27%", { exact: true })).toBeVisible();
  await expect
    .element(status.getByText("90%", { exact: true }))
    .toHaveClass("text-warning-foreground");
  expect(status.element().querySelector("svg .text-warning-foreground")).toBeNull();
  await expect.element(studio.getByText("27%", { exact: true })).toBeVisible();

  await act(() => useReadFailed.setState(true));
  await vi.waitFor(() => {
    expect(status.getByRole("img", { name: "Unavailable" }).elements()).toHaveLength(2);
    expect(studio.getByRole("img", { name: "Unavailable" }).elements()).toHaveLength(2);
    expect(chartMachine.getByRole("img", { name: "Unavailable" }).elements()).toHaveLength(2);
  });
});

it("shows the T3 CPU window and the empty result only for machines with diagnostics access", async () => {
  await page.viewport(1280, 480);
  using _fixture = setup([]);
  const denied = EnvironmentId.make("denied");
  vi.mocked(useQuietThreadShells).mockReturnValue([]);
  vi.mocked(useConnectedEnvironmentIds).mockReturnValue([local, remote, denied]);
  vi.mocked(useEnvironmentIdentities).mockReturnValue([
    { environmentId: local, label: "Studio" },
    { environmentId: remote, label: "Remote" },
    { environmentId: denied, label: "Guest" },
  ]);
  vi.mocked(useEnvironmentScope).mockImplementation(
    (environmentId, scope) => scope !== AuthDiagnosticsReadScope || environmentId !== denied,
  );
  const readAt = DateTime.makeUnsafe(3_600_000);
  const source = {
    status: "healthy" as const,
    lastSampleAt: Option.some(readAt),
    lastError: Option.none(),
  };
  const history: ResourceTelemetryHistory = {
    readAt,
    windowMs: 3_600_000,
    bucketMs: 3_600_000,
    sampleIntervalMs: 10_000,
    retainedSampleCount: 0,
    buckets: [],
    topProcesses: [],
    health: {
      native: source,
      desktop: source,
      sidecarVersion: Option.none(),
      sidecarPid: Option.none(),
      restartCount: 0,
      collectionDurationMicros: 0,
      scannedProcessCount: 0,
      retainedProcessCount: 0,
      inaccessibleProcessCount: 0,
    },
  };
  const empty = Atom.make(AsyncResult.success(history));
  const populated = Atom.make(
    AsyncResult.success({
      ...history,
      retainedSampleCount: 1,
      buckets: [
        {
          startedAt: DateTime.makeUnsafe(0),
          endedAt: readAt,
          avgCpuPercent: 22,
          maxCpuPercent: 61,
          maxRssBytes: 10,
          ioReadBytes: 0,
          ioWriteBytes: 0,
          maxProcessCount: 1,
        },
      ],
    } satisfies ResourceTelemetryHistory),
  );
  vi.mocked(machineResourceHistory).mockImplementation(({ environmentId }) =>
    environmentId === local ? populated : empty,
  );

  await using screen = await render(<AppFixture />);
  expect(machineResourceHistory).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Machine status: Studio" }).click();
  const dashboard = page.getByRole("dialog", { name: "Machines" });
  await expect
    .element(dashboard.getByText("T3 CPU · Last hour · average 22% · peak 61%"))
    .toBeVisible();
  await expect.element(dashboard.getByText("T3 CPU · No data")).toBeVisible();
  await expect
    .element(dashboard.getByRole("row", { name: /Guest Online/ }).getByText(/T3 CPU/))
    .not.toBeInTheDocument();
});

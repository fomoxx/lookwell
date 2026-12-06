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
import {
  AuthDiagnosticsReadScope,
  EnvironmentId,
  ProjectId,
  RunId,
  ThreadId,
  type ResourceTelemetryHistory,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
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
import { useEnvironmentScope } from "../state/session";
import { useEnvironmentShellStatus } from "../state/shell";
import { threadFamilies, useEnvironmentThread } from "../state/threads";
import { makeThreadFixture, makeThreadProjectionFixture } from "../test-fixtures";
import { isThreadHiddenByTagFilter, isThreadRoutePathname } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { AppSidebarLayout } from "./AppSidebarLayout";
import { OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY } from "./OverviewLauncher";
import { ProjectOverviewPage } from "./ProjectOverviewPage";
import { ProjectTabBar } from "./ProjectTabBar";
import { ThreadRouteView } from "./ThreadRouteView";
import {
  OVERVIEW_RECENT_THREADS_STORAGE_KEY,
  useRememberOverviewThread,
} from "./projectOverviewNavigation";
import { SharedTooltipProvider } from "./ui/shared-tooltip";
import { SidebarInset } from "./ui/sidebar";
import { ToastProvider } from "./ui/toast";

// Exercise the production shell and tab bar with shell fixtures; opening a thread stands in for a chat subscription.
vi.mock(import("./Sidebar"), async () => {
  const { SidebarChromeFooter } = await import("./sidebar/SidebarChrome");
  const { SidebarContent } = await import("./ui/sidebar");
  return {
    default: () => (
      <>
        <SidebarContent />
        <SidebarChromeFooter />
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
  const onOverview = useLocation({ select: (location) => location.pathname === "/" });
  return (
    <ToastProvider>
      <SharedTooltipProvider>
        <AppSidebarLayout>{onOverview ? <ProjectOverviewPage /> : chat}</AppSidebarLayout>
      </SharedTooltipProvider>
    </ToastProvider>
  );
}

function overviewButton(screen: Screen, name = "Overview") {
  return screen.getByRole("button", { name, exact: true });
}

function setup(projects: ReturnType<typeof project>[]) {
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

it("toggles Overview from the floating launcher and filters both Overview and Sidebar with project tabs", async () => {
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
  const overview = overviewButton(screen, "Overview, 1 waiting");
  await expect.element(overview).toHaveAttribute("aria-pressed", "false");
  const footer = screen.getByRole("contentinfo");
  await expect.element(footer).toBeVisible();
  await expect.element(footer.getByRole("button", { name: /Overview/ })).not.toBeInTheDocument();
  await expect.element(sidebar).toBeVisible();

  await overview.click();
  await expect.element(overview).toHaveAttribute("aria-pressed", "true");
  expect(screen.router!.state.location.pathname).toBe("/");
  await expect.element(sidebar).toBeVisible();
  const activeWork = screen.getByRole("region", { name: "In progress" });
  const remoteWork = activeWork.getByRole("link", {
    name: /Remote processing.*Running for 18m.*Offline/,
  });
  await expect.element(remoteWork).toBeVisible();
  expect(screen.getByRole("link", { name: /Remote processing/ }).elements()).toHaveLength(1);

  const allTab = tabs.getByRole("button", { name: "All", exact: true });
  const alphaTab = tabs.getByRole("button", { name: "alpha" });
  await expect.element(allTab).toHaveAttribute("aria-pressed", "true");
  await alphaTab.click();
  await expect.element(alphaTab).toHaveAttribute("aria-pressed", "true");
  await expect.element(allTab).toHaveAttribute("aria-pressed", "false");
  expect(useUiStateStore.getState().sidebarProjectScopeKeys).toHaveLength(1);
  expect(screen.router!.state.location.pathname).toBe("/");
  await expect.element(screen.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await expect.element(screen.getByRole("heading", { name: "beta" })).toBeVisible();
  await expect.element(remoteWork).toBeVisible();

  await allTab.click();
  await expect.element(allTab).toHaveAttribute("aria-pressed", "true");
  await expect.element(screen.getByRole("heading", { name: "beta" })).toBeVisible();
  await expect.element(remoteWork).toBeVisible();

  const sidebarToggle = screen.getByRole("button", { name: "Toggle main sidebar" });
  await sidebarToggle.click();
  await expect.element(sidebarToggle).toHaveAttribute("aria-pressed", "false");

  await overview.click();
  await expect.element(overview).toHaveAttribute("aria-pressed", "false");
  expect(screen.router!.state.location.pathname).toBe("/local/older");
  await expect.element(sidebarToggle).toHaveAttribute("aria-pressed", "false");

  await alphaTab.click();
  await expect.element(alphaTab).toHaveAttribute("aria-pressed", "true");
  expect(screen.router!.state.location.pathname).toBe("/local/older");
  await sidebarToggle.click();
  await expect.element(sidebar).toBeVisible();
});

it.each(["launch", "removed"])("returns from Overview with a %s session", async (scenario) => {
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
  const overview = overviewButton(screen);
  if (scenario === "removed") {
    await overview.click();
    vi.mocked(readThreadShells).mockReturnValue([{ ...older, deletedAt: createdAt }, latest]);
  }
  await expect.element(overview).toHaveAttribute("aria-pressed", "true");
  await overview.click();
  await expect.element(overview).toHaveAttribute("aria-pressed", "false");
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
    await overviewButton(screen).click();
    await expect.element(screen.getByRole("heading", { name: "Overview" })).toBeVisible();
  }

  vi.mocked(useQuietThreadShells).mockReturnValue([loaded]);
  vi.mocked(readThreadShells).mockReturnValue([loaded]);
  await using screen = await render(<AppFixture />, { router: "/" });
  const overview = overviewButton(screen);
  await overview.click();
  await expect.element(overview).toHaveAttribute("aria-pressed", "false");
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
  const overview = overviewButton(screen);
  await overview.click();
  await expect.element(overview).toHaveAttribute("aria-pressed", "true");

  vi.mocked(readHiddenThreadKeys).mockReturnValue(
    hiddenThreadKeys([
      {
        environmentId: local,
        hiddenTags: ["hide-me"],
        threads: [{ ...atlas.source, tags: atlas.tags }, birch.source],
      },
    ]),
  );
  await overview.click();
  await expect.element(overview).toHaveAttribute("aria-pressed", "false");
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
  const overview = overviewButton(screen);
  await overview.click();
  await vi.waitFor(() => {
    expect(screen.router!.state.location.pathname).toBe("/");
    expect(JSON.parse(localStorage.getItem(OVERVIEW_RECENT_THREADS_STORAGE_KEY)!)).toEqual([
      birchRef,
    ]);
  });
  expect(screen.router!.state.location.state.__TSR_index).toBe(1);
  await overview.click();
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe("/local/birch"));
});

it("redirects to Overview when a filter hides a thread after a successful Overview return", async () => {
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
  await overviewButton(screen).click();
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

it("collapses project rows, expands to all sessions, and restores Overview scroll after opening a thread by keyboard", async () => {
  await page.viewport(1280, 480);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  vi.mocked(useQuietThreadShells).mockReturnValue(
    Array.from({ length: 24 }, (_, i) => thread(alpha, `idle-${i}`, `Idle thread ${i}`)),
  );
  await using screen = await render(<AppFixture />, { router: "/" });
  const overview = overviewButton(screen);
  const heading = screen.getByRole("heading", { name: "Overview" });
  await expect.element(heading).toBeVisible();
  await expect.element(screen.getByText("No threads running")).toBeVisible();
  await overview.click();
  expect(screen.router!.state.location.pathname).toBe("/");

  expect(screen.getByRole("link", { name: /Idle thread/ }).elements()).toHaveLength(0);
  await screen.getByRole("button", { name: "View all 24 threads" }).click();
  await expect.element(screen.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Show fewer" })).toBeVisible();
  const links = screen.getByRole("link", { name: /Idle thread/ });
  expect(links.elements()).toHaveLength(24);
  const idle = links.nth(11);
  const link = idle.element();
  const pathname = link.getAttribute("href");
  const scroller = link.closest<HTMLElement>("main > div")!;
  await act(() => {
    scroller.scrollTop = 200;
    scroller.dispatchEvent(new Event("scroll"));
    (link as HTMLElement).focus({ preventScroll: true });
  });
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(screen.router!.state.location.pathname).toBe(pathname));

  await act(() => screen.router!.history.back());
  await expect.element(screen.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
  expect(screen.getByRole("link", { name: /Idle thread/ }).elements()).toHaveLength(24);
  expect(idle.element().closest<HTMLElement>("main > div")!.scrollTop).toBe(200);
});

it("drags the Overview launcher without toggling and remembers where it was dropped", async () => {
  await page.viewport(1280, 600);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  using _storage = {
    [Symbol.dispose]: () => localStorage.removeItem(OVERVIEW_LAUNCHER_POSITION_STORAGE_KEY),
  };
  vi.mocked(useQuietThreadShells).mockReturnValue([thread(alpha, "active", "Active thread")]);

  await using screen = await render(<AppFixture />, { router: "/local/active" });
  const launcher = overviewButton(screen);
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
  await expect.element(launcher).toHaveAttribute("aria-pressed", "true");
});

it.each(["/local/active", "/issues"])("opens Overview from %s on narrow screens", async (path) => {
  await page.viewport(390, 700);
  const alpha = project("alpha");
  using _fixture = setup([alpha]);
  vi.mocked(useQuietThreadShells).mockReturnValue([thread(alpha, "active", "Active thread")]);
  const handleNewThread = vi.fn(async () => undefined);
  vi.mocked(useHandleNewThread).mockReturnValue({
    activeDraftThread: null,
    activeThread: null,
    defaultProjectRef: null,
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
  await sidebar.getByRole("link", { name: "Overview", exact: true }).click();
  await expect.element(screen.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect.element(overviewButton(screen)).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "New thread in alpha" }).click();
  expect(handleNewThread).toHaveBeenCalledWith({ environmentId: local, projectId: alpha.id });
  expect(screen.router!.state.location.pathname).toBe("/");
  await toggle.click();
  await expect.element(sidebar.getByRole("link", { name: "Overview", exact: true })).toBeVisible();
});

it("keeps opened completions in Waiting for you until settled and filters Overview by machine across projects", async () => {
  await page.viewport(1280, 800);
  const alpha = project("alpha");
  const beta = project("beta", remote);
  using _fixture = setup([alpha, beta]);
  vi.mocked(useConnectedEnvironmentIds).mockReturnValue([local, remote]);
  vi.mocked(useServerConfigs).mockReturnValue(new Map([[local, {} as never]]));
  const completedUnread = thread(alpha, "done", "Finished task", true);
  const alphaBacklog = thread(alpha, "backlog", "Alpha backlog");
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
  const waiting = screen.getByRole("region", { name: "Waiting for you" });
  await expect.element(overviewButton(screen, "Overview, 2 waiting")).toBeVisible();
  await expect
    .element(waiting.getByRole("link", { name: /Finished task.*Completed/ }))
    .toBeVisible();
  await expect.element(waiting.getByRole("link", { name: /Remote reply/ })).toBeVisible();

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
  await expect.element(overviewButton(screen, "Overview, 2 waiting")).toBeVisible();
  await expect
    .element(waiting.getByRole("link", { name: /Finished task.*Follow up/ }))
    .toBeVisible();

  await waiting.getByRole("button", { name: "Settle Finished task", exact: true }).click();
  expect(settleThread).toHaveBeenCalledWith({ environmentId: local, threadId: completedUnread.id });
  await expect.element(overviewButton(screen, "Overview, 1 waiting")).toBeVisible();
  await expect
    .element(waiting.getByRole("link", { name: /Finished task/ }))
    .not.toBeInTheDocument();

  const machinesRegion = screen.getByRole("region", { name: "Machines" });
  const remoteCard = machinesRegion.getByRole("button", { name: /^Remote/ });
  await remoteCard.click();
  await expect.element(remoteCard).toHaveAttribute("aria-pressed", "true");
  await expect
    .element(screen.getByRole("region", { name: "alpha", exact: true }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("region", { name: "beta", exact: true })).toBeVisible();

  await screen.getByRole("button", { name: "Clear machine filter: Remote" }).click();
  await expect.element(remoteCard).toHaveAttribute("aria-pressed", "false");
  await expect.element(screen.getByRole("region", { name: "alpha", exact: true })).toBeVisible();
});

it("reserves space for the machine bar across overview and chat and opens the dashboard by pointer or keyboard", async () => {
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
  const overview = overviewButton(screen, "Overview, 1 waiting");
  const dashboard = page.getByRole("dialog", { name: "Machines" });

  await expect.element(overview).toHaveAttribute("aria-pressed", "true");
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

  await screen.getByRole("link", { name: /Review plan/ }).click();
  await expect.element(studioStatus).toBeVisible();
  await expect.element(overview).toHaveAttribute("aria-pressed", "false");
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
  await overview.click();
  await expect.element(overview).toHaveAttribute("aria-pressed", "true");
  expect(
    screen.getByRole("region", { name: "Overview" }).element().getBoundingClientRect().bottom,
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

  await using screen = await render(<AppFixture />);
  const status = screen.getByRole("button", { name: "Machine status: Studio" });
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

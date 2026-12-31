// oxlint-disable t3code/no-mock-soup-in-tests -- these mocks predate the rule; the upstream allowlist does not know this fork's test files
import { createMemoryHistory } from "@tanstack/react-router";
import {
  deriveLogicalProjectKeyFromSettings,
  selectProjectGroupingSettings,
} from "@t3tools/client-runtime/state/project-grouping";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS, type OrchestrationV2ThreadLaunchInput } from "@t3tools/contracts/orchestrationV2";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";
import { create } from "zustand";
import { AppRoot } from "../AppRoot";
import { useComposerDraftStore } from "../composerDraftStore";
import "./ChatView";
import { __setClientSettingsForTests } from "../hooks/useSettings";
import stylesheet from "../index.css?inline";
import { isMacPlatform } from "../lib/utils";
import { AppAtomRegistryProvider } from "../rpc/atomRegistry";
import { getRouter } from "../router";
import { openQuickLaunch } from "../quickLaunchBus";
import { installChatRouteCommands } from "../shortcuts/chatRouteCommands";
import { installCommandPaletteCommands } from "../shortcuts/commandPaletteCommands";
import { useEnvironments } from "../state/environments";
import { makeThreadProjectionFixture } from "../test-fixtures";
import { resolveThreadRouteTarget } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { BranchToolbarEnvironmentSelector } from "./BranchToolbarEnvironmentSelector";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  answerRpc,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

const { remote, otherProjectId } = vi.hoisted(() => ({
  remote: "quick-launch-remote" as EnvironmentId,
  otherProjectId: "quick-launch-other" as ProjectId,
}));
const scratchWorkspaceRoot = "/workspace/scratch";
const scratchProject = { id: ProjectId.make("quick-launch-scratch"), title: "scratch" };
const otherProject = { id: otherProjectId, title: "other" };

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (original) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    original<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("../state/entities"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useProjects: () =>
      actual
        .useProjects()
        .map((project) =>
          project.id === otherProjectId ? { ...project, environmentId: remote } : project,
        ),
  };
});

vi.mock(import("../state/environments"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useEnvironments: vi.fn(() => {
      const state = actual.useEnvironments();
      const primary = state.environments[0];
      return primary
        ? {
            ...state,
            environments: [
              { ...primary, label: "Desk" },
              { ...primary, environmentId: remote, label: "Remote" },
            ],
          }
        : state;
    }),
  };
});

function installStyles() {
  const style = document.createElement("style");
  style.textContent = stylesheet;
  document.head.append(style);
  return { [Symbol.dispose]: () => style.remove() };
}

it("uses the sidebar scope for Quick Launch and the current project for Shift-click", async () => {
  await page.viewport(1280, 800);
  using _style = installStyles();
  const current = threadWithHistory("quick-launch-sidebar-scope", 1);
  const factory = {
    id: ProjectId.make("quick-launch-factory"),
    title: "acme/widget-factory",
  };
  const factoryThread = {
    ...threadWithHistory("quick-launch-factory-thread", 1),
    projectId: factory.id,
  };
  // The fake shell can outlive a render, so include the projects used by the later cases.
  using _environment = installFakeEnvironment([current, factoryThread], {
    extraProjects: [otherProject, scratchProject, factory],
    scratchWorkspaceRoot,
  });
  const previousDrafts = useComposerDraftStore.getState();
  using _drafts = { [Symbol.dispose]: () => useComposerDraftStore.setState(previousDrafts, true) };
  const previousScope = useUiStateStore.getState().sidebarProjectScopeKeys;
  using _scope = {
    [Symbol.dispose]: () => useUiStateStore.getState().setSidebarProjectScopeKeys(previousScope),
  };
  useUiStateStore.getState().setSidebarProjectScopeKeys([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const pathname = `/${ENVIRONMENT_ID}/${current.id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [pathname] }));
  await router.load();
  // AppRoot brings its own router.
  await using screen = await render(<AppRoot router={router} />, { router: false });
  using _commands = { [Symbol.dispose]: installChatRouteCommands(router) };
  await expect.element(screen.getByText(`Answer 0 for ${current.id}.`)).toBeVisible();

  const sidebar = screen.getByRole("navigation", { name: "Threads", exact: true });
  await expect.element(sidebar.getByText(current.title, { exact: true })).toBeVisible();
  const newThread = sidebar.getByRole("button", { name: "New thread", exact: true });
  const tabs = screen.getByRole("navigation", { name: "Project tabs" });
  const allTab = tabs.getByRole("button", { name: "All", exact: true });
  const tab = tabs.getByRole("button", { name: /^acme\/widget-factory/ });
  await tab.click();
  await expect.element(tab).toHaveAttribute("aria-pressed", "true");
  await expect.element(sidebar.getByLabelText(`Projects: ${factory.title}`)).toBeVisible();

  await userEvent.keyboard("{ControlOrMeta>}n{/ControlOrMeta}");
  const global = page.getByRole("dialog", { name: "New thread", exact: true });
  const chooser = global.getByRole("group", { name: "Project", exact: true });
  await expect
    .element(chooser.getByRole("button", { name: factory.title, exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  const editor = global.getByTestId("composer-editor");
  await expect.element(editor).toHaveFocus();
  await cdp().send("Input.insertText", { text: "Keep this draft" });
  await expect.element(editor).toHaveTextContent("Keep this draft");
  await userEvent.keyboard("{Escape}");
  await expect.element(global).not.toBeInTheDocument();

  await newThread.click();
  await vi.waitFor(() => {
    const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    const draft =
      target?.kind === "draft"
        ? useComposerDraftStore.getState().getDraftSession(target.draftId)
        : null;
    expect(draft).toMatchObject({ environmentId: ENVIRONMENT_ID, projectId: factory.id });
  });
  await expect.element(page.getByRole("dialog", { name: /^New thread/ })).not.toBeInTheDocument();

  await act(() => router.navigate({ to: pathname }));
  await expect.element(screen.getByText(`Answer 0 for ${current.id}.`)).toBeVisible();

  await allTab.click();
  await expect.element(tab).toHaveAttribute("aria-pressed", "false");
  await expect.element(allTab).toHaveAttribute("aria-pressed", "true");
  await expect.element(sidebar.getByLabelText("Projects", { exact: true })).toBeVisible();
  expect(router.state.location.pathname).toBe(pathname);
  await newThread.click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect.element(palette).toBeVisible();
  await expect.element(page.getByRole("dialog", { name: /^New thread/ })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(palette).not.toBeInTheDocument();

  await userEvent.keyboard("{ControlOrMeta>}n{/ControlOrMeta}");
  await expect
    .element(chooser.getByRole("button", { name: "render", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(editor).toHaveTextContent("Keep this draft");
  expect(router.state.location.pathname).toBe(pathname);
  await userEvent.keyboard("{Escape}");
  await expect.element(global).not.toBeInTheDocument();

  await tab.click();
  await expect.element(tab).toHaveAttribute("aria-pressed", "true");
  expect(router.state.location.pathname).toBe(pathname);
  await userEvent.click(newThread, { modifiers: ["Shift"] });
  await vi.waitFor(() => {
    const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
    const draft =
      target?.kind === "draft"
        ? useComposerDraftStore.getState().getDraftSession(target.draftId)
        : null;
    expect(draft).toMatchObject({ environmentId: ENVIRONMENT_ID, projectId: PROJECT_ID });
  });
  await expect.element(page.getByRole("dialog", { name: /^New thread/ })).not.toBeInTheDocument();
});

it("dismisses Quick Launch above Settings and restores the settings search focus", async () => {
  await page.viewport(1280, 800);
  using _style = installStyles();
  using _environment = installFakeEnvironment([]);
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(createMemoryHistory({ initialEntries: ["/settings/general"] }));
  await router.load();
  // AppRoot brings its own router.
  await using _screen = await render(<AppRoot router={router} />, { router: false });
  using commands = new DisposableStack();
  commands.defer(installChatRouteCommands(router));
  commands.defer(installCommandPaletteCommands(router));

  const settings = page.getByRole("dialog", { name: "Settings" });
  const search = settings.getByRole("combobox", { name: "Search settings" });
  await search.click();
  const settingsSearch = search.element() as HTMLElement;
  await userEvent.keyboard("{ControlOrMeta>}k{/ControlOrMeta}");
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByRole("combobox").fill(">New thread");
  await palette.getByText("New thread", { exact: true }).click();
  const launch = page.getByRole("dialog", { name: "New thread", exact: true });
  const composer = launch.getByTestId("composer-editor");
  await expect.element(palette).not.toBeInTheDocument();
  await expect.element(composer).toHaveFocus();
  expect(router.state.location.pathname).toBe("/settings/general");

  await userEvent.keyboard("{Escape}");
  await expect.element(launch).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/settings/general");
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard("{ControlOrMeta>}n{/ControlOrMeta}");
  await expect.element(launch).toBeVisible();
  // Settings can have a pending focus request from before the new dialog opened.
  settingsSearch.focus();
  await expect.element(composer).toHaveFocus();
  expect(router.state.location.pathname).toBe("/settings/general");
});

it("prepares the project composer when its only machine reconnects while Quick Launch is open", async () => {
  await page.viewport(1280, 800);
  using _style = installStyles();
  const current = threadWithHistory("quick-launch-reconnecting", 1);
  using _environment = installFakeEnvironment([current], {
    extraProjects: [otherProject, scratchProject],
    scratchWorkspaceRoot,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    boringSidebarEnabled: true,
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${current.id}`] }),
  );
  await router.load();
  const useConnection = create<{ online: boolean }>(() => ({ online: false }));
  const environments = vi.mocked(useEnvironments);
  const useFixtureEnvironments = environments.getMockImplementation()!;
  await environments.withImplementation(
    () => {
      const state = useFixtureEnvironments();
      const online = useConnection((connection) => connection.online);
      return {
        ...state,
        environments: state.environments.map((machine) =>
          machine.environmentId !== ENVIRONMENT_ID || online
            ? machine
            : { ...machine, connection: { phase: "offline", error: null, traceId: null } },
        ),
      };
    },
    async () => {
      // AppRoot brings its own router.
      await using screen = await render(<AppRoot router={router} />, { router: false });
      await expect.element(screen.getByText(`Answer 0 for ${current.id}.`)).toBeVisible();
      const renderProjectKey = deriveLogicalProjectKeyFromSettings(
        {
          environmentId: ENVIRONMENT_ID,
          id: PROJECT_ID,
          workspaceRoot: "/workspace/render",
          repositoryIdentity: null,
        },
        selectProjectGroupingSettings(DEFAULT_CLIENT_SETTINGS),
        { groupScratchProjects: true },
      );
      await act(() => openQuickLaunch({ projectKey: renderProjectKey }));
      const dialog = page.getByRole("dialog", { name: "New thread · render", exact: true });
      await expect.element(dialog.getByText("No online machine has this project.")).toBeVisible();
      await act(() => useConnection.setState({ online: true }));
      await expect.element(dialog.getByTestId("composer-editor")).toBeVisible();
    },
  );
});

it("restores the launch draft, reveals the project chooser on demand and sends an attachment in the background", async () => {
  await page.viewport(1280, 800);
  using _style = installStyles();
  const current = threadWithHistory("quick-launch-current", 1);
  using _environment = installFakeEnvironment([current], {
    extraProjects: [otherProject, scratchProject],
    scratchWorkspaceRoot,
  });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    boringSidebarEnabled: true,
  });
  const path = `/${ENVIRONMENT_ID}/${current.id}`;
  const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
  await router.load();
  await using screen = await render(<AppRoot router={router} />, {
    // AppRoot brings its own router.
    router: false,
  });

  using work = new DisposableStack();
  work.defer(installChatRouteCommands(router));
  const launches: OrchestrationV2ThreadLaunchInput[] = [];
  using _launch = answerRpc(
    ORCHESTRATION_V2_WS_METHODS.launchThread,
    (input: OrchestrationV2ThreadLaunchInput) => {
      launches.push(input);
      return Effect.succeed({
        threadId: input.threadId,
        projection: makeThreadProjectionFixture(),
        resumed: false,
      });
    },
  );
  using _upload = answerRpc(WS_METHODS.attachmentsCreateUploadUrl, () =>
    Effect.succeed({ attachmentId: "quick-launch-file", relativeUrl: "/upload", expiresAt: 0 }),
  );
  using _verify = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({ relativeUrl: "/quick-launch-file", expiresAt: 0 }),
  );
  using _status = vi.spyOn(XMLHttpRequest.prototype, "status", "get").mockReturnValue(200);
  using _send = vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (
    this: XMLHttpRequest,
  ) {
    queueMicrotask(() => this.dispatchEvent(new ProgressEvent("load")));
  });

  await expect.element(screen.getByText(`Answer 0 for ${current.id}.`)).toBeVisible();
  const mod = isMacPlatform(navigator.platform) ? "Meta" : "Control";
  const open = () => userEvent.keyboard(`{${mod}>}{Shift>}o{/Shift}{/${mod}}`);
  await open();
  const dialog = page.getByRole("dialog", { name: "New thread" });
  const editor = dialog.getByTestId("composer-editor");
  await expect.element(editor).toHaveFocus();
  await expect
    .element(dialog.getByRole("button", { name: "render", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  const machines = dialog.getByRole("group", { name: "Machine", exact: true });
  await expect
    .element(machines.getByRole("button", { name: /^Desk/ }))
    .toHaveAttribute("aria-pressed", "true");
  await expect.element(dialog.getByRole("combobox", { name: "Run on" })).not.toBeInTheDocument();
  await expect
    .element(dialog.getByText("/workspace/render", { exact: true }))
    .not.toBeInTheDocument();
  await cdp().send("Input.insertText", { text: "Review this file" });
  const files = new DataTransfer();
  files.items.add(new File(["notes"], "notes.txt", { type: "text/plain" }));
  const input = dialog.element().querySelector<HTMLInputElement>('input[type="file"]')!;
  input.files = files.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect.element(dialog.getByText("notes.txt", { exact: true })).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await open();
  await vi.waitFor(() => expect(editor.element().textContent).toContain("Review this file"));
  await expect.element(dialog.getByText("notes.txt", { exact: true })).toBeVisible();

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  const renderProjectKey = deriveLogicalProjectKeyFromSettings(
    {
      environmentId: ENVIRONMENT_ID,
      id: PROJECT_ID,
      workspaceRoot: "/workspace/render",
      repositoryIdentity: null,
    },
    selectProjectGroupingSettings(DEFAULT_CLIENT_SETTINGS),
    { groupScratchProjects: true },
  );
  await act(() => openQuickLaunch({ projectKey: renderProjectKey }));
  const scoped = page.getByRole("dialog", { name: "New thread · render", exact: true });
  await expect.element(scoped).toBeVisible();
  await expect
    .element(scoped.getByRole("group", { name: "Project", exact: true }))
    .not.toBeInTheDocument();
  const change = scoped.getByRole("button", { name: "Change project" });
  await userEvent.click(change);
  await expect.element(change).toHaveAttribute("aria-expanded", "true");
  await userEvent.click(scoped.getByRole("button", { name: "Other projects" }));
  await userEvent.click(page.getByRole("menuitem", { name: "other", exact: true }));
  const other = page.getByRole("dialog", { name: "New thread · other", exact: true });
  await expect.element(other.getByRole("button", { name: "Change project" })).toHaveFocus();
  await expect
    .element(
      other
        .getByRole("group", { name: "Machine", exact: true })
        .getByRole("button", { name: /^Remote/ }),
    )
    .toHaveAttribute("aria-pressed", "true");
  await userEvent.click(other.getByRole("button", { name: "Change project" }));
  const chooser = other.getByRole("group", { name: "Project", exact: true });
  await expect.element(chooser.getByRole("button").first()).toHaveAccessibleName("other");
  await expect
    .element(chooser.getByRole("button", { name: "other", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await userEvent.click(chooser.getByRole("button", { name: "render", exact: true }));
  const scopedEditor = scoped.getByTestId("composer-editor");
  await vi.waitFor(() => expect(scopedEditor.element().textContent).toContain("Review this file"));
  await expect.element(scoped.getByText("notes.txt", { exact: true })).toBeVisible();

  await userEvent.click(scopedEditor);
  await userEvent.keyboard(`{${mod}>}{Enter}{/${mod}}`);
  await expect.element(page.getByText("Started a new thread in render")).toBeVisible();
  await expect.element(scoped).not.toBeInTheDocument();
  expect(router.history.location.pathname).toBe(path);
  expect(launches).toEqual([
    expect.objectContaining({
      projectId: PROJECT_ID,
      generateTitle: true,
      workspaceStrategy: expect.objectContaining({ type: "root" }),
      initialMessage: expect.objectContaining({
        text: expect.stringContaining("Review this file"),
        attachments: [expect.objectContaining({ id: "quick-launch-file", name: "notes.txt" })],
      }),
    }),
  ]);
});

it("shows the current machine name when the composer options omit its environment", async () => {
  const thread = threadWithHistory("quick-launch-environment-label", 1);
  using _environment = installFakeEnvironment([thread], {
    extraProjects: [scratchProject],
    scratchWorkspaceRoot,
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
  );
  await router.load();
  await using screen = await render(
    <>
      <AppRoot router={router} />
      <AppAtomRegistryProvider>
        <BranchToolbarEnvironmentSelector
          envLocked={false}
          environmentId={ENVIRONMENT_ID}
          availableEnvironments={[]}
          onAddToMachine={() => undefined}
        />
      </AppAtomRegistryProvider>
    </>,
    // AppRoot brings its own router.
    { router: false },
  );
  await expect
    .element(screen.getByRole("combobox", { name: "Run on" }))
    .toHaveTextContent("Render scenarios");
});

it.each(["chooser", "shortcut"] as const)(
  "prepares a project-less Quick Launch draft on the chosen machine through the %s",
  async (entry) => {
    await page.viewport(1280, 800);
    using _style = installStyles();
    const current = threadWithHistory("quick-launch-scratch-current", 1);
    const scratchProjectId = scratchProject.id;
    using _environment = installFakeEnvironment([current], {
      extraProjects: [otherProject, scratchProject],
      scratchWorkspaceRoot,
    });
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const path = `/${ENVIRONMENT_ID}/${current.id}`;
    const router = getRouter(createMemoryHistory({ initialEntries: [path] }));
    await router.load();
    await using screen = await render(<AppRoot router={router} />, { router: false });
    using work = new DisposableStack();
    work.defer(installChatRouteCommands(router));
    const ensureScratch = vi.fn(() => Effect.succeed({ projectId: scratchProjectId }));
    using _scratch = answerRpc(WS_METHODS.projectsEnsureScratch, ensureScratch);
    const launch = vi.fn((input: OrchestrationV2ThreadLaunchInput) =>
      Effect.succeed({
        threadId: input.threadId,
        projection: makeThreadProjectionFixture(),
        resumed: false,
      }),
    );
    using _launch = answerRpc(ORCHESTRATION_V2_WS_METHODS.launchThread, launch);

    await expect.element(screen.getByText(`Answer 0 for ${current.id}.`)).toBeVisible();
    const mod = isMacPlatform(navigator.platform) ? "Meta" : "Control";
    const dialog = page.getByRole("dialog", { name: "New thread", exact: true });
    const projects = dialog.getByRole("group", { name: "Project", exact: true });
    const noProject = projects.getByRole("button", { name: "No project", exact: true });
    if (entry === "chooser") {
      await userEvent.keyboard(`{${mod}>}{Shift>}o{/Shift}{/${mod}}`);
      await expect.element(noProject).toHaveAttribute("aria-pressed", "false");
      expect(projects.getByRole("button").all().at(-1)?.element()).toBe(noProject.element());
      await userEvent.click(noProject);
    } else {
      await userEvent.keyboard(`{${mod}>}{Alt>}n{/Alt}{/${mod}}`);
    }
    await expect.element(noProject).toHaveAttribute("aria-pressed", "true");
    const machines = dialog.getByRole("group", { name: "Machine", exact: true });
    const machine = machines.getByRole("button", { name: /^Desk/ });
    await expect.element(machine).toHaveAttribute("aria-pressed", "true");
    await expect.element(machines.getByRole("button", { name: /Remote/ })).toBeDisabled();
    const editor = dialog.getByTestId("composer-editor");
    await expect.element(editor).toBeVisible();
    if (entry === "shortcut") await expect.element(editor).toHaveFocus();
    expect(ensureScratch).toHaveBeenCalledOnce();
    const draft = Object.values(useComposerDraftStore.getState().draftThreadsByThreadKey).find(
      ({ projectId }) => projectId === scratchProjectId,
    );
    expect(draft).toMatchObject({ projectId: scratchProjectId, environmentId: ENVIRONMENT_ID });
    await expect.element(dialog.getByRole("combobox", { name: "Run on" })).not.toBeInTheDocument();
    await expect
      .element(dialog.getByRole("combobox", { name: "Workspace" }))
      .not.toBeInTheDocument();
    await expect.element(dialog.getByRole("button", { name: /^Branch:/ })).not.toBeInTheDocument();

    await userEvent.click(editor);
    await cdp().send("Input.insertText", { text: "Start a scratch thread" });
    await userEvent.keyboard(`{${mod}>}{Enter}{/${mod}}`);
    await expect.element(page.getByText("Started a new thread without a project")).toBeVisible();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(router.history.location.pathname).toBe(path);
    expect(launch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: scratchProjectId,
        threadId: draft?.threadId,
        initialMessage: expect.objectContaining({ text: "Start a scratch thread" }),
      }),
    );
  },
);

it("preselects the requested machine, prioritizes its projects, and displays live resource load", async () => {
  await page.viewport(1280, 800);
  using _style = installStyles();
  const current = threadWithHistory("quick-launch-machine-target", 1);
  using _environment = installFakeEnvironment([current], {
    extraProjects: [otherProject, scratchProject],
    scratchWorkspaceRoot,
  });
  using _resources = answerRpc(WS_METHODS.serverGetHostResources, () =>
    Effect.succeed({
      sampledAt: 1_000,
      cpuUtilization: 0.42,
      cpuCount: 4,
      availableMemoryBytes: 35,
      totalMemoryBytes: 100,
    }),
  );
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${current.id}`] }),
  );
  await router.load();
  await using screen = await render(<AppRoot router={router} />, { router: false });
  await expect.element(screen.getByText(`Answer 0 for ${current.id}.`)).toBeVisible();

  await act(() => openQuickLaunch({ environmentId: remote }));
  const dialog = page.getByRole("dialog", { name: "New thread", exact: true });
  await expect
    .element(
      dialog
        .getByRole("group", { name: "Project", exact: true })
        .getByRole("button", { name: "other", exact: true }),
    )
    .toHaveAttribute("aria-pressed", "true");
  const remoteMachine = dialog
    .getByRole("group", { name: "Machine", exact: true })
    .getByRole("button", { name: /^Remote/ });
  await expect.element(remoteMachine).toHaveAttribute("aria-pressed", "true");

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();

  await act(() => openQuickLaunch({ environmentId: ENVIRONMENT_ID }));
  await expect
    .element(
      dialog
        .getByRole("group", { name: "Project", exact: true })
        .getByRole("button", { name: "render", exact: true }),
    )
    .toHaveAttribute("aria-pressed", "true");
  const deskMachine = dialog
    .getByRole("group", { name: "Machine", exact: true })
    .getByRole("button", { name: /^Desk/ });
  await expect.element(deskMachine).toHaveAttribute("aria-pressed", "true");
  await expect.element(deskMachine.getByText("42%", { exact: true })).toBeVisible();
  await expect.element(deskMachine.getByText("65%", { exact: true })).toBeVisible();
});

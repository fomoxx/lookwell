import { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import type { AnyRouter } from "@tanstack/react-router";
import { describe, expect, it, vi } from "vite-plus/test";

import * as commandPalette from "../commandPaletteBus";
import * as quickLaunch from "../quickLaunchBus";
import * as settings from "../hooks/useSettings";
import * as storage from "../hooks/useLocalStorage";
import { resolveShortcutCommand } from "../keybindings";
import * as threadActions from "../lib/chatThreadActions";
import * as terminalFocus from "../lib/terminalFocus";
import { appAtomRegistry } from "../rpc/atomRegistry";
import * as entities from "../state/entities";
import { overviewKeybindingAtom, overviewShortcutConflicts } from "../state/overviewKeybindings";
import * as projectsState from "../state/projects";
import { primaryServerKeybindingsAtom } from "../state/server";
import * as Atom from "effect/reactivity/Atom";
import type { Project } from "../types";
import { installChatRouteCommands } from "./chatRouteCommands";
import * as dispatcher from "./dispatcher";

const runtime = vi.hoisted(() => ({ isElectron: false }));
vi.mock(import("../env"), () => runtime);

function project(id: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: EnvironmentId.make("local"),
    title: id,
    workspaceRoot: `/projects/${id}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}

describe("new thread commands", () => {
  it.each([
    { count: 2, command: "chat.new" },
    { count: 1, command: "chat.new" },
    { count: 2, command: "chat.newLocal" },
  ] as const)("$command with $count projects", (scenario) => {
    using _settings = vi.spyOn(settings, "getClientSettings").mockReturnValue({
      ...DEFAULT_CLIENT_SETTINGS,
    });
    using _projects = vi
      .spyOn(entities, "readProjects")
      .mockReturnValue([project("active"), project("idle")].slice(0, scenario.count));
    using _ready = vi
      .spyOn(projectsState, "defaultProjectFallbackReadyAtom")
      .mockReturnValue(Atom.make(true));
    using storedProject = vi.spyOn(storage, "getLocalStorageItem").mockReturnValue("local:active");
    using openPicker = vi.spyOn(commandPalette, "openCommandPalette").mockImplementation(() => {});
    using openLaunch = vi.spyOn(quickLaunch, "openQuickLaunch").mockImplementation(() => {});
    using startLocal = vi.spyOn(threadActions, "startNewThreadFromContext").mockResolvedValue(true);
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});
    const router = { state: { matches: [] } } as unknown as AnyRouter;
    using stack = new DisposableStack();
    stack.defer(installChatRouteCommands(router));
    const handler = register.mock.calls.find(([commands]) => commands[scenario.command])?.[0][
      scenario.command
    ];
    const event = {
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as KeyboardEvent;

    storedProject.mockReturnValue("local:idle");
    expect(handler).toBeDefined();
    handler!(event);

    expect(openPicker).not.toHaveBeenCalled();
    if (scenario.command === "chat.new") {
      expect(openLaunch).toHaveBeenCalledOnce();
      expect(startLocal).not.toHaveBeenCalled();
    } else {
      expect(openLaunch).not.toHaveBeenCalled();
      expect(startLocal).toHaveBeenCalledOnce();
      expect(startLocal.mock.calls[0]![0].defaultProjectRef).toEqual({
        environmentId: "local",
        projectId: "idle",
      });
    }
  });
});

it.each([
  { desktop: false, platform: "Linux x86_64", when: "isDesktop", conflicts: false },
  { desktop: true, platform: "Linux x86_64", when: "isDesktop", conflicts: true },
  { desktop: false, platform: "Linux x86_64", when: "isMac", conflicts: false },
  { desktop: false, platform: "MacIntel", when: "isMac", conflicts: true },
])(
  "checks Overview against $when on $platform (desktop=$desktop)",
  ({ desktop, platform, when, conflicts }) => {
    runtime.isElectron = desktop;
    using _runtime = {
      [Symbol.dispose]: () => {
        runtime.isElectron = false;
      },
    };
    using _platform = vi.spyOn(navigator, "platform", "get").mockReturnValue(platform);
    using _terminal = vi.spyOn(terminalFocus, "isTerminalFocused").mockReturnValue(false);
    using _confirmation = vi.spyOn(dispatcher, "blockConfirmationShortcut").mockReturnValue(false);
    using register = vi.spyOn(dispatcher, "registerCommands").mockReturnValue(() => {});

    const rules = compileResolvedKeybindingsConfig([
      { command: "chat.find", key: "ctrl+alt+u", when },
    ]);
    const shortcut = rules[0]!.shortcut;
    const getAtom = appAtomRegistry.get.bind(appAtomRegistry);
    using _registry = vi.spyOn(appAtomRegistry, "get").mockImplementation((atom) => {
      if (atom === overviewKeybindingAtom) return { shortcut, customized: true };
      if (atom === primaryServerKeybindingsAtom) return rules;
      return getAtom(atom);
    });
    const navigate = vi.fn().mockResolvedValue(undefined);
    const router = {
      state: { location: { pathname: "/settings/general" }, matches: [{ routeId: "/_chat" }] },
      navigate,
    } as unknown as AnyRouter;
    using _commands = { [Symbol.dispose]: installChatRouteCommands(router) };
    const capture = register.mock.calls.find(([, options]) => options?.capture)?.[1]?.onKeyDown;
    const input = {
      key: "u",
      ctrlKey: true,
      altKey: true,
      metaKey: false,
      shiftKey: false,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    } as unknown as KeyboardEvent;

    expect(overviewShortcutConflicts(shortcut, rules, platform)).toEqual(conflicts ? rules : []);
    expect(resolveShortcutCommand(input, rules, { platform })).toBe(conflicts ? "chat.find" : null);
    expect(capture).toBeDefined();
    expect(capture!(input)).toBe(conflicts ? false : undefined);
    expect(input.preventDefault).toHaveBeenCalledTimes(conflicts ? 0 : 1);
    expect(navigate.mock.calls).toEqual(conflicts ? [] : [[{ to: "/" }]]);
  },
);

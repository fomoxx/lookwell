import type { KeybindingShortcut, KeybindingWhenNode, ResolvedKeybindingsConfig } from "@t3tools/contracts/keybindings";
import { matchesKeybindingShortcut, parseKeybindingShortcut } from "@t3tools/shared/keybindings";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";

import {
  readLocalStorageValue,
  subscribeLocalStorageKey,
  writeLocalStorageValue,
} from "../hooks/useLocalStorage";
import { getKeyboardLayoutMap } from "@t3tools/shared/keyboardLayout";
import {
  formatShortcutLabel,
  keybindingWhenOverlaps,
  shortcutConflictKey,
  shortcutForContext,
  type ShortcutEventLike,
} from "../keybindings";
import { projectScriptIdFromCommand } from "../projectScripts";

const storageKey = "t3code:overview-keybindings";
export const OVERVIEW_COMMAND = "overview.toggle";
export const OVERVIEW_DEFAULT_KEY = "mod+g";
const defaultShortcut = parseKeybindingShortcut(OVERVIEW_DEFAULT_KEY);
const overviewWhen: KeybindingWhenNode = {
  type: "not",
  node: { type: "identifier", name: "terminalFocus" },
};
const storedRules = Schema.Array(
  Schema.Struct({
    command: Schema.Literal(OVERVIEW_COMMAND),
    key: Schema.String,
    when: Schema.optionalKey(Schema.String),
  }),
);

export interface OverviewKeybinding {
  readonly shortcut: KeybindingShortcut | null;
  readonly customized: boolean;
}

function readOverviewKeybinding(): OverviewKeybinding {
  const rule = readLocalStorageValue(storageKey, [], storedRules).at(-1);
  return {
    shortcut:
      rule?.when === "false"
        ? null
        : (parseKeybindingShortcut(rule?.key ?? OVERVIEW_DEFAULT_KEY) ?? defaultShortcut),
    customized: rule !== undefined,
  };
}

export const overviewKeybindingAtom = Atom.make((get) => {
  if (typeof window !== "undefined") {
    get.addFinalizer(
      subscribeLocalStorageKey(storageKey, () => get.setSelf(readOverviewKeybinding())),
    );
  }
  return readOverviewKeybinding();
});

export const overviewShortcutLabelAtom = Atom.make((get) => {
  const { shortcut } = get(overviewKeybindingAtom);
  return shortcut ? formatShortcutLabel(shortcut) : null;
});

export function matchesOverviewShortcut(
  event: ShortcutEventLike,
  { shortcut }: OverviewKeybinding,
  platform: string,
  terminalFocus: boolean,
) {
  return (
    !terminalFocus &&
    shortcut !== null &&
    matchesKeybindingShortcut(event, shortcut, platform, getKeyboardLayoutMap())
  );
}

export function overviewShortcutConflicts(
  shortcut: KeybindingShortcut,
  bindings: ResolvedKeybindingsConfig,
  platform: string,
  projectBindings: readonly ResolvedKeybindingsConfig[] = [],
) {
  const chord = shortcutConflictKey(shortcut, platform);
  const scriptBindings = projectBindings.flatMap((rules) =>
    rules.filter(({ command }) => projectScriptIdFromCommand(command) !== null),
  );
  return [...bindings, ...scriptBindings].filter((binding) => {
    const alternate = shortcutForContext(binding, { composerRequiresModifier: true });
    const originalMatches = shortcutConflictKey(binding.shortcut, platform) === chord;
    const alternateMatches = shortcutConflictKey(alternate, platform) === chord;
    if (originalMatches === alternateMatches) {
      return originalMatches && keybindingWhenOverlaps(overviewWhen, binding.whenAst, platform);
    }
    const requiresModifier: KeybindingWhenNode = {
      type: "identifier",
      name: "composerRequiresModifier",
    };
    const mode: KeybindingWhenNode = alternateMatches
      ? requiresModifier
      : { type: "not", node: requiresModifier };
    const when: KeybindingWhenNode = binding.whenAst
      ? { type: "and", left: binding.whenAst, right: mode }
      : mode;
    return keybindingWhenOverlaps(overviewWhen, when, platform);
  });
}

export function updateOverviewKeybinding(key: string | null | undefined) {
  writeLocalStorageValue(
    storageKey,
    key === undefined
      ? []
      : [
          {
            command: OVERVIEW_COMMAND,
            key: key ?? OVERVIEW_DEFAULT_KEY,
            when: key === null ? "false" : "!terminalFocus",
          },
        ],
    [],
    storedRules,
  );
}

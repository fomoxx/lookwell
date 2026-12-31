import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useMessages } from "gt-react";
import { useState, type ReactNode } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { requestCustomSnooze } from "./customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets } from "./Sidebar.snooze";
import { Button } from "./ui/button";
import { Kbd } from "./ui/kbd";
import { Menu, MenuItem, MenuItemDetail, MenuPopup, MenuSeparator, MenuTrigger } from "./ui/menu";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function ThreadSnoozeMenu({
  environmentId,
  label,
  disabled,
  onSnooze,
  children,
  shortcut,
}: {
  environmentId: EnvironmentId;
  label: string;
  disabled: boolean;
  onSnooze: (until: string) => void;
  children: ReactNode;
  shortcut?: string;
}) {
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const [open, setOpen] = useState(false);
  const presets = open
    ? // oxlint-disable-next-line react/purity -- Each opening needs the current local time and environment presets.
      resolveSnoozePresets(new Date(), timestampFormat, environmentId, messages)
    : [];

  const pick = (id: string) => {
    const picked = pickSnoozePreset(presets, id, timestampFormat, environmentId);
    if (picked) onSnooze(picked.snoozedUntil);
  };

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <SharedTooltipTrigger
        label={label}
        render={
          <MenuTrigger
            render={
              <Button
                variant="ghost-muted"
                size="icon-xs"
                disabled={disabled}
                aria-label={label}
                aria-keyshortcuts={shortcut}
              />
            }
          />
        }
      >
        {children}
      </SharedTooltipTrigger>
      <MenuPopup
        side="bottom"
        align="end"
        // Captured before the menu's typeahead, which would jump to labels such as "1 hour".
        onKeyDownCapture={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey || !/^[1-9]$/.test(event.key)) return;
          const preset = presets[Number(event.key) - 1];
          if (!preset) return;
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
          pick(preset.id);
        }}
      >
        {presets.map((preset, index) => (
          <MenuItem
            key={preset.id}
            aria-keyshortcuts={index < 9 ? String(index + 1) : undefined}
            onClick={() => pick(preset.id)}
          >
            {index < 9 ? (
              <Kbd aria-hidden className="pointer-coarse:hidden">
                {index + 1}
              </Kbd>
            ) : null}
            {preset.label}
            <MenuItemDetail>{preset.whenLabel}</MenuItemDetail>
          </MenuItem>
        ))}
        {presets.length > 0 ? <MenuSeparator /> : null}
        <MenuItem
          onClick={async () => {
            const choice = await requestCustomSnooze();
            if (choice) onSnooze(choice.snoozedUntil);
          }}
        >
          <T>Custom…</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

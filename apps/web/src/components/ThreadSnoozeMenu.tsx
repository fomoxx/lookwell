import type { EnvironmentId } from "@t3tools/contracts";
import { T, useMessages } from "gt-react";
import { useState, type ReactNode } from "react";

import { useClientSettings } from "../hooks/useSettings";
import { requestCustomSnooze } from "./customSnoozeDialogStore";
import { pickSnoozePreset, resolveSnoozePresets } from "./Sidebar.snooze";
import { Button } from "./ui/button";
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
      <MenuPopup side="bottom" align="end">
        {presets.map((preset) => (
          <MenuItem
            key={preset.id}
            onClick={() => {
              const picked = pickSnoozePreset(presets, preset.id, timestampFormat, environmentId);
              if (picked) onSnooze(picked.snoozedUntil);
            }}
          >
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

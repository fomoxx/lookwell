import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
export interface QuickLaunchOpenDetail {
  readonly projectKey?: string | null;
  readonly environmentId?: EnvironmentId;
}

const listeners = new Set<(detail: QuickLaunchOpenDetail) => void>();

export function openQuickLaunch(detail: QuickLaunchOpenDetail = {}): void {
  for (const listener of listeners) listener(detail);
}

export function subscribeQuickLaunch(listener: (detail: QuickLaunchOpenDetail) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getQuickLaunchPopup(): HTMLElement | null {
  return typeof document === "undefined"
    ? null
    : document.querySelector<HTMLElement>("[data-quick-launch]");
}

export function isQuickLaunchOpen(): boolean {
  return getQuickLaunchPopup() !== null;
}

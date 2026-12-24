import { displayLimitWindows, type LimitPool } from "@t3tools/shared/usageLimits";

import { PROVIDER_PRESENTATION } from "../usage/usageProviders";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const LOW_REMAINING_PERCENT = 20;
const CRITICAL_REMAINING_PERCENT = 5;
/** Too little of the window has passed before this for its burn rate to say anything. */
const MIN_ELAPSED_SHARE = 0.05;

type LimitPoolWindow = LimitPool["windows"][number];
export type QuotaTone = "ok" | "low" | "critical";

export const QUOTA_TONE_TEXT: Record<QuotaTone, string> = {
  ok: "text-foreground",
  low: "text-warning-foreground",
  critical: "text-error-foreground",
};

export interface QuotaReading {
  readonly driver: LimitPool["driver"];
  readonly label: string;
  readonly color: string;
  /** The limit that decides how long work can go on: weekly where there is one. */
  readonly primary: LimitPoolWindow;
  /** The short rolling window beside it. */
  readonly session: LimitPoolWindow | null;
  readonly windows: readonly LimitPoolWindow[];
  readonly resetAt: number | null;
  /** When the primary window runs dry at its own average pace, if that is before it resets. */
  readonly emptyAt: number | null;
  readonly tone: QuotaTone;
  /** Set when the session window is closer to its end than the primary one, and stops work first. */
  readonly sessionAlert: QuotaTone | null;
}

const TONE_RANK: Record<QuotaTone, number> = { ok: 0, low: 1, critical: 2 };

export function quotaTone(remainingPercent: number): QuotaTone {
  if (remainingPercent <= CRITICAL_REMAINING_PERCENT) return "critical";
  return remainingPercent <= LOW_REMAINING_PERCENT ? "low" : "ok";
}

function tightest(windows: readonly LimitPoolWindow[]) {
  let found: LimitPoolWindow | null = null;
  for (const window of windows) {
    if (found === null || window.remainingPercent < found.remainingPercent) found = window;
  }
  return found;
}

/** Antigravity meters Gemini apart from the Claude and GPT models it resells; Gemini's lead. */
function tightestOfKind(pool: LimitPool, kind: LimitPoolWindow["kind"]) {
  const windows = displayLimitWindows(pool).filter((window) => window.kind === kind);
  const own =
    pool.driver === "antigravity"
      ? tightest(windows.filter((window) => window.id.startsWith("gemini-")))
      : null;
  return own ?? tightest(windows);
}

function nextQuotaReset(window: LimitPoolWindow, now: number): number | null {
  return window.resets.find((reset) => reset.at > now)?.at ?? null;
}

/**
 * The moment the window runs dry if it keeps burning at its average pace so far. Null when it
 * lasts until the reset, burns close enough to even pace not to call, or has no known clock.
 */
export function projectQuotaEmpty(window: LimitPoolWindow, now: number): number | null {
  const resetAt = nextQuotaReset(window, now);
  if (resetAt === null || window.paceRemainingPercent === null) return null;
  const elapsedShare = 1 - window.paceRemainingPercent / 100;
  if (elapsedShare < MIN_ELAPSED_SHARE || window.usedPercent <= 0) return null;
  if (window.remainingPercent <= 0) return now;
  if (window.pace !== "ahead") return null;
  const elapsedMs = ((resetAt - now) / (1 - elapsedShare || Number.EPSILON)) * elapsedShare;
  const emptyAt = now + (window.remainingPercent / window.usedPercent) * elapsedMs;
  return emptyAt < resetAt ? emptyAt : null;
}

export function readQuota(pool: LimitPool, now: number): QuotaReading | null {
  const windows = displayLimitWindows(pool);
  const session = tightestOfKind(pool, "session");
  const primary = tightestOfKind(pool, "weekly") ?? tightest(windows);
  if (!primary) return null;
  const presentation = Object.values(PROVIDER_PRESENTATION).find(
    (entry) => entry.driverKind === pool.driver,
  );
  const beside = session === primary ? null : session;
  const tone = quotaTone(primary.remainingPercent);
  const sessionTone = quotaTone(beside?.remainingPercent ?? 100);
  return {
    driver: pool.driver,
    label: presentation?.label ?? pool.driver,
    color: presentation?.color ?? "currentColor",
    primary,
    session: beside,
    windows,
    resetAt: nextQuotaReset(primary, now),
    emptyAt: projectQuotaEmpty(primary, now),
    tone,
    sessionAlert: TONE_RANK[sessionTone] > TONE_RANK[tone] ? sessionTone : null,
  };
}

export function formatCompactDuration(ms: number): string {
  const days = Math.floor(ms / DAY_MS);
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
  const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS);
  if (days > 0) return `${days}d${hours}h`;
  if (hours > 0) return `${hours}h${minutes}m`;
  return `${Math.max(1, minutes)}m`;
}

/** The largest unit alone, for a projection that is no more exact than that. */
export function formatRoughDuration(ms: number): string {
  if (ms >= DAY_MS) return `${Math.floor(ms / DAY_MS)}d`;
  if (ms >= HOUR_MS) return `${Math.floor(ms / HOUR_MS)}h`;
  return `${Math.max(1, Math.floor(ms / MINUTE_MS))}m`;
}

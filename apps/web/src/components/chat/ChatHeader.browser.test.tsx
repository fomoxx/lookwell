import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { makeThreadFixture } from "../../test-fixtures";
import { SharedTooltipProvider } from "../ui/shared-tooltip";

const persisted = vi.hoisted(() => ({ title: "" }));
const openMenu = vi.hoisted(() => vi.fn());
const triageState = vi.hoisted(() => ({
  shell: null as EnvironmentThreadShell | null,
  supportsSettlement: false,
  settleThread: vi.fn(async (_ref: ScopedThreadRef) => ({ _tag: "Success" as const })),
  unsettleThread: vi.fn(async (_ref: ScopedThreadRef) => ({ _tag: "Success" as const })),
  snoozeThread: vi.fn(async () => ({ _tag: "Success" as const })),
  unsnoozeThread: vi.fn(async (_ref: ScopedThreadRef) => ({ _tag: "Success" as const })),
}));
vi.mock(import("../../state/session"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentScope: () => true,
  readEnvironmentScope: () => true,
  useEnvironmentScopeDenied: () => false,
}));
vi.mock(import("../../state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  useQuietThreadShell: () => triageState.shell,
  useServerConfigs: () =>
    triageState.supportsSettlement
      ? new Map([[EnvironmentId.make("environment"), {} as never]])
      : new Map(),
}));
vi.mock(import("../../hooks/useThreadActions"), async (importOriginal) => ({
  ...(await importOriginal()),
  useThreadActions: (() => ({
    settleThread: triageState.settleThread,
    unsettleThread: triageState.unsettleThread,
    snoozeThread: triageState.snoozeThread,
    unsnoozeThread: triageState.unsnoozeThread,
  })) as never,
}));
vi.mock(import("../../state/use-orchestration-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useOrchestrationCommand: (() =>
    async ({ input }: { input: { title: string } }) => {
      persisted.title = input.title;
      return { _tag: "Success" };
    }) as never,
}));
vi.mock(import("~/hooks/useThreadActionMenu"), () => ({
  useThreadActionMenu: ({ threadRef }) => ({
    openMenu: () => openMenu(threadRef?.threadId),
    closeMenu: () => {},
    readMenu: () => null,
  }),
}));

import { render } from "../../../test/render";
import { ChatHeader } from "./ChatHeader";

function header(title: string) {
  return (
    <>
      <ChatHeader
        activeThreadEnvironmentId={EnvironmentId.make("environment")}
        activeThreadId={ThreadId.make("thread")}
        activeThreadTitle={title}
        isServerThread
        activeProject={null}
        originTitle={null}
        originDescription={null}
        onOpenOrigin={() => {}}
        rightPanelOpen={false}
        onNewThreadInProject={() => {}}
      />
      <div tabIndex={0}>Outside rename</div>
    </>
  );
}

it.each(["blur", "Enter"] as const)(
  "preserves a concurrent title update when an untouched rename ends with %s",
  async (finish) => {
    persisted.title = "New thread";
    await using screen = await render(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for New thread" }).dblClick();
    const input = screen.getByRole("textbox", { name: "Thread title" });
    await expect.element(input).toHaveValue("New thread");

    persisted.title = "Fix login redirect";
    await screen.rerender(header(persisted.title));
    openMenu.mockClear();
    const outside = screen.getByText("Outside rename");
    if (finish === "Enter") await userEvent.keyboard("{Enter}");
    else await outside.click();

    await expect.element(input).not.toBeInTheDocument();
    await expect
      .element(
        finish === "Enter"
          ? screen.getByRole("button", { name: "Thread actions for Fix login redirect" })
          : outside,
      )
      .toHaveFocus();
    expect(openMenu).not.toHaveBeenCalled();
    expect(persisted.title).toBe("Fix login redirect");

    await screen.rerender(header(persisted.title));
    await screen.getByRole("button", { name: "Thread actions for Fix login redirect" }).dblClick();
    await screen.getByRole("textbox", { name: "Thread title" }).fill("My edited title");
    persisted.title = "Another concurrent title";
    await screen.rerender(header(persisted.title));
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("textbox", { name: "Thread title" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Thread actions for Another concurrent title" }))
      .toHaveFocus();
    expect(persisted.title).toBe("My edited title");
  },
);

it("renders official Settle/Un-settle and Snooze/Unsnooze triage controls for server threads", async () => {
  const environmentId = EnvironmentId.make("environment");
  const threadId = ThreadId.make("thread");
  const baseShell = makeThreadFixture({ environmentId, id: threadId, runtime: null });
  triageState.supportsSettlement = true;
  triageState.settleThread.mockClear();
  triageState.unsettleThread.mockClear();
  triageState.unsnoozeThread.mockClear();
  triageState.shell = baseShell;

  const wrap = (title: string) => <SharedTooltipProvider>{header(title)}</SharedTooltipProvider>;
  await using screen = await render(wrap("Fix bug"));
  const settleBtn = screen.getByRole("button", { name: "Settle", exact: true });
  await expect.element(settleBtn).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Snooze thread" })).toBeVisible();

  await settleBtn.click();
  expect(triageState.settleThread).toHaveBeenCalledWith({ environmentId, threadId });

  triageState.shell = { ...baseShell, settledOverride: "settled" };
  await screen.rerender(wrap("Fix bug"));
  const unsettleBtn = screen.getByRole("button", { name: "Un-settle", exact: true });
  await expect.element(unsettleBtn).toBeVisible();
  await unsettleBtn.click();
  expect(triageState.unsettleThread).toHaveBeenCalledWith({ environmentId, threadId });

  triageState.shell = { ...baseShell, snoozedUntil: "2099-01-01T00:00:00.000Z" };
  await screen.rerender(wrap("Fix bug"));
  const unsnoozeBtn = screen.getByRole("button", { name: "Unsnooze", exact: true });
  await expect.element(unsnoozeBtn).toBeVisible();
  await unsnoozeBtn.click();
  expect(triageState.unsnoozeThread).toHaveBeenCalledWith({ environmentId, threadId });

  triageState.shell = null;
  triageState.supportsSettlement = false;
});

it("does not open the current thread's menu when the parent is right-clicked", async () => {
  openMenu.mockClear();
  await using screen = await render(
    <ChatHeader
      activeThreadEnvironmentId={EnvironmentId.make("environment")}
      activeThreadId={ThreadId.make("thread")}
      activeThreadTitle="Child thread"
      isServerThread
      activeProject={null}
      originTitle="Parent thread"
      originDescription="Open parent thread: Parent thread"
      onOpenOrigin={() => {}}
      originThreadEnvironmentId={EnvironmentId.make("environment")}
      originThreadId={ThreadId.make("parent")}
      rightPanelOpen={false}
    />,
  );
  await screen
    .getByRole("button", { name: "Open parent thread: Parent thread" })
    .click({ button: "right" });
  expect(openMenu).not.toHaveBeenCalledWith("thread");
  expect(openMenu).toHaveBeenLastCalledWith("parent");

  await screen
    .getByRole("button", { name: "Thread actions for Child thread" })
    .click({ button: "right" });
  expect(openMenu).toHaveBeenLastCalledWith("thread");
});

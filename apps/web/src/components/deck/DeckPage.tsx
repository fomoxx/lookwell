import { useRouter } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode, type Ref } from "react";

import type { useSidebarOverview } from "../../hooks/useSidebarOverview";
import { cn } from "../../lib/utils";
import { workspaceAreaProps } from "../../lib/workspaceFocus";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../../state/environments";
import { MachineDot } from "../MachineStatusMetrics";
import { ProjectTabBar } from "../ProjectTabBar";
import { readDeckScroll, rememberDeckScroll } from "../projectOverviewNavigation";
import { Button } from "../ui/button";
import { SidebarInset } from "../ui/sidebar";
import { DECK_SCROLL } from "./DeckPanel";

/** The frame Overview and Queue share: project tabs, one title row, and a scroller that keeps its place. */
export function DeckPage({
  ref,
  name,
  title,
  overview,
  summary,
  actions,
  children,
}: {
  ref?: Ref<HTMLElement>;
  name: "overview" | "queue";
  title: string;
  overview: ReturnType<typeof useSidebarOverview>;
  summary?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const gt = useGT();
  const router = useRouter();
  const { selectedMachineId, selectMachine } = overview;
  const connected = useConnectedEnvironmentIds();
  const machine = useEnvironmentIdentities().find(
    ({ environmentId }) => environmentId === selectedMachineId,
  );
  const scrollKey = `${name}:${selectedMachineId ?? "all"}`;
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const previousScrollKeyRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- restores the scroll position on route entry and returns to the top when the machine filter changes
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    if (previousScrollKeyRef.current === null) {
      container.scrollTop = readDeckScroll(router, scrollKey);
    } else if (previousScrollKeyRef.current !== scrollKey) {
      container.scrollTop = 0;
    }
    previousScrollKeyRef.current = scrollKey;
  }, [router, scrollKey]);

  return (
    <SidebarInset
      {...workspaceAreaProps("home", 1, title)}
      ref={ref}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <ProjectTabBar overview={overview} />
      <div
        ref={scrollContainerRef}
        data-overview-scroll=""
        onScroll={(event) => rememberDeckScroll(router, scrollKey, event.currentTarget.scrollTop)}
        className={cn("@container/overview min-h-0 flex-1 overflow-y-auto", DECK_SCROLL)}
      >
        <div className="flex w-full flex-col gap-3 px-3 pt-3 pb-6 sm:px-4 lg:px-5">
          <header className="flex min-h-7 flex-wrap items-center gap-x-5 gap-y-2">
            <h1 className="truncate text-lg font-semibold tracking-tight">{title}</h1>
            {summary}
            <div className="ms-auto flex flex-wrap items-center gap-2">
              {machine ? (
                <Button
                  variant="outline"
                  size="xs"
                  aria-label={gt`Clear machine filter: ${{ machine: machine.label }}`}
                  onClick={() => selectMachine(null)}
                >
                  <MachineDot connected={connected.includes(machine.environmentId)} />
                  <span className="max-w-32 truncate">{machine.label}</span>
                  <XIcon aria-hidden />
                </Button>
              ) : null}
              {actions}
            </div>
          </header>
          {children}
        </div>
      </div>
    </SidebarInset>
  );
}

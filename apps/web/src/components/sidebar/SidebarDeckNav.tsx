import { useAtomValue } from "@effect/atom-react";
import { Link, useLocation } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { InboxIcon, LayoutDashboardIcon } from "lucide-react";
import { memo } from "react";

import { useOverviewWaitingCount } from "../../hooks/useSidebarOverview";
import { overviewShortcutLabelAtom } from "../../state/overviewKeybindings";
import { DeckCount } from "../deck/DeckPanel";
import { Kbd } from "../ui/kbd";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebarMobile } from "../ui/sidebar";

/** The two pages about every thread, above the threads themselves. */
export const SidebarDeckNav = memo(function SidebarDeckNav() {
  const gt = useGT();
  const pathname = useLocation({ select: (location) => location.pathname });
  const waiting = useOverviewWaitingCount();
  const queueShortcut = useAtomValue(overviewShortcutLabelAtom);
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const queueLabel = gt({
    context: "page that lists the threads waiting for the user",
  })`Queue`;
  const closeMobileSidebar = () => {
    if (isMobile) setOpenMobile(false);
  };
  return (
    <div className="px-(--sidebar-content-inset) pt-(--sidebar-content-inset)">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            isActive={/^\/overview\/?$/.test(pathname)}
            render={<Link to="/overview" onClick={closeMobileSidebar} />}
          >
            <LayoutDashboardIcon />
            <span>{gt`Overview`}</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            aria-label={waiting > 0 ? gt`Queue, ${{ count: waiting }} waiting` : queueLabel}
            isActive={pathname === "/"}
            render={<Link to="/" activeOptions={{ exact: true }} onClick={closeMobileSidebar} />}
          >
            <InboxIcon />
            <span className="min-w-0 flex-1 truncate">{queueLabel}</span>
            {queueShortcut ? (
              <span className="flex opacity-0 group-hover/menu-item:opacity-100">
                <Kbd>{queueShortcut}</Kbd>
              </span>
            ) : null}
            {waiting > 0 ? <DeckCount>{waiting}</DeckCount> : null}
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </div>
  );
});

import { BoxesIcon, ClipboardListIcon, FileBarChart2Icon, InboxIcon, MailIcon, ActivityIcon, SettingsIcon, StoreIcon, type LucideIcon } from "lucide-react";
import type { EmployeeRole } from "@sto/shared";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  roles: EmployeeRole[];
}

const ALL: EmployeeRole[] = ["manager", "purchasing", "warehouse_supervisor", "driver", "shop_staff"];
const DESK: EmployeeRole[] = ["manager", "purchasing"];

/** The rows under New chat / Search chats (like nao's Stories, Inbox). */
export const PRIMARY_NAV: NavItem[] = [
  { href: "/briefs", label: "Briefs", icon: FileBarChart2Icon, roles: DESK },
  { href: "/inbox", label: "Inbox", icon: InboxIcon, roles: ALL },
  { href: "/data", label: "Data", icon: BoxesIcon, roles: DESK },
  { href: "/tasks", label: "Tasks", icon: ClipboardListIcon, roles: ["manager"] },
  { href: "/shop", label: "Shop", icon: StoreIcon, roles: ["shop_staff"] },
];

export const MORE_NAV: NavItem[] = [
  { href: "/outbox", label: "Outbox", icon: MailIcon, roles: ["manager"] },
  { href: "/runs", label: "Agent runs", icon: ActivityIcon, roles: ["manager"] },
  { href: "/settings", label: "Settings", icon: SettingsIcon, roles: DESK },
];

export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

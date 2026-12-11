"use client";

/*
 * Presentation adapted from Aceraa's UserMenu, itself from nao's SidebarUserMenu and Avatar
 * (getnao/nao apps/frontend/src/components/sidebar-user-menu.tsx, ui/avatar.tsx @ 8cab258… ·
 * Copyright 2025 nao Labs · Apache-2.0 · see /licenses/NAO-APACHE-2.0.txt).
 */
import { useQueryClient } from "@tanstack/react-query";
import { LogOutIcon, SlidersVerticalIcon, UsersIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ROLE_LABEL, useEmployee } from "@/features/session/session-context";
import { cn } from "@/lib/utils/cn";

const AVATAR_COLORS = ["bg-red-500", "bg-orange-500", "bg-amber-500", "bg-lime-500", "bg-green-500", "bg-emerald-500", "bg-teal-500", "bg-cyan-500", "bg-sky-500", "bg-blue-500", "bg-indigo-500", "bg-violet-500", "bg-purple-500", "bg-fuchsia-500", "bg-pink-500", "bg-rose-500"];

function colorFor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]!;
}

export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]!.toUpperCase()).join("");
}

export function UserAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex size-8 shrink-0 select-none items-center justify-center rounded-full text-sm font-medium text-white", colorFor(name), className)}>
      {initialsOf(name)}
    </span>
  );
}

export function UserMenu({ collapsed }: { collapsed: boolean }) {
  const employee = useEmployee();
  const router = useRouter();
  const queryClient = useQueryClient();
  const signOut = async () => {
    await fetch("/api/session", { method: "DELETE" });
    queryClient.clear();
    router.push("/login");
    router.refresh();
  };
  const subtitle = `${ROLE_LABEL[employee.role]}${employee.locationName ? ` · ${employee.locationName}` : ""}`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "group/user flex w-full cursor-pointer items-center rounded-lg text-left outline-none transition-[background-color,padding] duration-300 hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-ring data-[state=open]:bg-sidebar-accent",
          collapsed ? "size-9 justify-center" : "p-2",
        )}
        aria-label="Account"
      >
        <UserAvatar name={employee.name} className={collapsed ? "size-7 text-xs" : undefined} />
        {collapsed ? null : (
          <>
            <span className="ml-2 flex h-8 min-w-0 flex-1 flex-col justify-center">
              <span className="truncate text-sm leading-4 font-medium text-foreground">{employee.name}</span>
              <span className="truncate text-xs text-muted-foreground">{subtitle}</span>
            </span>
            <SlidersVerticalIcon className="size-4 text-muted-foreground group-hover/user:text-foreground" aria-hidden />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={collapsed ? "right" : "top"} align="start" className="min-w-56">
        <DropdownMenuLabel>
          <span className="block text-sm text-foreground">{employee.name}</span>
          <span className="block text-xs font-normal text-muted-foreground">{subtitle}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/login")}>
          <UsersIcon /> Switch user
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOutIcon /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

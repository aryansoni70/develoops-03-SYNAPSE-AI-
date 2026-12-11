"use client";

import { useQuery } from "@tanstack/react-query";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { notificationQueries } from "../api/notifications.api";

/** A toast when a new notification arrives while the person is on another page (docs/08). */
export function NotificationToaster() {
  const { data } = useQuery(notificationQueries.unread());
  const pathname = usePathname();
  const router = useRouter();
  const seen = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!data) return;
    const latest = data.latest?.id ?? null;
    if (seen.current !== undefined && latest && latest !== seen.current && pathname !== "/inbox") {
      const item = data.latest!;
      toast(item.title, { description: item.body.slice(0, 140), action: { label: "Open", onClick: () => router.push(item.link ?? "/inbox") } });
    }
    seen.current = latest;
  }, [data, pathname, router]);
  return null;
}

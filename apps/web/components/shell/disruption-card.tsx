"use client";

/*
 * Visual recipe of nao's sidebar promo card ("Start using your data", brand gradient, white text,
 * "Set up →" pill) from the reference video; content is ours: the active disruption or a call to record one.
 */
import { useQuery } from "@tanstack/react-query";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { disruptionQueries } from "@/features/disruptions/api/disruptions.api";
import { useAppUi } from "@/stores/app-ui.store";
import { cn } from "@/lib/utils/cn";

export function DisruptionCard({ className, onNavigate }: { className?: string; onNavigate?: () => void }) {
  const { data } = useQuery({ ...disruptionQueries.list("active"), retry: false });
  const setOpen = useAppUi(s => s.setRecordDisruptionOpen);
  const active = data?.[0];

  return (
    <div className={cn("relative overflow-hidden rounded-xl bg-[image:var(--gradient-brand)] p-4 text-white shadow-sm", className)}>
      <svg aria-hidden className="pointer-events-none absolute inset-0 size-full opacity-25" preserveAspectRatio="none" viewBox="0 0 200 120">
        <path d="M120 0 L160 120 M150 0 L190 120 M60 0 L20 120" stroke="white" strokeWidth="18" strokeOpacity="0.25" fill="none" />
      </svg>
      {active ? (
        <div className="relative">
          <p className="text-[11px] font-medium tracking-wide uppercase opacity-80">Active disruption{data && data.length > 1 ? ` · ${data.length}` : ""}</p>
          <p className="mt-1 line-clamp-2 text-[17px] leading-snug font-semibold">{active.title}</p>
          <div className="mt-3 flex justify-end">
            <Link
              href={active.conversationId ? `/?c=${active.conversationId}&brief=${active.id}` : `/?brief=${active.id}`}
              onClick={onNavigate}
              className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-[13px] font-medium backdrop-blur transition-colors hover:bg-white/25"
            >
              Open brief <ArrowRightIcon className="size-3.5" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="relative">
          <p className="text-[20px] leading-tight font-semibold">Supply looks steady</p>
          <p className="mt-1.5 text-[13px] leading-snug opacity-85">Record a supplier pause, a late truck or a budget cut to see what breaks.</p>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              onClick={() => {
                onNavigate?.();
                setOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-[13px] font-medium backdrop-blur transition-colors hover:bg-white/25"
            >
              Record disruption <ArrowRightIcon className="size-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

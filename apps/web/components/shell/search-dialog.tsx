"use client";

import { useQuery } from "@tanstack/react-query";
import { MessageSquareIcon, SearchIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { chatQueries } from "@/features/chat/api/chat.api";
import { useAppUi } from "@/stores/app-ui.store";
import { formatTimeAgoShort } from "@/lib/utils/format-time";

/** Ctrl+K: find a past conversation by title. */
export function SearchDialog() {
  const open = useAppUi(s => s.searchOpen);
  const setOpen = useAppUi(s => s.setSearchOpen);
  const [query, setQuery] = useState("");
  const router = useRouter();
  const { data } = useQuery({ ...chatQueries.list(), enabled: open, retry: false });
  const results = useMemo(() => (data ?? []).filter(c => (c.title ?? "").toLowerCase().includes(query.trim().toLowerCase())).slice(0, 20), [data, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-w-lg gap-0 p-0" showClose={false}>
        <DialogTitle className="sr-only">Search chats</DialogTitle>
        <div className="flex items-center gap-2 border-b border-border px-3">
          <SearchIcon className="size-4 text-muted-foreground" />
          <input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Search chats…" aria-label="Search chats" className="h-11 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        </div>
        <ul className="max-h-80 overflow-y-auto p-1">
          {results.map(c => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  router.push(`/?c=${c.id}`);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-accent"
              >
                <MessageSquareIcon className="size-4 text-muted-foreground" />
                <span className="flex-1 truncate">{c.title ?? "Untitled chat"}</span>
                <span className="text-xs text-muted-foreground">{formatTimeAgoShort(c.updatedAt)}</span>
              </button>
            </li>
          ))}
          {data && results.length === 0 ? <li className="p-4 text-center text-sm text-muted-foreground">No chats found.</li> : null}
        </ul>
      </DialogContent>
    </Dialog>
  );
}

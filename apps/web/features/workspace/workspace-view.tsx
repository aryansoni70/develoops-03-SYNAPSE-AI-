"use client";

import { useCallback, useRef, type ReactNode } from "react";
import { BriefPanel } from "@/features/brief/brief-panel";
import { useBriefParams } from "@/features/brief/use-brief-params";
import { cn } from "@/lib/utils/cn";
import { useAppUi } from "@/stores/app-ui.store";

/** nao chat + story layout: chat column on the left, brief panel on the right (resizable). */
export function WorkspaceView({ chat }: { chat: ReactNode }) {
  const { brief } = useBriefParams();
  const chatWidth = useAppUi(s => s.chatWidth);
  const setChatWidth = useAppUi(s => s.setChatWidth);
  const container = useRef<HTMLDivElement>(null);

  const startDrag = useCallback((event: React.PointerEvent) => {
    event.preventDefault();
    const left = container.current?.getBoundingClientRect().left ?? 0;
    const move = (e: PointerEvent) => setChatWidth(e.clientX - left);
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, [setChatWidth]);

  const open = Boolean(brief);
  return (
    <div ref={container} className="flex h-full min-h-0">
      <div
        className={cn("relative flex min-h-0 min-w-0 flex-col", open ? "hidden md:flex md:shrink-0" : "flex-1")}
        style={open ? { width: chatWidth } : undefined}
      >
        {chat}
      </div>
      {open ? (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize chat and brief"
            tabIndex={0}
            onPointerDown={startDrag}
            onKeyDown={e => {
              if (e.key === "ArrowLeft") setChatWidth(chatWidth - 24);
              if (e.key === "ArrowRight") setChatWidth(chatWidth + 24);
            }}
            className="group relative hidden w-2 shrink-0 cursor-col-resize items-center justify-center outline-none md:flex"
          >
            <span className="h-8 w-1 rounded-full bg-border transition-colors group-hover:bg-muted-foreground/40 group-focus-visible:bg-ring" />
          </div>
          <BriefPanel className="min-w-0 flex-1 md:min-w-[560px]" />
        </>
      ) : null}
    </div>
  );
}

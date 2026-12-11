"use client";

import { ArrowRightIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { UserAvatar } from "@/components/shell/user-menu";
import { Spinner } from "@/components/ui/spinner";
import { messageOf } from "@/lib/api/api-error";
import { ROLE_LABEL } from "@/features/session/session-context";
import type { EmployeeRole } from "@sto/shared";

export interface SignInEmployee {
  id: string;
  name: string;
  role: EmployeeRole;
  locationName: string | null;
  onShift: boolean;
}

export function SignInCards({ employees }: { employees: SignInEmployee[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);

  const signIn = async (id: string) => {
    setPending(id);
    try {
      const response = await fetch("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ employeeId: id }) });
      const body = (await response.json()) as { home?: string; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not sign in.");
      router.push(body.home ?? "/");
      router.refresh();
    } catch (error) {
      toast.error(messageOf(error));
      setPending(null);
    }
  };

  if (!employees.length) return <p className="text-center text-sm text-muted-foreground">No employees yet. Run <code>pnpm db:setup</code> or import employees.</p>;

  return (
    <ul className="grid gap-2 sm:grid-cols-2">
      {employees.map(e => (
        <li key={e.id}>
          <button
            type="button"
            onClick={() => void signIn(e.id)}
            disabled={pending !== null}
            className="group flex w-full items-center gap-3 rounded-xl border border-border bg-card p-3 text-left transition-colors hover:border-primary/40 hover:bg-panel focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60"
          >
            <UserAvatar name={e.name} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{e.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {ROLE_LABEL[e.role]}
                {e.locationName ? ` · ${e.locationName}` : ""}
                {e.onShift ? "" : " · off shift"}
              </span>
            </span>
            {pending === e.id ? <Spinner /> : <ArrowRightIcon className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />}
          </button>
        </li>
      ))}
    </ul>
  );
}

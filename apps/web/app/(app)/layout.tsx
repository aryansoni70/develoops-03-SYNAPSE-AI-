import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { RecordDisruptionDialog } from "@/features/disruptions/components/record-disruption-dialog";
import { getSession } from "@/lib/server/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const employee = await getSession();
  if (!employee) redirect("/login");
  return (
    <AppShell
      employee={{ id: employee.id, name: employee.name, role: employee.role, locationId: employee.locationId, locationName: employee.locationName, email: employee.email }}
      overlays={employee.role === "manager" || employee.role === "purchasing" ? <RecordDisruptionDialog /> : null}
    >
      {children}
    </AppShell>
  );
}

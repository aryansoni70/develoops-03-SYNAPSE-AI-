import { redirect } from "next/navigation";
import { Suspense } from "react";
import { WorkspacePage } from "@/features/workspace/workspace-page";
import { getSession, homeFor } from "@/lib/server/session";

export default async function Page() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (homeFor(employee.role) !== "/") redirect(homeFor(employee.role));
  return (
    <Suspense>
      <WorkspacePage />
    </Suspense>
  );
}

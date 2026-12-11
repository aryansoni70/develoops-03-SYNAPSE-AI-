import { redirect } from "next/navigation";
import { Suspense } from "react";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { DataTabs } from "@/features/data/components/data-tabs";
import { getSession, WORKSPACE_ROLES } from "@/lib/server/session";

export default async function DataPage() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (!WORKSPACE_ROLES.includes(employee.role)) redirect("/inbox");
  return (
    <PageContainer size="wide">
      <PageHeader title="Data" description="Every table the planner reads. Edits apply immediately and update the brief." />
      <Suspense>
        <DataTabs />
      </Suspense>
    </PageContainer>
  );
}

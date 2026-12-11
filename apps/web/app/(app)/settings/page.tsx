import { redirect } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { SettingsView } from "@/features/settings/components/priority-weights";
import { getSession, WORKSPACE_ROLES } from "@/lib/server/session";

export default async function SettingsPage() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (!WORKSPACE_ROLES.includes(employee.role)) redirect("/inbox");
  return (
    <PageContainer>
      <PageHeader title="Settings" description="Budget, default strategy and how customers are prioritised." />
      <SettingsView />
    </PageContainer>
  );
}

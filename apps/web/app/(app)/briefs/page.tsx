import { redirect } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { BriefsList } from "@/features/brief/components/briefs-list";
import { getSession, WORKSPACE_ROLES } from "@/lib/server/session";

export default async function BriefsPage() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (!WORKSPACE_ROLES.includes(employee.role)) redirect("/inbox");
  return (
    <PageContainer size="narrow">
      <PageHeader title="Briefs" description="One brief per disruption. Open one to see its impact, orders, options and plans." />
      <BriefsList />
    </PageContainer>
  );
}

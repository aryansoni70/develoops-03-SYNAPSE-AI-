import { redirect } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { RunsView } from "@/features/observability/runs-view";
import { getSession } from "@/lib/server/session";

export default async function RunsPage() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (employee.role !== "manager") redirect("/inbox");
  return (
    <PageContainer size="narrow">
      <PageHeader title="Agent runs" description="What the planner did behind each reply: steps, tools, time, tokens and your thumbs." />
      <RunsView />
    </PageContainer>
  );
}

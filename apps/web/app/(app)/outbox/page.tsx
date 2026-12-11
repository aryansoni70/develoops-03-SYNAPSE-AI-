import { redirect } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { OutboxList } from "@/features/outbox/outbox-list";
import { getSession } from "@/lib/server/session";

export default async function OutboxPage() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (employee.role !== "manager") redirect("/inbox");
  return (
    <PageContainer size="narrow">
      <PageHeader title="Outbox" description="Every email the app sent or recorded." />
      <OutboxList />
    </PageContainer>
  );
}

import { redirect } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { TaskBoard } from "@/features/tasks/task-board";
import { getSession } from "@/lib/server/session";

export default async function TasksPage() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (employee.role !== "manager") redirect("/inbox");
  return (
    <PageContainer size="wide">
      <PageHeader title="Tasks" description="Every task from approved plans. Reassign or cancel from a card." />
      <TaskBoard />
    </PageContainer>
  );
}

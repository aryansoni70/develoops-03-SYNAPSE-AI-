import { Suspense } from "react";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { InboxList } from "@/features/inbox/components/inbox-list";

export default function InboxPage() {
  return (
    <PageContainer size="narrow">
      <PageHeader title="Inbox" description="Your tasks and updates. Open a task to read it and reply." />
      <Suspense>
        <InboxList />
      </Suspense>
    </PageContainer>
  );
}

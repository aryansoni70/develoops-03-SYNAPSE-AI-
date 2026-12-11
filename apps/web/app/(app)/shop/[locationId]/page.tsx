import { getDb, eq, locations } from "@sto/db";
import { notFound, redirect } from "next/navigation";
import { PageContainer, PageHeader } from "@/components/shell/page";
import { ShopView } from "@/features/shop/shop-view";
import { getSession } from "@/lib/server/session";

export default async function ShopPage({ params }: { params: Promise<{ locationId: string }> }) {
  const employee = await getSession();
  if (!employee) redirect("/login");
  const { locationId } = await params;
  if (employee.role === "shop_staff" && employee.locationId !== locationId) redirect(`/shop/${employee.locationId}`);
  if (employee.role !== "shop_staff" && employee.role !== "manager" && employee.role !== "purchasing") redirect("/inbox");
  const [location] = await (await getDb()).select().from(locations).where(eq(locations.id, locationId));
  if (!location) notFound();
  return (
    <PageContainer>
      <PageHeader title={location.name} description="Orders, incoming stock and who to call." />
      <ShopView locationId={locationId} />
    </PageContainer>
  );
}

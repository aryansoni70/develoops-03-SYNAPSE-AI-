import { asc, eq, getDb, locations } from "@sto/db";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/server/session";

/** `/shop` → the signed-in shop's page, or the first shop for desk roles. */
export default async function ShopIndex() {
  const employee = await getSession();
  if (!employee) redirect("/login");
  if (employee.locationId && employee.role === "shop_staff") redirect(`/shop/${employee.locationId}`);
  const [first] = await (await getDb()).select({ id: locations.id }).from(locations).where(eq(locations.kind, "shop")).orderBy(asc(locations.id)).limit(1);
  redirect(first ? `/shop/${first.id}` : "/");
}

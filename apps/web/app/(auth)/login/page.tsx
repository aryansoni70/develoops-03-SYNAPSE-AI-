import { asc, employees, eq, getDb, locations } from "@sto/db";
import { LogoMark } from "@/components/brand/logo-mark";
import { SignInCards } from "@/features/session/components/sign-in-cards";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

const ROLE_ORDER = ["manager", "purchasing", "warehouse_supervisor", "driver", "shop_staff"];

export default async function LoginPage() {
  const db = await getDb();
  const rows = await db
    .select({ id: employees.id, name: employees.name, role: employees.role, onShift: employees.onShift, locationName: locations.name })
    .from(employees)
    .leftJoin(locations, eq(locations.id, employees.locationId))
    .orderBy(asc(employees.name));
  rows.sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-2xl">
        <div className="mb-8 flex flex-col items-center text-center">
          <LogoMark size={32} />
          <h1 className="mt-4 text-[28px] font-normal tracking-[-0.01em]">Sign in as</h1>
          <p className="mt-1 text-sm text-muted-foreground">Pick a person to see the planner the way they do.</p>
        </div>
        <SignInCards employees={rows} />
        <p className="mt-6 text-center text-xs text-muted-foreground">Demo sign-in. No passwords.</p>
      </div>
    </main>
  );
}

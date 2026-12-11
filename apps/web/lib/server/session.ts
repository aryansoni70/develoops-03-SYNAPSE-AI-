import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { eq, employees, getDb, locations } from "@sto/db";
import type { EmployeeRole } from "@sto/shared";
import { forbidden, unauthorized } from "@/lib/http";

export const SESSION_COOKIE = "sto_session";

export interface SessionEmployee {
  id: string;
  name: string;
  role: EmployeeRole;
  locationId: string | null;
  locationName: string | null;
  email: string | null;
  onShift: boolean;
}

function secret(): string {
  const value = process.env.AUTH_SECRET;
  if (!value || value.length < 32) throw new Error("AUTH_SECRET must be set to at least 32 characters (see .env.example).");
  return value;
}

export function signSession(employeeId: string): string {
  return `${employeeId}.${createHmac("sha256", secret()).update(employeeId).digest("base64url")}`;
}

export function verifySession(token: string | undefined | null): string | null {
  if (!token) return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const id = token.slice(0, dot);
  const expected = Buffer.from(signSession(id));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given) ? id : null;
}

export async function loadEmployee(id: string): Promise<SessionEmployee | null> {
  const db = await getDb();
  const [row] = await db
    .select({ id: employees.id, name: employees.name, role: employees.role, locationId: employees.locationId, email: employees.email, onShift: employees.onShift, locationName: locations.name })
    .from(employees)
    .leftJoin(locations, eq(locations.id, employees.locationId))
    .where(eq(employees.id, id));
  return row ?? null;
}

/** The signed-in employee, or null. Reads the cookie from the request (route handlers and server components). */
export async function getSession(): Promise<SessionEmployee | null> {
  const store = await cookies();
  const id = verifySession(store.get(SESSION_COOKIE)?.value);
  return id ? loadEmployee(id) : null;
}

export async function requireSession(): Promise<SessionEmployee> {
  const session = await getSession();
  if (!session) throw unauthorized();
  return session;
}

export async function requireRole(...roles: EmployeeRole[]): Promise<SessionEmployee> {
  const session = await requireSession();
  if (!roles.includes(session.role)) throw forbidden(`Only ${roles.map(r => r.replace("_", " ")).join(" or ")} can do this.`);
  return session;
}

export const WORKSPACE_ROLES: EmployeeRole[] = ["manager", "purchasing"];

/** Where each role lands after sign-in. */
export function homeFor(role: EmployeeRole): string {
  return WORKSPACE_ROLES.includes(role) ? "/" : "/inbox";
}

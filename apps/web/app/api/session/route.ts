import { NextResponse } from "next/server";
import { z } from "zod";
import { handle, notFound, parseBody } from "@/lib/http";
import { getSession, homeFor, loadEmployee, SESSION_COOKIE, signSession } from "@/lib/server/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return handle("GET /api/session", async () => NextResponse.json({ employee: await getSession() }));
}

/** Demo sign-in: no password, any employee. */
export function POST(request: Request) {
  return handle("POST /api/session", async () => {
    const { employeeId } = await parseBody(request, z.object({ employeeId: z.string().min(1).max(64) }));
    const employee = await loadEmployee(employeeId);
    if (!employee) throw notFound(`No employee ${employeeId}.`);
    const response = NextResponse.json({ employee, home: homeFor(employee.role) });
    response.cookies.set(SESSION_COOKIE, signSession(employee.id), {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 30,
    });
    return response;
  });
}

export function DELETE() {
  return handle("DELETE /api/session", async () => {
    const response = NextResponse.json({ ok: true });
    response.cookies.delete(SESSION_COOKIE);
    return response;
  });
}

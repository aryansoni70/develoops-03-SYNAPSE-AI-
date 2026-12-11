import "server-only";
import { NextResponse } from "next/server";
import { handle, readJson } from "@/lib/http";
import { entityRoles, listEntity, patchEntity, type EntityName } from "./entities";
import { requireRole, requireSession } from "./session";

/** GET list + PATCH one for a data tab; each route file is a one-liner over this. */
export function entityCollection(name: EntityName) {
  return {
    GET: () => handle(`GET /api/${name}`, async () => {
      await requireSession();
      return NextResponse.json(await listEntity(name));
    }),
  };
}

export function entityItem(name: EntityName) {
  return {
    PATCH: (request: Request, { params }: { params: Promise<{ id: string }> }) => handle(`PATCH /api/${name}/:id`, async () => {
      const employee = await requireRole(...entityRoles(name));
      const id = decodeURIComponent((await params).id);
      const result = await patchEntity(name, id, await readJson(request), employee.id);
      return NextResponse.json({ row: result.value, dataVersion: result.dataVersion, staleRecommendations: result.staleRecommendations });
    }),
  };
}

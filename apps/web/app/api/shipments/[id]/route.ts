import { entityItem } from "@/lib/server/entity-routes";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
/** An edit can start a `data.changed` agent run after the response: keep the function alive for a turn. */
export const maxDuration = 300;
export const { PATCH } = entityItem("shipments");

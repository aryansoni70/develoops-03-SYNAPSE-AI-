import { Badge } from "@/components/ui/badge";

/** covered / at risk / late by N h / not filled. */
export function OrderStatus({ state, atRisk, lateByHours }: { state: "covered" | "late" | "not_filled"; atRisk: boolean; lateByHours: number | null }) {
  if (!atRisk) return <Badge variant="success">Covered</Badge>;
  if (state === "late" && lateByHours !== null) return <Badge variant="warning">Late by {Math.round(lateByHours)} h</Badge>;
  if (state === "not_filled") return <Badge variant="danger">Not filled</Badge>;
  return <Badge variant="danger">At risk</Badge>;
}

export function TierBadge({ tier }: { tier: string }) {
  return <Badge variant={tier === "strategic" ? "accent" : tier === "key" ? "outline" : "neutral"} className="capitalize">{tier}</Badge>;
}

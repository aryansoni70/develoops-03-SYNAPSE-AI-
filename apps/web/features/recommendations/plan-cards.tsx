"use client";

import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { recommendationQueries } from "./api/recommendations.api";
import { RecommendationCard } from "./recommendation-card";

/** The Plans tab's cards for this disruption (or this chat): open ones first, older ones folded. */
export function PlanCards({ disruptionId }: { disruptionId: string | null }) {
  const conversationId = useSearchParams().get("c");
  const filters = disruptionId ? { disruption: disruptionId } : { conversation: conversationId };
  const list = useQuery({ ...recommendationQueries.list(filters), enabled: Boolean(disruptionId || conversationId) });
  const [showOld, setShowOld] = useState(false);
  const cards = list.data ?? [];
  if (!cards.length) return null;
  const current = cards.filter(c => c.status === "draft" || c.status === "stale" || c.status === "approved");
  const old = cards.filter(c => !current.includes(c));
  return (
    <section className="space-y-3" data-testid="plan-cards">
      <h3 className="text-[13px] font-medium text-muted-foreground">Plan cards</h3>
      {current.map(c => <RecommendationCard key={c.id} id={c.id} variant="full" />)}
      {old.length ? (
        <>
          <Button size="sm" variant="ghost" onClick={() => setShowOld(v => !v)}>{showOld ? "Hide" : "Show"} {old.length} earlier plan{old.length === 1 ? "" : "s"}</Button>
          {showOld ? old.map(c => <RecommendationCard key={c.id} id={c.id} variant="full" />) : null}
        </>
      ) : null}
    </section>
  );
}

"use client";

import { ChartColumn, HandHeart, Landmark, Send } from "lucide-react";
import { KpiBand, LinkButton, Panel } from "@/components/ui";
import { useStaffRoutes } from "@/components/shell/staff-area";
import type { OwnerDashboard } from "@/lib/types";
import { periodText } from "./owner-ui";

/**
 * Renewal evidence that no section below shows: plan status, release follow-through and at-risk
 * students with an intervention. Cost and measured interventions live in their own sections.
 */
export function GovernanceSummary({ data }: { data: OwnerDashboard }) {
  const staff = useStaffRoutes();
  const period = periodText(data.period?.first, data.period?.last) ?? "No graded period yet";
  const release = data.release ?? null;
  const released = release ? release.sheets_released : data.totals.released;
  const late = release?.sheets_provisional_over_7d ?? 0;
  const atRisk = data.at_risk_students ?? [];
  const waiting = atRisk.filter((s) => !s.actioned).length;
  return (
    <Panel id="evidence" title="Pilot evidence" icon={Landmark} description={period} className="scroll-mt-20"
      action={<LinkButton href={`${staff.owner}${data.scope_branch_id == null ? "" : `?branch_id=${data.scope_branch_id}`}#branches`} size="sm" icon={ChartColumn}>Compare branches on Dashboard</LinkButton>}>
      <KpiBand label="Pilot review evidence" items={[
        { label: "Pilot stage", value: "Pre-MVP", caption: "Demo · no contract or payment recorded", icon: Landmark },
        { label: "Reports released", value: released, unit: `of ${released + (release ? release.sheets_provisional : data.totals.provisional)}`,
          caption: late ? `${late} waiting more than 7 days` : "None waiting more than 7 days", captionTone: late ? "warn" : "neutral", icon: Send },
        { label: "At-risk students with an intervention", value: atRisk.length - waiting, unit: `of ${atRisk.length}`,
          caption: waiting ? `${waiting} with no action yet` : "Every at-risk student has one since their latest test", captionTone: waiting ? "warn" : "neutral", icon: HandHeart },
      ]} />
    </Panel>
  );
}

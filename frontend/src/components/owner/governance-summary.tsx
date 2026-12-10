"use client";

import { ChartColumn, ClipboardCheck, Coins, Landmark, Send } from "lucide-react";
import { KpiBand, LinkButton, Panel } from "@/components/ui";
import { PLAN_STATUS } from "@/components/account/format";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { inr } from "@/lib/format";
import type { OwnerDashboard } from "@/lib/types";
import { sheetCost } from "./cost-panel";
import { periodText } from "./owner-ui";

/** Renewal evidence: plan status, release follow-through, measured interventions and cost per sheet. */
export function GovernanceSummary({ data }: { data: OwnerDashboard }) {
  const staff = useStaffRoutes();
  const improved = (data.faculty ?? []).reduce((sum, f) => sum + (f.actions_improved ?? 0), 0);
  const period = periodText(data.period?.first, data.period?.last) ?? "No graded period yet";
  const release = data.release ?? null;
  const released = release ? release.sheets_released : data.totals.released;
  const late = release?.sheets_provisional_over_7d ?? 0;
  const cost = sheetCost(data);
  return (
    <Panel id="evidence" title="Pilot evidence" icon={Landmark} description={period} className="scroll-mt-20"
      action={<LinkButton href={`${staff.owner}${data.scope_branch_id == null ? "" : `?branch_id=${data.scope_branch_id}`}#branches`} size="sm" icon={ChartColumn}>Compare branches on Dashboard</LinkButton>}>
      <KpiBand label="Pilot review evidence" items={[
        { label: "Pilot stage", value: PLAN_STATUS.stage, caption: PLAN_STATUS.commercial, icon: Landmark },
        { label: "Reports released", value: released, unit: `of ${released + (release ? release.sheets_provisional : data.totals.provisional)}`,
          caption: late ? `${late} waiting more than 7 days` : "None waiting more than 7 days", captionTone: late ? "warn" : "neutral", icon: Send },
        { label: "Interventions measured", value: data.interventions?.measured ?? 0, caption: `${improved} students improved after an action`, icon: ClipboardCheck },
        { label: "Cost per graded sheet", value: cost.perSheet === null ? "—" : inr(cost.perSheet),
          caption: `Target ${inr(cost.target)}${cost.perSheet === null ? "" : cost.over ? " · over target" : " · within target"}`, captionTone: cost.over ? "bad" : "neutral", icon: Coins },
      ]} />
    </Panel>
  );
}

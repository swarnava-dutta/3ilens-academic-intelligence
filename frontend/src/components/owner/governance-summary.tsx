"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { Download, FileSpreadsheet, HandHeart, Landmark, Send, ClipboardCheck } from "lucide-react";
import { KpiBand } from "@/components/ui/kpi-band";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { btn } from "@/components/ui/styles";
import { bundleZipUrl } from "@/lib/api";
import type { OwnerDashboard } from "@/lib/types";
import { cn } from "@/lib/utils";
import { clockText } from "./owner-ui";

export function GovernanceSummary({ data }: { data: OwnerDashboard }) {
  return (
    <KpiBand
      label="Governance & renewal"
      intro={{ title: "Governance summary", description: "Graded institute evidence" }}
      items={[
        { label: "Released reports", value: data.totals.released, icon: Send, caption: `As of ${clockText(data.generated_at)}` },
        { label: "Intervention backlog", value: data.interventions?.pending ?? 0, icon: HandHeart, caption: "Awaiting a later test", href: "?tab=interventions" },
        { label: "Actions with submitted assessment", value: data.interventions?.measured ?? 0, icon: ClipboardCheck, caption: "Evidence‑backed only" },
      ]}
    />
  );
}

export function GovernanceExports() {
  const staff = useStaffRoutes();
  return (
    <Panel title="Weekly / monthly governance" icon={Landmark}>
      <div className="flex min-w-0 flex-wrap gap-2">
        <a href={bundleZipUrl({})} className={cn(btn.primary, "max-w-full whitespace-nowrap text-left")}>
          <Download className="size-4 shrink-0" aria-hidden />
          Export scoped institute records
        </a>
        <Link href={staff.students()} className={cn(btn.secondary, "max-w-full whitespace-nowrap text-left")}>
          <FileSpreadsheet className="size-4 shrink-0" aria-hidden />
          Export scoped cohort CSV
        </Link>
      </div>
      <Notice className="mt-3">Review cadence, action backlog, missing evidence and adoption. No causal or rank claim.</Notice>
    </Panel>
  );
}

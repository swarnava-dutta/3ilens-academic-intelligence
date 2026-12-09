"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { ClipboardList } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Panel } from "@/components/ui/panel";
import { link, tapTarget } from "@/components/ui/styles";
import { Tag } from "@/components/ui/tag";
import type { OwnerTotals } from "@/lib/types";
import { cn } from "@/lib/utils";

type Operation = { status: string; count: number; tone: "neutral" | "info" | "warn" | "ok" | "bad" };

const columns: DataTableColumn<Operation>[] = [
  { key: "status", header: "Status", cell: (row) => <span className="text-heading">{row.status}</span> },
  { key: "count", header: "Count", align: "right", cell: (row) => <Tag tone={row.count ? row.tone : "neutral"}>{row.count}</Tag> },
];

export function AssessmentOperations({ totals }: { totals: OwnerTotals }) {
  const staff = useStaffRoutes();
  const rows: Operation[] = [
    { status: "Received / Validating / Scoring", count: totals.processing ?? 0, tone: "info" },
    { status: "Needs review", count: totals.human_review ?? 0, tone: "warn" },
    { status: "Ready", count: totals.provisional ?? 0, tone: "info" },
    { status: "Released", count: totals.released ?? 0, tone: "ok" },
    { status: "Failed", count: totals.failed ?? 0, tone: "bad" },
  ];

  return (
    <Panel
      title="Assessment operations"
      icon={ClipboardList}
      description="Sheet counts · processing stages combined"
      flush
    >
      <div className="mx-3 sm:mx-4 min-[1101px]:mx-[11px]">
        <DataTable columns={columns} rows={rows} rowKey={(row) => row.status} caption="Assessment operations by sheet status" dense stack="never" />
      </div>
      <div className="px-3 pb-3 pt-1 sm:px-4 min-[1101px]:px-[11px]">
        <Link href={staff.intake()} className={cn(link, tapTarget)}>Intake &amp; review</Link>
      </div>
    </Panel>
  );
}

"use client";

import { ChevronDown, ChevronUp, CircleX, TriangleAlert } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Button, DataTable, Tag, focusRing, type DataTableColumn, type Tone } from "@/components/ui";
import { routes } from "@/lib/routes";
import type { HistoryEntry, Submission } from "@/lib/types";
import { fmtDate, marks, pct, sheetName, sheetStage, STAGE_LABEL, stageNote, type SheetStage } from "./format";

function reportedTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date) + " IST";
}

/** True when every graded sheet is still provisional (said once above the table, not on each row). */
export function allProvisional(sheets: Submission[]): boolean {
  const graded = sheets.filter((s) => s.status === "COMPLETED");
  return graded.length > 0 && graded.every((s) => s.release_status !== "RELEASED");
}

/** A shared privacy label is stated once when every row has the same origin and sharing scope. */
export function sharedSheetContext(sheets: Submission[]): string | null {
  if (!sheets.length || new Set(sheets.map((s) => `${s.origin}:${Boolean(s.shared_with_institute)}`)).size > 1 || sheets[0].origin !== "student") return null;
  return `Own practice · ${sheets[0].shared_with_institute ? "Shared with your institute" : "Private to you"}`;
}

const STAGE_TONE: Record<SheetStage, Tone> = {
  received: "info",
  validating: "info",
  scoring: "info",
  needs_input: "warn",
  ready: "ok",
  failed: "bad",
};

function ResultCell({ sub, perRowRelease }: { sub: Submission; perRowRelease: boolean }) {
  if (sub.withheld) return <Tag tone="neutral" title="Your institute releases it after checking">Awaiting release</Tag>;
  const stage = sheetStage(sub);
  if (stage === "ready") {
    return (
      <div className="min-w-0">
        <p className="whitespace-nowrap tabular-nums">
          <span className="font-bold text-heading">{marks(sub.total_score)}</span>
          <span className="text-fg-muted">/{marks(sub.total_marks)}</span>
          {sub.percentage !== null ? <span className="ml-2 text-fg-muted">{pct(sub.percentage)}</span> : null}
        </p>
        {perRowRelease && sub.origin !== "student" ? (
          <Tag tone={sub.release_status === "RELEASED" ? "ok" : "neutral"} className="mt-0.5">
            {sub.release_status === "RELEASED" ? "Released" : "Provisional"}
          </Tag>
        ) : null}
      </div>
    );
  }
  const Icon = stage === "failed" ? CircleX : stage === "needs_input" ? TriangleAlert : undefined;
  return (
    <div className="min-w-0">
      <Tag tone={STAGE_TONE[stage]} icon={Icon}>
        {STAGE_LABEL[stage]}
      </Tag>
      <p className="mt-0.5 text-xs text-fg-muted">{stageNote(sub)}</p>
    </div>
  );
}

/**
 * The student's sheets, newest first: the paper, when it came in, and its result or where it is
 * (Received, Validating, Needs input, Scoring, Report ready, Failed). Each row opens the report, which
 * shows the progress until it is ready.
 */
export function SheetsTable({
  sheets,
  history,
  loading = false,
  error,
  empty,
  caption = "Your reports",
  contextInDescription = false,
}: {
  sheets: Submission[] | null;
  history: HistoryEntry[];
  loading?: boolean;
  error?: ReactNode;
  empty?: ReactNode;
  caption?: string;
  contextInDescription?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const listId = useId();
  const newest = sheets ? [...sheets].sort((a, b) => b.created_at.localeCompare(a.created_at)) : null;
  const perRowRelease = !allProvisional(sheets ?? []);
  const context = sharedSheetContext(sheets ?? []);
  const perRowOrigin = new Set((sheets ?? []).map((s) => `${s.origin}:${Boolean(s.shared_with_institute)}`)).size > 1;
  const columns: DataTableColumn<Submission>[] = [
    {
      key: "test",
      header: "Assessment",
      cell: (s) => {
        const baseName = sheetName(s, history);
        const name = s.test_id && !baseName.includes(`(test ${s.test_id})`) ? `Code ${s.test_id} · ${baseName}` : baseName;
        return (
          <div className="min-w-0">
            <p className="line-clamp-2" title={name}>{name}</p>
            {perRowOrigin && s.origin === "student" ? <p className="text-xs text-fg-muted">Own practice · {s.shared_with_institute ? "Shared with your institute" : "Private to you"}</p> : null}
            {s.self_reported_started_at || s.self_reported_finished_at || s.test_conditions ? (
              <details className="relative z-10 mt-1">
                <summary className={`min-h-11 cursor-pointer py-3 text-xs font-semibold text-heading ${focusRing}`}>Self-reported timing</summary>
                <p className="pb-2 text-xs text-fg-muted">
                Self-reported: {s.self_reported_started_at ? `started ${reportedTime(s.self_reported_started_at)}` : "start not provided"}, {s.self_reported_finished_at ? `finished ${reportedTime(s.self_reported_finished_at)}` : "finish not provided"}
                {s.test_conditions ? ` · ${s.test_conditions}` : ""} (not verified)
                </p>
              </details>
            ) : null}
          </div>
        );
      },
      sortValue: (s) => sheetName(s, history),
    },
    {
      key: "date",
      header: "Submitted",
      cell: (s) => fmtDate(s.created_at),
      sortValue: (s) => s.created_at,
      hideBelow: "sm",
      className: "whitespace-nowrap",
    },
    {
      key: "result",
      header: "Result",
      label: "Result",
      cell: (s) => <ResultCell sub={s} perRowRelease={perRowRelease} />,
    },
  ];
  return (
    <div className="min-w-0">
      <div id={listId} className="min-w-0">
      <DataTable
        columns={columns}
        rows={showAll ? newest : newest?.slice(0, 4)}
        rowKey={(s) => s.id}
        rowHref={(s) => routes.student.report(s.id)}
        caption={caption}
        onSortChange={() => setShowAll(true)}
        loading={loading}
        error={error}
        empty={empty}
      />
      </div>
      {newest && newest.length > 4 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft px-3 py-2 sm:px-4">
          <p className="text-xs text-fg-muted">{showAll ? newest.length : 4} of {newest.length} sheets</p>
          <Button size="sm" variant="quiet" className="min-h-11" icon={showAll ? ChevronUp : ChevronDown} aria-expanded={showAll} aria-controls={listId} onClick={() => setShowAll((value) => !value)}>
            {showAll ? "Show fewer" : "View all"}
          </Button>
        </div>
      ) : null}
      {context && !contextInDescription ? <p className="px-4 py-2 text-xs text-fg-muted">{context}</p> : null}
    </div>
  );
}

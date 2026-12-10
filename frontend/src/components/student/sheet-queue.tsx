"use client";

import Link from "next/link";
import { CircleCheck, CircleX, Clock, Files, LoaderCircle, TriangleAlert, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { fmtISTDate } from "@/components/report/format";
import { QuestionPaperUpload, needsQuestionPaper } from "@/components/report/question-paper-upload";
import { DataTable, EmptyState, ErrorState, Panel, Tab, TabList, TabPanel, Tabs, Tag, btn, link, tapTarget, type DataTableColumn } from "@/components/ui";
import type { Tone } from "@/components/ui/styles";
import { SheetStateTag } from "@/components/workspace/sheet-state";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { awaitingRelease, inFlight, marks, pct, sheetStage, stageNote } from "./format";
import type { useSheets } from "./use-student";

export type SheetTab = "all" | "progress" | "action" | "awaiting" | "ready" | "failed";

const TABS: { value: SheetTab; label: string; icon: LucideIcon; tone: Tone }[] = [
  { value: "all", label: "All", icon: Files, tone: "neutral" },
  { value: "progress", label: "In progress", icon: LoaderCircle, tone: "info" },
  { value: "action", label: "Needs action", icon: TriangleAlert, tone: "warn" },
  { value: "awaiting", label: "Awaiting release", icon: Clock, tone: "info" },
  { value: "ready", label: "Report ready", icon: CircleCheck, tone: "ok" },
  { value: "failed", label: "Failed", icon: CircleX, tone: "bad" },
];

const PREVIEW_ROWS = 5;

/**
 * The tab a sheet is listed under. A held sheet needs the student when the question paper is missing
 * or the sheet is their own practice; a teacher's held sheet waits on the teacher, like a result
 * that is not released yet.
 */
function sheetTab(s: Submission): Exclude<SheetTab, "all"> {
  if (inFlight(s)) return "progress";
  const stage = sheetStage(s);
  if (stage === "needs_input") return needsQuestionPaper(s) || s.origin === "student" ? "action" : "awaiting";
  if (awaitingRelease(s)) return "awaiting";
  return stage === "ready" ? "ready" : "failed";
}

/** The faculty queue's chip while a sheet moves through the pipeline, else the sheet's tab as a chip. */
function StatusChip({ s }: { s: Submission }) {
  const where = sheetTab(s);
  if (where === "progress") return <SheetStateTag submission={s} className="shrink-0 whitespace-nowrap" />;
  const t = TABS.find((item) => item.value === where)!;
  return <Tag tone={t.tone} icon={t.icon} className="shrink-0 whitespace-nowrap">{t.label}</Tag>;
}

function Score({ s }: { s: Submission }) {
  if (sheetTab(s) !== "ready" || s.total_score === null) return null;
  const percent = s.percentage ?? (s.total_marks > 0 ? (s.total_score / s.total_marks) * 100 : null);
  return (
    <span className="tabular-nums">
      <span className="text-sm font-semibold text-heading">{marks(s.total_score)}</span>
      <span className="text-xs text-fg-muted">/{marks(s.total_marks)}</span>
      {percent !== null ? <span className="ml-1.5 text-xs text-fg-muted">{pct(percent)}</span> : null}
    </span>
  );
}

/**
 * Intake & review's list of the signed-in student's answer sheets, built like the faculty
 * processing queue: status tabs with counts, then a table with each sheet's status, next step,
 * score and action. With no tab picked it opens on Needs action, else In progress, else All.
 */
export function SheetQueue({ sheets, tab: picked, onTab }: {
  sheets: ReturnType<typeof useSheets>;
  tab: SheetTab | null;
  onTab: (tab: SheetTab) => void;
}) {
  const [expanded, setExpanded] = useState<SheetTab | null>(null);
  const rows = sheets.data ?? [];
  const counts: Record<SheetTab, number> = { all: rows.length, progress: 0, action: 0, awaiting: 0, ready: 0, failed: 0 };
  for (const s of rows) counts[sheetTab(s)] += 1;
  const tab = picked ?? (counts.action ? "action" : counts.progress ? "progress" : "all");
  const visible = tab === "all" ? rows : rows.filter((s) => sheetTab(s) === tab);
  const open = expanded === tab;
  const reload = () => void sheets.reload();

  const columns: DataTableColumn<Submission>[] = [
    {
      key: "paper",
      header: "Paper",
      cell: (s) => (
        <span className="block min-w-0 max-w-[22rem]">
          <span className="line-clamp-2 break-words" title={s.original_filename}>{s.original_filename}</span>
          {s.page_count ? <span className="mt-0.5 block text-xs font-normal text-fg-muted">{plural(s.page_count, "page")}</span> : null}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      stackFull: true,
      cell: (s) => (
        <div className="min-w-0 space-y-1">
          <StatusChip s={s} />
          <p className="max-w-[26rem] text-xs text-fg-muted">{stageNote(s)}</p>
        </div>
      ),
    },
    { key: "score", header: "Score", align: "right", cell: (s) => <Score s={s} /> },
    { key: "uploaded", header: "Uploaded", className: "whitespace-nowrap", cell: (s) => fmtISTDate(s.created_at) },
    {
      key: "action",
      header: <span className="sr-only">Action</span>,
      label: "",
      stackFull: true,
      cell: (s) => {
        if (needsQuestionPaper(s) && !s.is_demo) {
          return <QuestionPaperUpload submissionId={s.id} student onDone={reload} label={`Upload question paper for ${s.original_filename}`} />;
        }
        const ready = sheetTab(s) === "ready";
        return (
          <Link href={routes.student.report(s.id)} className={cn(ready ? btn.secondary : btn.quiet, "px-2 text-xs")} aria-label={`${ready ? "Open report" : "Details"} for ${s.original_filename}`}>
            {ready ? "Open report" : "Details"}
          </Link>
        );
      },
    },
  ];

  return (
    <Panel
      id="sheets"
      icon={Files}
      title="Your answer sheets"
      description={
        <span aria-live="polite">
          {sheets.data && sheets.error ? <span className="font-medium text-warning">Reconnecting. The list shows the last known status.</span> : "Status updates on its own while a sheet is graded."}
        </span>
      }
      action={<Link href={routes.student.reports} className={`${link} ${tapTarget}`}>Open My Results</Link>}
      flush
    >
      <Tabs value={tab} onValueChange={(v) => onTab(v as SheetTab)}>
        <div className="px-3 pb-3">
          <TabList label="Show sheets by status" className="min-w-0 max-[700px]:grid! max-[700px]:grid-cols-2! max-[700px]:gap-2">
            {TABS.map(({ value, label, icon }) => (
              <Tab key={value} value={value} icon={icon} className="max-[700px]:min-h-11! max-[700px]:flex-col! max-[700px]:gap-1! max-[700px]:px-1.5!">
                <span className="inline-flex max-w-full flex-wrap items-center justify-center gap-1">
                  {label}
                  <span className={cn("inline-flex shrink-0 items-center rounded-tag px-1.5 py-0.5 text-xs font-medium tabular-nums", tab === value ? "bg-secondary-foreground/15 text-secondary-foreground" : "bg-border-soft text-fg-muted")}>
                    {sheets.data ? counts[value] : "–"}
                  </span>
                </span>
              </Tab>
            ))}
          </TabList>
        </div>

        <TabPanel value={tab} className="pt-0">
          <DataTable
            columns={columns}
            rows={sheets.data ? (open ? visible : visible.slice(0, PREVIEW_ROWS)) : null}
            rowKey={(s) => s.id}
            caption="Your answer sheets with their status, next step, score and upload date."
            loading={!sheets.data && !sheets.error}
            error={!sheets.data && sheets.error ? <ErrorState what="Could not load your sheets." onRetry={reload} retrying={sheets.loading} detail={errorMessage(sheets.error)} /> : undefined}
            empty={
              rows.length ? (
                <EmptyState title="No sheets with this status." action={<button type="button" className={btn.secondary} onClick={() => onTab("all")}>Show all sheets</button>} />
              ) : (
                <EmptyState title="No answer sheets yet. Add your first one below." />
              )
            }
            className="rounded-none rounded-b-panel sm:[&_td:first-child]:pl-4 sm:[&_td:last-child]:pr-4 sm:[&_th:first-child]:pl-4 sm:[&_th:last-child]:pr-4"
          />
          {visible.length > PREVIEW_ROWS ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-soft px-4 py-3 text-xs text-fg-muted">
              <span>{open ? `All ${visible.length} sheets` : `Showing ${PREVIEW_ROWS} of ${visible.length} sheets`}</span>
              <button type="button" className={btn.secondary} onClick={() => setExpanded(open ? null : tab)} aria-expanded={open}>
                {open ? "Show fewer" : "View all"}
              </button>
            </div>
          ) : null}
        </TabPanel>
      </Tabs>
    </Panel>
  );
}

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
import { onlineTestId } from "@/lib/student-api";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { awaitingRelease, inFlight, sheetStage, stageNote, testName } from "./format";
import type { useSheets } from "./use-student";

export type SheetTab = "progress" | "action" | "awaiting" | "failed";

const TABS: { value: SheetTab; label: string; icon: LucideIcon; tone: Tone }[] = [
  { value: "progress", label: "In progress", icon: LoaderCircle, tone: "info" },
  { value: "action", label: "Needs action", icon: TriangleAlert, tone: "warn" },
  { value: "awaiting", label: "Awaiting release", icon: Clock, tone: "info" },
  { value: "failed", label: "Failed", icon: CircleX, tone: "bad" },
];

const PREVIEW_ROWS = 5;

/**
 * The tab a sheet is listed under, or null once it is a report (My Results lists those). A held sheet
 * needs the student when the question paper is missing or the sheet is their own practice; a
 * teacher's held sheet waits on the teacher, like a result that is not released yet.
 */
function sheetTab(s: Submission): SheetTab | null {
  if (inFlight(s)) return "progress";
  const stage = sheetStage(s);
  if (stage === "needs_input") return needsQuestionPaper(s) || s.origin === "student" ? "action" : "awaiting";
  if (awaitingRelease(s)) return "awaiting";
  return stage === "ready" ? null : "failed";
}

/** Sheets the student uploaded (not online test attempts) that are not reports yet. */
export function queueRows(rows: Submission[]): Submission[] {
  return rows.filter((s) => onlineTestId(s) === null && sheetTab(s) !== null);
}

/** The faculty queue's chip while a sheet moves through the pipeline, else the sheet's tab as a chip. */
function StatusChip({ s }: { s: Submission }) {
  const where = sheetTab(s);
  if (where === "progress") return <SheetStateTag submission={s} className="shrink-0 whitespace-nowrap" />;
  const t = TABS.find((item) => item.value === where)!;
  return <Tag tone={t.tone} icon={t.icon} className="shrink-0 whitespace-nowrap">{t.label}</Tag>;
}

/** "16 reports ready in My Results", the way to every finished sheet. */
function ResultsLink({ rows }: { rows: Submission[] }) {
  const ready = rows.filter((s) => s.status === "COMPLETED" && !awaitingRelease(s)).length;
  return (
    <Link href={routes.student.reports} className={`${link} ${tapTarget}`}>
      {ready ? `${plural(ready, "report")} ready in My Results` : "Open My Results"}
    </Link>
  );
}

/**
 * Intake & review's list of the signed-in student's uploaded sheets until each becomes a report, built
 * like the faculty processing queue: status tabs with counts, then a table with each sheet's status,
 * next step and action. Finished sheets live in My Results; with none in flight the list is one line.
 * With no tab picked it opens on Needs action, else the first tab with sheets.
 */
export function SheetQueue({ sheets, names, tab: picked, onTab }: {
  sheets: ReturnType<typeof useSheets>;
  /** Key id -> paper name, so a sheet has the name My Results gives it. */
  names: Map<number, string> | null;
  tab: SheetTab | null;
  onTab: (tab: SheetTab) => void;
}) {
  const [expanded, setExpanded] = useState<SheetTab | null>(null);
  const all = sheets.data ?? [];
  const rows = queueRows(all);
  const reload = () => void sheets.reload();

  if (sheets.data && !rows.length) {
    return (
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-panel border border-line-soft bg-surface px-4 py-2 text-dense text-fg-muted">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-ok-600" strokeWidth={1.75} />
        <span>{all.length ? "No sheet is being graded or waiting on you." : "No answer sheets yet."}</span>
        {all.length ? <ResultsLink rows={all} /> : null}
      </p>
    );
  }

  const counts: Record<SheetTab, number> = { progress: 0, action: 0, awaiting: 0, failed: 0 };
  for (const s of rows) counts[sheetTab(s)!] += 1;
  const tab = picked ?? (counts.action ? "action" : TABS.find((t) => counts[t.value])?.value ?? "progress");
  const visible = rows.filter((s) => sheetTab(s) === tab);
  const open = expanded === tab;
  const nameOf = (s: Submission) => names?.get(s.rubric_id) ?? testName(s.original_filename);

  const columns: DataTableColumn<Submission>[] = [
    {
      key: "paper",
      header: "Paper",
      cell: (s) => (
        <span className="block min-w-0 max-w-[22rem]">
          <span className="line-clamp-2 break-words" title={nameOf(s)}>{nameOf(s)}</span>
          <span className="mt-0.5 block break-words text-xs font-normal text-fg-muted">
            {[names?.has(s.rubric_id) ? s.original_filename : null, s.page_count ? plural(s.page_count, "page") : null].filter(Boolean).join(" · ")}
          </span>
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
    { key: "uploaded", header: "Uploaded", className: "whitespace-nowrap", cell: (s) => fmtISTDate(s.created_at) },
    {
      key: "action",
      header: <span className="sr-only">Action</span>,
      label: "",
      stackFull: true,
      cell: (s) => needsQuestionPaper(s) && !s.is_demo ? (
        <QuestionPaperUpload submissionId={s.id} student onDone={reload} label={`Upload question paper for ${nameOf(s)}`} />
      ) : (
        <Link href={routes.student.report(s.id)} className={cn(btn.quiet, "px-2 text-xs")} aria-label={`Details for ${nameOf(s)}`}>
          Details
        </Link>
      ),
    },
  ];

  return (
    <Panel
      id="sheets"
      icon={Files}
      title="Your answer sheets"
      description={
        <span aria-live="polite">
          {sheets.data && sheets.error ? <span className="font-medium text-warning">Reconnecting. The list shows the last known status.</span> : "Sheets being graded or waiting. Status updates on its own."}
        </span>
      }
      action={<ResultsLink rows={all} />}
      flush
    >
      <Tabs value={tab} onValueChange={(v) => onTab(v as SheetTab)}>
        <div className="px-3 pb-3">
          <TabList label="Show sheets by status">
            {TABS.map(({ value, label, icon }) => (
              <Tab key={value} value={value} icon={icon}>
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
            caption="Your answer sheets being graded or waiting, with their status, next step and upload date."
            loading={!sheets.data && !sheets.error}
            error={!sheets.data && sheets.error ? <ErrorState what="Could not load your sheets." onRetry={reload} retrying={sheets.loading} detail={errorMessage(sheets.error)} /> : undefined}
            empty={<EmptyState title="No sheets with this status." />}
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

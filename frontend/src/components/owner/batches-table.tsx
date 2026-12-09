"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, ChevronDown, CircleCheck, Clock3, Layers, LoaderCircle, Pencil, TriangleAlert, X } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Notice } from "@/components/ui/notice";
import { Tag } from "@/components/ui/tag";
import { Panel } from "@/components/ui/panel";
import { btn, field, iconBtn, link, nameLink } from "@/components/ui/styles";
import { errorMessage } from "@/lib/api";
import { inr, pct1 } from "@/lib/format";
import type { BatchSummary, OwnerSittingRef, SamePaperComparison } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt, fmtDate, pct } from "./format";
import { UrgencyBar } from "./kpis";
import { ageText, BatchDataTag, ChangeText, dayText, Disclosure, SMALL_GROUP, SmallGroupTag } from "./owner-ui";
import { EmptyNote } from "./states";

const CHANGE_TOOLTIP =
  "Students of the latest whole-class test against the test each sat before, when the papers are comparable (the same test, or full papers over the same subjects). Not the change in the batch average.";
/** The cohort view a batch row describes: every student's latest test in the batch. */
const cohortHref = (staff: ReturnType<typeof staffRoutes>, s: BatchSummary) => `${staff.cohort()}?view=all&batch_id=${s.batch.id}`;
const SMALL = SMALL_GROUP;

function FacultyLeadCell({
  summary,
  onSave,
}: {
  summary: BatchSummary;
  onSave: (batchId: number, lead: string | null) => Promise<void>;
}) {
  const lead = summary.batch.faculty_lead;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = `lead-${summary.batch.id}`;

  function start() {
    setValue(lead ?? "");
    setError(null);
    setEditing(true);
  }

  async function save() {
    const next = value.replace(/\s+/g, " ").trim();
    setSaving(true);
    setError(null);
    setEditing(false); // optimistic: the parent shows the new name right away
    try {
      await onSave(summary.batch.id, next ? next : null);
    } catch (err) {
      setError(`Not saved, the previous name is back: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setEditing(false);
    }
  }

  if (editing) {
    return (
      <div className="flex min-w-0 max-w-full items-center gap-1 sm:min-w-48">
        <label htmlFor={inputId} className="sr-only">
          Faculty lead for {summary.batch.name}
        </label>
        <input
          id={inputId}
          autoFocus
          maxLength={120}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKey}
          placeholder="e.g. Dr. A. Rao"
          className={cn(field, "sm:h-8")}
        />
        <button type="button" onClick={() => void save()} className={cn(iconBtn, "sm:size-8")} aria-label={`Save faculty lead for ${summary.batch.name}`}>
          <Check className="size-4" strokeWidth={1.75} aria-hidden />
        </button>
        <button type="button" onClick={() => setEditing(false)} className={cn(iconBtn, "sm:size-8")} aria-label="Cancel">
          <X className="size-4" strokeWidth={1.75} aria-hidden />
        </button>
      </div>
    );
  }

  return (
    <div className="min-w-0">
      <div className="flex max-w-48 items-center gap-0.5">
        <span className={cn("min-w-0 truncate whitespace-nowrap text-xs", lead ? "text-fg-muted" : "text-fg-muted italic")} title={lead || "No faculty lead"}>{lead || "No faculty lead"}</span>
        {saving ? <LoaderCircle className="size-3.5 animate-spin text-fg-muted" aria-label="Saving" /> : null}
        <button
          type="button"
          onClick={start}
          className={cn(iconBtn, "sm:size-7")}
          aria-label={`Edit faculty lead for ${summary.batch.name}`}
          title="Edit faculty lead"
        >
          <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      {error ? (
        <p role="alert" className="mt-1 max-w-56 text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function graded(s: BatchSummary): number {
  return s.students_graded ?? s.students;
}

/** Same-student change with its n, or why there is none. */
function BatchChange({ s, compact = false }: { s: BatchSummary; compact?: boolean }) {
  const p = s.progress;
  const none = <span className="text-xs text-fg-muted">No repeat test</span>;
  if (p) {
    if ((p.students === 0 || p.mean_change === null) && p.not_comparable) {
      return (
        <span className="text-xs text-fg-muted" title={CHANGE_TOOLTIP}>
          {p.not_comparable} re-tested, not comparable
        </span>
      );
    }
    if (p.students === 0 || p.mean_change === null) return none;
    if (p.students < SMALL) {
      return (
        <span className="inline-flex flex-wrap items-center gap-1 text-xs text-fg-muted" title={CHANGE_TOOLTIP}>
          <SmallGroupTag n={p.students} /> {p.students} of {graded(s)} re-tested
        </span>
      );
    }
  } else if (s.trend_delta_pct === null) {
    return none;
  }
  return (
    <span title={CHANGE_TOOLTIP}>
      <ChangeText value={p ? p.mean_change : s.trend_delta_pct} suffix="" className="font-medium" />
      {p ? (
        <span className={cn("text-xs text-fg-muted", compact ? "block" : "ml-1")}>
          {p.students} of {graded(s)}
        </span>
      ) : null}
      <span className="sr-only"> ({CHANGE_TOOLTIP})</span>
    </span>
  );
}

function Awaiting({ s }: { s: BatchSummary }) {
  const n = s.awaiting_release ?? s.provisional;
  const old = s.oldest_awaiting_days ?? null;
  const oldestWait = old === null ? null : old < 1 ? ageText(old) : `${Math.round(old)} day${Math.round(old) === 1 ? "" : "s"}`;
  const description = s.awaiting_release === undefined
    ? `${s.released} released of ${s.completed} graded sheets`
    : "Students whose latest report is not released yet";
  return (
    <Tag
      tone={n > 0 ? "warn" : "ok"}
      icon={n > 0 ? Clock3 : CircleCheck}
      className="whitespace-nowrap tabular-nums"
      title={`${description}${n > 0 && oldestWait !== null ? `; oldest waiting ${oldestWait}` : ""}`}
    >
      {n}
    </Tag>
  );
}

function Weakest({ s }: { s: BatchSummary }) {
  if (!s.top_gap_topic) return <span className="text-fg-muted">—</span>;
  return (
    <span title={s.top_gap_students ? `${s.top_gap_students} students, latest test each` : undefined}>
      {s.top_gap_topic}
      {s.top_gap_mastery !== null && s.top_gap_mastery !== undefined ? (
        <span className="ml-1 tabular-nums text-fg-muted">{pct(s.top_gap_mastery)}</span>
      ) : null}
    </span>
  );
}

function Avg({ s, start = false }: { s: BatchSummary; start?: boolean }) {
  const n = graded(s);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", start ? "justify-start" : "justify-end")}>
      <span
        className="font-medium tabular-nums text-heading"
        title={`${pct1(s.average_pct)}, ${n} student${n === 1 ? "" : "s"}, latest test each`}
      >
        {pct1(s.average_pct)}
      </span>
      {n > 0 && n < SMALL ? <SmallGroupTag n={n} /> : null}
    </span>
  );
}

/** "NEET Mixed - Mock 08 (11 Nov)" for the sittings one side of the progress pairs comes from. */
function sittingsText(list: OwnerSittingRef[] | undefined): string | null {
  if (!list || list.length === 0) return null;
  return list
    .map((r) => `${r.test_name} (${dayText(r.date)}${list.length > 1 ? `, ${r.students}` : ""})`)
    .join(" and ");
}

function PreviousSitting({ s }: { s: BatchSummary }) {
  const prev = s.previous_test;
  if (!prev) return <p className="text-fg">None yet</p>;
  const shared = prev.shared_students;
  return (
    <>
      <p className="text-fg">
        {prev.test_name}, {prev.students} students, {dayText(prev.date)}:{" "}
        <span className="tabular-nums">{pct1(prev.average_pct)}</span>
      </p>
      {shared === 0 ? (
        <p className="mt-0.5 text-xs text-warning">Different students from the main test, so not like for like.</p>
      ) : typeof shared === "number" && shared < prev.students ? (
        <p className="mt-0.5 text-xs text-fg-muted">
          {shared} of its {prev.students} students also sat the main test.
        </p>
      ) : null}
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-fg-muted">{label}</dt>
      <dd className="mt-0.5 text-dense">{children}</dd>
    </div>
  );
}

function Details({ s, id }: { s: BatchSummary; id: string }) {
  const staff = useStaffRoutes();
  const main = s.latest_test;
  const exam = s.batch.exam_date ? fmtDate(s.batch.exam_date) : "—";
  const p = s.progress;
  const from = sittingsText(p?.before_sittings);
  const to = sittingsText(p?.after_sittings);
  return (
    <div id={id}>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        <Fact label="Batch">
          <p className="break-words text-fg">{s.batch.name}</p>
        </Fact>
        <Fact label="Faculty lead">
          <p className="break-words text-fg">{s.batch.faculty_lead || "No faculty lead"}</p>
        </Fact>
        <Fact label={s.latest_test_main === false ? "Newest test (no whole-class sitting yet)" : "Main test"}>
          {main ? (
            <p className="text-fg">
              {main.name}, {s.latest_test_students ?? "—"} of {s.students} students, {dayText(s.latest_test_date)}:{" "}
              <span className="tabular-nums">{pct1(s.latest_test_avg_pct)}</span>
            </p>
          ) : (
            <p className="text-fg-muted">—</p>
          )}
          {s.newer_small_sitting ? (
            <p className="mt-0.5 text-xs text-fg-muted">
              Newer: {s.newer_small_sitting.test_name}, {s.newer_small_sitting.students} student
              {s.newer_small_sitting.students === 1 ? "" : "s"}, {dayText(s.newer_small_sitting.date)}
            </p>
          ) : null}
        </Fact>
        <Fact label="Previous whole-class sitting">
          <PreviousSitting s={s} />
        </Fact>
        <Fact label="Re-tested students, each against the test they sat before">
          {p && p.students > 0 ? (
            <>
              <p className="text-fg">
                {p.students} of {graded(s)}: <span className="tabular-nums">{pct1(p.mean_before)}</span> to{" "}
                <span className="tabular-nums">{pct1(p.mean_after)}</span> (<ChangeText value={p.mean_change} suffix=" pts" />
                ); {p.improved} up 5+, {p.declined} down 5+, {p.steady} steady
              </p>
              {from || to ? (
                <p className="mt-0.5 text-xs text-fg-muted">
                  {from ? `From ${from}` : ""}
                  {from && to ? " to " : ""}
                  {to ?? ""}.
                </p>
              ) : null}
              {p.not_comparable ? (
                <p className="mt-0.5 text-xs text-fg-muted">{p.not_comparable} more re-tested on a paper that is not comparable.</p>
              ) : null}
            </>
          ) : p && p.not_comparable ? (
            <p className="text-fg-muted">
              {p.not_comparable} of {graded(s)} re-tested on a paper that is not comparable with their previous one, so no
              change is shown.
            </p>
          ) : !p && s.trend_delta_pct !== null ? (
            <p className="text-fg"><BatchChange s={s} /></p>
          ) : (
            <p className="text-fg-muted">Nobody has sat two whole-class tests yet.</p>
          )}
        </Fact>
        <Fact label="Weakest chapter">
          <p className="text-fg">{graded(s) > 0 ? <Weakest s={s} /> : "—"}</p>
        </Fact>
        <Fact label="Sheets">
          <p className="tabular-nums text-fg">
            {s.completed} graded, {s.released} released, {s.provisional} provisional
            {s.review_backlog ? `, ${s.review_backlog} held` : ""}
            {s.failed ? `, ${s.failed} failed` : ""}
          </p>
        </Fact>
        <Fact label="At risk with no action since their latest test">
          <p className={cn("tabular-nums", (s.at_risk_unactioned ?? 0) > 0 ? "font-medium text-danger" : "text-fg")}>
            {s.at_risk_unactioned ?? "—"} of {s.urgency_counts.at_risk}
          </p>
        </Fact>
        <Fact label="AI grading spend">
          <p className="tabular-nums text-fg">{inr(s.cost_inr)}</p>
        </Fact>
        <Fact label="Exam date">
          <p className="text-fg">
            {exam}
            {s.batch.exam_date_assumed ? <span className="text-fg-muted"> (default, not set for this batch)</span> : null}
          </p>
        </Fact>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-1 text-dense">
          <Link href={cohortHref(staff, s)} className={cn(link, "inline-flex min-h-11 items-center sm:min-h-0")}>
            Open cohort
          </Link>
          <Link
            href={staff.students({ batch_id: s.batch.id, urgency: "at_risk" })}
            className={cn(link, "inline-flex min-h-11 items-center sm:min-h-0")}
          >
            At-risk students
          </Link>
        </div>
      </dl>
    </div>
  );
}

function NoGraded() {
  const staff = useStaffRoutes();
  return (
    <span className="text-dense text-fg-muted">
      No graded sheets yet.{" "}
      <Link href={staff.intake()} className={link}>
        Open Intake & review
      </Link>
    </span>
  );
}

function SamePaperLine({ papers }: { papers: SamePaperComparison[] }) {
  if (!papers.length) return null;
  return (
    <div className="space-y-1 border-t border-border-soft px-4 py-3 text-xs text-fg-muted">
      {papers.map((p) => (
        <p key={p.rubric_id}>
          <span className="font-medium text-fg">Same paper, like for like:</span> {p.test_name}:{" "}
          {p.rows.map((r, i) => (
            <span key={r.batch_id}>
              {i > 0 ? "; " : ""}
              {r.batch_name}{" "}
              <span className="font-medium tabular-nums text-heading" title={pct1(r.avg_pct)}>
                {pct1(r.avg_pct)}
              </span>{" "}
              ({r.students} student{r.students === 1 ? "" : "s"}, {dayText(r.date)}
              {r.students < SMALL ? ", small group" : ""})
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

function DetailsButton({ expanded, controls, onClick, className }: { expanded: boolean; controls: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" aria-expanded={expanded} aria-controls={controls} onClick={onClick} className={cn(btn.quiet, "max-sm:-ml-3", className)}>
      Details
      <ChevronDown
        className={cn("size-4 transition-transform duration-150 motion-reduce:transition-none", expanded && "rotate-180")}
        strokeWidth={1.75}
        aria-hidden
      />
    </button>
  );
}

/**
 * Batches: each student counted once, in the batch of their latest test. A wide panel shows a table with a
 * details row per batch; a narrower panel shows a stacked list (name, average, change, at risk).
 */
export function BatchesTable({
  batches,
  samePaper = [],
  onSaveLead,
}: {
  batches: BatchSummary[];
  samePaper?: SamePaperComparison[];
  onSaveLead: (batchId: number, lead: string | null) => Promise<void>;
}) {
  const staff = useStaffRoutes();
  const [open, setOpen] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const shown = all ? batches : batches.slice(0, 5);
  const withResults = batches.filter((s) => graded(s) > 0).length;
  const detailId = (s: BatchSummary) => "batch-details-" + s.batch.id;
  function toggle(id: number) {
    const next = open === id ? null : id;
    setOpen(next);
    if (next !== null) window.requestAnimationFrame(() => document.getElementById("batch-details-" + next)?.scrollIntoView({ block: "nearest" }));
  }
  const columns: DataTableColumn<BatchSummary>[] = [
    {
      key: "batch", header: "Batch", sortValue: (s) => s.batch.name,
      cell: (s) => <div className="min-w-0"><div className="flex min-w-0 flex-wrap items-center gap-1.5"><Link href={cohortHref(staff, s)} className={cn(nameLink, "inline-flex min-h-11 min-w-0 items-center text-sm sm:min-h-0")}>{s.batch.name}</Link><BatchDataTag summary={s} />{s.mixed_tests ? <Tag tone="neutral">Mixed papers</Tag> : null}</div><FacultyLeadCell summary={s} onSave={onSaveLead} />{graded(s) === 0 ? <p className="mt-1 font-normal"><NoGraded /></p> : null}</div>,
    },
    { key: "graded", header: "Graded", align: "right", sortValue: (s) => graded(s), cell: (s) => <span>{graded(s)}<span className="text-fg-muted">/{s.students}</span></span> },
    { key: "average", header: "Observed score", align: "right", sortValue: (s) => graded(s) > 0 ? s.average_pct : null, cell: (s) => graded(s) > 0 ? <Avg s={s} start /> : "—" },
    { key: "urgency", header: "Urgency", cell: (s) => graded(s) > 0 ? <div className="min-w-36"><UrgencyBar counts={s.urgency_counts} className="mb-1 h-1.5" /><div className="flex flex-wrap gap-1"><Tag tone={s.urgency_counts.at_risk ? "bad" : "ok"} icon={s.urgency_counts.at_risk ? TriangleAlert : CircleCheck}>{s.urgency_counts.at_risk} at risk</Tag><Tag tone={s.urgency_counts.needs_attention ? "warn" : "neutral"}>{s.urgency_counts.needs_attention} need attention</Tag></div></div> : "—" },
    { key: "awaiting", header: "Awaiting release", cell: (s) => graded(s) > 0 ? <Awaiting s={s} /> : "—" },
    { key: "details", header: "Action", stackFull: true, cell: (s) => <DetailsButton expanded={open === s.batch.id} controls={detailId(s)} onClick={() => toggle(s.batch.id)} /> },
  ];

  return (
    <Panel id="owner-batches" titleId="owner-batches-title" title="Batches" icon={Layers}
      description={batches.length ? "Latest test per student · Graded institute evidence" : undefined} flush>
      {batches.length === 0 ? <div className="px-3 pb-3 sm:px-4"><EmptyNote>No batches yet.</EmptyNote></div> : (
        <>
          <dl className="mx-3 mb-3 grid grid-cols-2 gap-3 rounded-control border border-border bg-kpi p-3 sm:mx-4">
            <div className="min-w-0"><dt className="text-xs text-fg-muted">Batches in scope</dt><dd className="text-figure font-extrabold text-heading">{batches.length}</dd></div>
            <div className="min-w-0"><dt className="text-xs text-fg-muted">With graded evidence</dt><dd className="text-figure font-extrabold text-heading">{withResults}</dd></div>
          </dl>
          <div id="owner-batches-rows"><DataTable columns={columns} rows={shown} rowKey={(s) => s.batch.id} caption="Batches: graded students, observed score, urgency, release backlog and details" /></div>
          {shown.map((s) => <div key={s.batch.id} id={detailId(s)} hidden={open !== s.batch.id} className="mx-3 mb-3 rounded-control border border-border bg-primary-soft p-3 sm:mx-4"><h4 className="mb-3 text-sm font-bold text-heading">{s.batch.name} · Details</h4><Details s={s} id={detailId(s) + "-facts"} /></div>)}
          {batches.length > 5 ? <div className="px-3 pb-2 sm:px-4"><Disclosure open={all} onToggle={() => setAll((v) => !v)} controls="owner-batches-rows">{all ? "Show fewer" : "View all " + batches.length + " batches"}</Disclosure></div> : null}
        </>
      )}
      <SamePaperLine papers={samePaper} />
      <Notice className="mx-3 my-3">
        Observed score is each student&apos;s latest test as a share of its maximum marks, net of negative marking.
        Re-tested change uses comparable papers only; {fmt(SMALL, 0)} or more students make a whole-class test.
        Compare the same paper/version only. No teacher ranking or causal attribution.
      </Notice>
    </Panel>
  );
}

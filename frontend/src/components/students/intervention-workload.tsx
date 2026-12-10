"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import { CalendarClock, LoaderCircle, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Notice } from "@/components/ui/notice";
import { Panel } from "@/components/ui/panel";
import { btn, field, label, link, tag } from "@/components/ui/styles";
import { Dialog } from "@/components/cohort/dialog";
import { menuItem, Popover } from "@/components/shared/popover";
import { errorMessage } from "@/lib/api";
import { updateIntervention } from "@/lib/org-api";
import type { InterventionRecord, OutcomeStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtDate, KIND_LABELS } from "./format";

const SHOWN = 5;
type Status = NonNullable<InterventionRecord["status"]>;
export const INTERVENTION_STATUS: Record<Status, string> = {
  assigned: "Assigned", retest_assigned: "Retest assigned", continue: "Continue", revised: "Revised", closed: "Closed",
};
const OUTCOME: Record<OutcomeStatus, { label: string; tone: "warn" | "ok" | "bad" | "neutral" }> = {
  pending: { label: "Awaiting reassessment", tone: "warn" },
  improved: { label: "Reassessed · improved", tone: "ok" },
  flat: { label: "Reassessed · no change", tone: "neutral" },
  declined: { label: "Reassessed · lower", tone: "bad" },
  not_assessed: { label: "Not assessed", tone: "neutral" },
};

export function orderInterventions(records: InterventionRecord[]) {
  return [...records].sort((a, b) => Number(a.status === "closed") - Number(b.status === "closed") ||
    (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || b.applied_at.localeCompare(a.applied_at) || b.id - a.id);
}

const interventionColumns = (staff: ReturnType<typeof staffRoutes>, onReview: (record: InterventionRecord) => void, onDetails: (record: InterventionRecord) => void): DataTableColumn<InterventionRecord>[] => [
  { key: "student", header: "Student / chapter", cell: (record) => <span className="block min-w-0"><span className="block break-words">{record.student_name}</span><span className="block break-words text-xs font-normal text-fg-muted">{record.topic}</span></span> },
  { key: "owner", header: "Type / teacher", cell: (record) => <span className="block min-w-0"><span className="block">{KIND_LABELS[record.kind]}</span><span className="block break-words text-xs text-fg-muted">{record.applied_by}</span></span> },
  { key: "deadline", header: "Deadline / status", cell: (record) => <span className="flex min-w-0 flex-col items-start gap-1"><span className="whitespace-nowrap text-xs text-fg-muted">{record.due_date ? fmtDate(record.due_date) : "No deadline"}</span><span className={cn(tag(record.status === "closed" ? "ok" : "neutral"), "whitespace-nowrap")}>{INTERVENTION_STATUS[record.status ?? "assigned"]}</span></span> },
  { key: "outcome", header: "Outcome", cell: (record) =>
    <span className={cn(tag(OUTCOME[record.outcome_status].tone), "whitespace-nowrap")}>{OUTCOME[record.outcome_status].label}</span>
  },
  { key: "actions", header: "Action", stackFull: true, cell: (record) => <div className="flex items-center gap-2">
    <button type="button" onClick={() => onReview(record)} className={cn(btn.secondary, "min-h-11 min-[701px]:min-h-9")} aria-label={`Update intervention for ${record.student_name}`}>Update</button>
    <Popover label={<span className="sr-only">More actions for {record.student_name}</span>} chevron={false} icon={<MoreHorizontal className="size-4" aria-hidden />}
      buttonClassName={cn(btn.secondary, "size-11 px-0 min-[701px]:size-9")}
      panelClassName="fixed! top-auto! right-4! max-h-[50dvh] overflow-y-auto">
      {(close) => <>
        {record.status !== "closed" ? <Link href={`${staff.newTest}?${new URLSearchParams({ objective: "reassessment", chapter: record.topic, intervention: String(record.id) })}`} onClick={close} className={menuItem}>Assign retest</Link> : null}
        <Link href={staff.report(record.submission_id)} onClick={close} className={menuItem}>View baseline</Link>
        {record.outcome ? <Link href={staff.report(record.outcome.follow_up_submission_id)} onClick={close} className={menuItem}>View follow-up</Link> : null}
        <button type="button" className={menuItem} onClick={() => { close(); onDetails(record); }}>Details</button>
      </>}
    </Popover>
  </div> },
];

export function ReviewIntervention({ record, onClose, onSaved }: { record: InterventionRecord; onClose: () => void; onSaved: (record: InterventionRecord) => void }) {
  const [status, setStatus] = useState<Status>(record.status ?? "assigned");
  const [deadline, setDeadline] = useState(record.due_date ?? "");
  const [note, setNote] = useState(record.decision_note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const saving = useRef(false);
  const formId = `review-intervention-${record.id}`;
  async function submit() {
    if (saving.current) return;
    if (status === "closed" && !note.trim()) { setError("Enter a decision note before closing this intervention."); requestAnimationFrame(() => errorRef.current?.focus()); return; }
    saving.current = true;
    setBusy(true);
    setError(null);
    try {
      onSaved(await updateIntervention(record.id, { status, due_date: deadline || null, decision_note: note.trim() || null }));
    } catch (err) {
      setError(errorMessage(err));
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally { saving.current = false; setBusy(false); }
  }
  return <Dialog open onClose={() => { if (!saving.current) onClose(); }} title="Update intervention" description={`${record.student_name} · ${record.topic}`}
    footer={<div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={onClose} disabled={busy} className={cn(btn.secondary, "min-h-11")}>Cancel</button><button type="submit" form={formId} disabled={busy} className={cn(btn.primary, "min-h-11")}>{busy ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}{status === "closed" ? "Close intervention" : "Save decision"}</button></div>}>
    <form id={formId} onSubmit={(event) => { event.preventDefault(); void submit(); }} className="space-y-4">
      <p className="break-words text-sm text-fg">{record.action}</p>
      <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5"><label htmlFor={`${formId}-status`} className={label}>Status</label><select id={`${formId}-status`} value={status} onChange={(event) => setStatus(event.target.value as Status)} className={cn(field, "min-h-11")}>{Object.entries(INTERVENTION_STATUS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></div>
        <div className="space-y-1.5"><label htmlFor={`${formId}-deadline`} className={label}>Teacher deadline</label><input id={`${formId}-deadline`} type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} className={cn(field, "min-h-11")} /></div>
      </fieldset>
      <div className="space-y-1.5"><label htmlFor={`${formId}-note`} className={label}>Decision note {status === "closed" ? "(required to close)" : "(optional)"}</label><textarea id={`${formId}-note`} value={note} onChange={(event) => setNote(event.target.value)} rows={3} maxLength={1000} disabled={busy} aria-describedby={error ? `${formId}-error` : undefined} aria-invalid={status === "closed" && Boolean(error) && !note.trim()} className={cn(field, "h-auto min-h-11 py-2")} /></div>
      {error ? <p id={`${formId}-error`} ref={errorRef} tabIndex={-1} role="alert" className="text-sm text-bad-700">{error}</p> : null}
    </form>
  </Dialog>;
}

export function InterventionWorkload({ records, error, onUpdated }: { records: InterventionRecord[] | null; error?: string; onUpdated?: () => void }) {
  const staff = useStaffRoutes();
  const [showAll, setShowAll] = useState(false);
  const [review, setReview] = useState<InterventionRecord | null>(null);
  const [details, setDetails] = useState<InterventionRecord | null>(null);
  const [updates, setUpdates] = useState<Map<number, InterventionRecord>>(() => new Map());
  const [message, setMessage] = useState<string | null>(null);
  const ordered = orderInterventions((records ?? []).map((record) => updates.get(record.id) ?? record));
  return <Panel icon={CalendarClock} title="Open interventions" description="Open actions first, then closed interventions" flush>
    {message ? <Notice tone="ok" className="m-3">{message}</Notice> : null}
    {error ? <Notice tone="warn" className="m-3">Intervention records are unavailable. {error} {onUpdated ? <button type="button" className={cn(btn.quiet, "min-h-11")} onClick={onUpdated}>Retry</button> : null}</Notice> : <DataTable columns={interventionColumns(staff, setReview, setDetails)} rows={showAll ? ordered : ordered.slice(0, SHOWN)} rowKey={(record) => record.id} caption="Intervention deadlines, status and reassessment evidence" loading={records === null} empty={<p className="m-3 rounded-control border border-dashed border-line px-4 py-6 text-center text-dense text-fg-muted">No interventions in this selection. Log intervention from a chapter above.</p>} dense flush />}
    {ordered.length > SHOWN ? <div className="border-t border-border-soft px-3 py-2.5"><button type="button" className={cn(btn.secondary, "min-h-11")} aria-expanded={showAll} onClick={() => setShowAll((value) => !value)}>{showAll ? "Show fewer" : `View all ${ordered.length} records`}</button></div> : null}
    {review ? <ReviewIntervention key={review.id} record={review} onClose={() => setReview(null)} onSaved={(saved) => { setUpdates((previous) => new Map(previous).set(saved.id, saved)); setReview(null); setMessage(`Intervention ${INTERVENTION_STATUS[saved.status ?? "assigned"].toLowerCase()} for ${saved.student_name}.`); onUpdated?.(); }} /> : null}
    <Dialog open={details !== null} onClose={() => setDetails(null)} title="Intervention details" description={details ? `${details.student_name} · ${details.topic}` : undefined}>
      {details ? <div className="space-y-2 text-sm text-fg">
        <p className="break-words">{details.action}</p><p>Logged {fmtDate(details.applied_at)} by {details.applied_by}</p>
        {details.hours !== null ? <p>{details.hours}h recorded</p> : null}
        {details.note ? <p className="break-words">{details.note}</p> : null}
        {details.decision_note ? <p className="break-words">Decision: {details.decision_note}</p> : null}
        <p>{OUTCOME[details.outcome_status].label}</p>
        {details.outcome ? <Link href={staff.report(details.outcome.follow_up_submission_id)} className={cn(link, "inline-flex min-h-11 items-center")}>View follow-up</Link> : <p>No follow-up yet</p>}
        <Link href={staff.report(details.submission_id)} className={cn(link, "inline-flex min-h-11 items-center")}>View baseline</Link>
      </div> : null}
    </Dialog>
  </Panel>;
}

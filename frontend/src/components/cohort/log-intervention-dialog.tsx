"use client";

import { useRef, useState } from "react";
import { CircleX, LoaderCircle, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { useOptionalSession } from "@/components/shell/session-context";
import { Notice, label as labelCls } from "@/components/ui";
import { createIntervention, errorMessage } from "@/lib/api";
import { addDays, createPlanAction } from "@/lib/actions-api";
import { plural } from "@/lib/format";
import type { CohortChapterStudent, InterventionInput, InterventionKind, InterventionRecord } from "@/lib/types";
import { cn } from "@/lib/utils";
import { todayIst } from "@/components/students/format";
import { btnPrimary, btnSecondary, Dialog, fieldClass } from "./dialog";
import { formatPct } from "./format";

export interface LogTarget {
  topic: string;
  subject: string;
  students: CohortChapterStudent[];
  taughtBy: string;
  today: string;
  action?: string;
  kind?: InterventionKind;
}

export const todayIso = todayIst;

export async function saveInterventionTargets(
  students: CohortChapterStudent[],
  input: Omit<InterventionInput, "submission_id">,
  subject: string,
  planKind: "practice" | "reassess",
  previous: { records: Map<number, InterventionRecord>; completed: Set<number> },
) {
  const records = new Map(previous.records);
  const completed = new Set(previous.completed);
  const failures: { name: string; message: string }[] = [];
  for (const student of students) {
    if (completed.has(student.submission_id)) continue;
    try {
      let record = records.get(student.submission_id);
      if (!record) {
        record = await createIntervention({ ...input, submission_id: student.submission_id });
        records.set(student.submission_id, record);
      }
      await createPlanAction(student.student_ref, {
        submission_id: student.submission_id, title: input.action.slice(0, 300), chapter: input.topic, subject,
        kind: planKind, status: "pending", due_date: input.due_date, reason: input.note?.slice(0, 300) ?? null,
      });
      completed.add(student.submission_id);
    } catch (err) {
      failures.push({ name: student.student_name, message: `${records.has(student.submission_id) ? "Intervention saved; pending action failed. " : ""}${errorMessage(err)}` });
    }
  }
  return { records, completed, failures };
}

function LogForm({ target, onClose, onLogged }: { target: LogTarget; onClose: () => void; onLogged: (count: number) => void }) {
  const staff = useStaffRoutes();
  const user = useOptionalSession();
  const [action, setAction] = useState(target.action ?? "10-min re-teach + 5 unseen questions");
  const [taughtBy, setTaughtBy] = useState(user?.name || target.taughtBy);
  const [deadline, setDeadline] = useState(() => addDays(target.today, 7));
  const [planKind, setPlanKind] = useState<"practice" | "reassess">("practice");
  const [note, setNote] = useState("");
  const students = [...new Map(target.students.map((student) => [student.student_ref, student])).values()];
  const [checked, setChecked] = useState(() => new Set(students.map((student) => student.submission_id)));
  const [saving, setSaving] = useState(false);
  const [showAllStudents, setShowAllStudents] = useState(false);
  const [failures, setFailures] = useState<{ name: string; message: string }[]>([]);
  const [saved, setSaved] = useState<{ records: Map<number, InterventionRecord>; completed: Set<number> }>(() => ({ records: new Map(), completed: new Set() }));
  const inFlight = useRef(false);
  const formId = `log-${target.topic.replace(/\W+/g, "-")}`;
  const pending = students.filter((student) => checked.has(student.submission_id) && !saved.completed.has(student.submission_id));
  const started = saved.records.size > 0;
  const success = saved.completed.size > 0 && pending.length === 0 && failures.length === 0;
  const record = saved.records.values().next().value;
  const retestHref = record ? `${staff.newTest}?${new URLSearchParams({ objective: "reassessment", chapter: target.topic, intervention: String(record.id) })}` : staff.newTest;

  async function submit() {
    if (inFlight.current || !pending.length || !action.trim() || !taughtBy.trim() || !deadline) return;
    inFlight.current = true;
    setSaving(true);
    setFailures([]);
    try {
      const result = await saveInterventionTargets(pending, {
        topic: target.topic, kind: planKind === "reassess" ? "custom" : target.kind ?? "class_intervention",
        action: action.trim(), source: "faculty", applied_by: taughtBy.trim(), applied_at: null,
        hours: null, compliance: null, note: note.trim() || null, due_date: deadline,
      }, target.subject, planKind, saved);
      setSaved(result);
      setFailures(result.failures);
      const added = result.completed.size - saved.completed.size;
      if (added > 0 || result.records.size > saved.records.size) onLogged(result.failures.length ? -Math.max(added, 1) : result.completed.size);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <Dialog open onClose={() => { if (!inFlight.current) onClose(); }} eyebrow="Faculty action" title={`Log intervention · ${target.topic}`}
    description={`${plural(students.length, "student")}. Each selected student gets a pending action due on the teacher deadline.`}
    footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
      <button type="button" onClick={onClose} disabled={saving} className={`${btnSecondary} min-h-11`}>{started ? "Close" : "Cancel"}</button>
      {success ? <Link href={retestHref} className={cn(btnPrimary, "h-auto min-h-11 whitespace-normal py-2")}><RotateCcw className="size-4 shrink-0" aria-hidden /><span className="min-w-0">Assign retest to these {saved.completed.size} students</span></Link> : <button type="submit" form={formId} disabled={saving || !pending.length || !action.trim() || !taughtBy.trim() || !deadline} className={`${btnPrimary} min-h-11`}>
        {saving ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
        {saving ? "Logging…" : failures.length ? "Retry remaining actions" : "Log intervention"}
      </button>}
    </div>}>
    {success ? <Notice tone="ok">Intervention logged for {plural(saved.completed.size, "student")}. Pending actions are due {deadline}.</Notice> : <form id={formId} className="space-y-4 text-sm" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <fieldset disabled={saving || started} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><label htmlFor={`${formId}-deadline`} className={`${labelCls} block`}>Teacher deadline (required)</label><input id={`${formId}-deadline`} type="date" value={deadline} onChange={(event) => setDeadline(event.target.value)} required className={`${fieldClass} min-h-11`} /></div>
          <div className="space-y-1.5"><label htmlFor={`${formId}-kind`} className={`${labelCls} block`}>Action type</label><select id={`${formId}-kind`} value={planKind} onChange={(event) => setPlanKind(event.target.value as "practice" | "reassess")} className={`${fieldClass} min-h-11`}><option value="practice">Practice / re-teach</option><option value="reassess">Reassessment</option></select></div>
        </div>
        <div className="space-y-1.5"><label htmlFor={`${formId}-action`} className={`${labelCls} block`}>What you will do (required)</label><textarea id={`${formId}-action`} value={action} onChange={(event) => setAction(event.target.value)} rows={2} maxLength={1000} required className={`${fieldClass} h-auto min-h-11 py-2`} /></div>
        <div className="space-y-1.5"><label htmlFor={`${formId}-note`} className={`${labelCls} block`}>Note (optional)</label><textarea id={`${formId}-note`} value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={1000} className={`${fieldClass} h-auto min-h-11 py-2`} /></div>
        <div className="space-y-1.5"><label htmlFor={`${formId}-by`} className={`${labelCls} block`}>Teacher</label><input id={`${formId}-by`} value={taughtBy} readOnly={Boolean(user)} onChange={(event) => setTaughtBy(event.target.value)} maxLength={120} required className={`${fieldClass} min-h-11`} /></div>
      </fieldset>
      <fieldset disabled={saving}><legend className={labelCls}>Students ({checked.size} selected)</legend>
        <ul className="mt-1.5 max-h-56 divide-y divide-line-soft overflow-y-auto rounded-control border border-line">{(showAllStudents ? students : students.slice(0, 5)).map((student) => <li key={student.submission_id}><label className="flex min-h-11 cursor-pointer items-center gap-2.5 px-3 py-2 hover:bg-canvas">
          <input type="checkbox" checked={checked.has(student.submission_id)} disabled={saved.records.has(student.submission_id)} onChange={(event) => setChecked((previous) => { const next = new Set(previous); if (event.target.checked) next.add(student.submission_id); else next.delete(student.submission_id); return next; })} className="size-4 accent-accent-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-600" />
          <span className="min-w-0 flex-1 break-words text-heading">{student.student_name}</span><span className="shrink-0 whitespace-nowrap text-xs text-fg-muted">{saved.completed.has(student.submission_id) ? "Logged" : formatPct(student.mastery)}</span>
        </label></li>)}</ul>
        {students.length > 5 ? <button type="button" onClick={() => setShowAllStudents((value) => !value)} aria-expanded={showAllStudents} className={`${btnSecondary} mt-2 min-h-11`}>{showAllStudents ? "Show fewer" : `View all ${students.length} students`}</button> : null}
      </fieldset>
      {failures.length ? <div role="alert" className="flex items-start gap-2 text-heading"><CircleX className="mt-0.5 size-4 shrink-0 text-bad-600" aria-hidden /><div><p>{saved.completed.size} of {checked.size} students have an intervention and pending action. Retry the remaining actions.</p><ul className="mt-1 list-disc pl-5 text-xs">{failures.map((failure, index) => <li key={index}>{failure.name}: {failure.message}</li>)}</ul></div></div> : null}
    </form>}
  </Dialog>;
}

export function LogInterventionDialog({ target, onClose, onLogged }: { target: LogTarget | null; onClose: () => void; onLogged: (count: number) => void }) {
  if (!target) return null;
  return <LogForm key={`${target.topic}:${target.students.map((student) => student.submission_id).join(",")}`} target={target} onClose={onClose} onLogged={onLogged} />;
}

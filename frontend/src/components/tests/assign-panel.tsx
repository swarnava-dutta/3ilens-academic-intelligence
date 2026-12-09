"use client";

import { Link2, Pencil, Plus, Send } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Button, DataTable, EmptyState, ErrorState, Field, Input, Notice, Panel, Segmented, Select, Tag, type DataTableColumn, type ToastMessage, type Tone } from "@/components/ui";
import { errorCode, errorMessage, errorStatus } from "@/lib/api";
import { MAX_RECIPIENTS, type StudentLookup } from "@/lib/recipients";
import { routes } from "@/lib/routes";
import { assignTest, lookupStudents, updateAssignment } from "@/lib/tests-admin-api";
import { getAssignments, getBatches } from "@/lib/tests-api";
import type { AssignmentInput, AssignmentOut, AssignmentTarget, DeliveryMode, ResultVisibility, TestOut } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { DELIVERY_LABEL, RESULT_VISIBILITY_LABEL, assignmentTargetLabel, assignmentTargetTitle, daysUntil, dueText, fmtDate, minutes, todayIso } from "./format";
import { EmailChips, type EmailInputState, type RecipientNote } from "./email-chips";

/** Past due: neutral; within two days: warn; later: info. */
function dueTone(iso: string): Tone {
  const days = daysUntil(iso);
  return days < 0 ? "neutral" : days <= 2 ? "warn" : "info";
}

type AssignmentState = { data: AssignmentOut[] | null; error: unknown; loading: boolean; reload: () => Promise<void> };

const VISIBILITY_DETAIL: Record<ResultVisibility, string> = {
  after_release: "Students see their score after you release it",
  immediate: "Students see their score right after they submit",
};

export function AssignPanel({ test, state, onAssigned, onToast, className }: {
  test: TestOut;
  state: AssignmentState;
  onAssigned: (assignment: AssignmentOut, updated: boolean) => void;
  onToast: (toast: ToastMessage) => void;
  className?: string;
}) {
  const batches = useAsync(getBatches);
  const [batchId, setBatchId] = useState("");
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<AssignmentTarget>("batch");
  const [emails, setEmails] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [chipRevision, setChipRevision] = useState(0);
  const [emailInput, setEmailInput] = useState<EmailInputState>({ text: "", error: null });
  const [lookups, setLookups] = useState<Record<string, StudentLookup>>({});
  const [lookupFailed, setLookupFailed] = useState(false);
  const assigned = new Map((state.data ?? []).filter((a) => a.batch_id !== null).map((a) => [a.batch_id, a]));
  const all = batches.data ?? [];
  const chosen = all.some((b) => String(b.id) === batchId)
    ? batchId
    : String(all.find((b) => !assigned.has(b.id))?.id ?? all[0]?.id ?? "");
  const disabledReason = test.status !== "approved" ? "Approve the draft after checking the paper and the key before assigning it." : undefined;
  const existing = target === "batch" ? assigned.get(Number(chosen)) : state.data?.find((a) => a.id === editingId);

  useEffect(() => {
    const missing = emails.filter((email) => !lookups[email]);
    if (!missing.length) return;
    let active = true;
    const timer = setTimeout(() => {
      void lookupStudents(missing).then((students) => {
        if (!active) return;
        setLookups((previous) => ({ ...previous, ...Object.fromEntries(students.map((student) => [student.email, student])) }));
        setLookupFailed(false);
      }).catch(() => { if (active) setLookupFailed(true); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [emails, lookups]);

  const notes: Record<string, RecipientNote> = {};
  for (const email of emails) {
    const conflict = state.data?.find((a) => a.target === "students" && a.id !== editingId && a.student_emails?.includes(email));
    const batch = lookups[email]?.role === "student" ? assigned.get(lookups[email].batch_id) : undefined;
    if (conflict) notes[email] = { tone: "bad", text: `already in a student list due ${fmtDate(conflict.due_date)}` };
    else if (batch) notes[email] = { tone: "info", text: `also gets it through ${assignmentTargetLabel(batch)}` };
  }
  const blockedReason = emailInput.text.trim() ? "Finish or clear the email you are typing." : emails.some((email) =>
    notes[email]?.tone === "bad" || (lookups[email]?.known && lookups[email].role !== "student"))
    ? "Remove the emails marked in red." : undefined;

  function selectStudentList(a?: AssignmentOut) {
    setTarget("students");
    setEditingId(a?.id ?? null);
    setEmails(a?.student_emails ?? []);
    setEmailInput({ text: "", error: null });
    setChipRevision((value) => value + 1);
  }

  function edit(a: AssignmentOut) {
    if (a.target === "students") selectStudentList(a);
    else { setTarget("batch"); setBatchId(String(a.batch_id)); }
  }

  async function copy(a: AssignmentOut) {
    const url = `${window.location.origin}${routes.student.take(test.id, a.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      onToast({ kind: "success", message: `Link for ${assignmentTargetLabel(a)} copied. Share it with ${a.target === "students" ? "these students" : "the batch"}.` });
    } catch {
      onToast({ kind: "error", message: `Could not copy the link. It is ${url}` });
    }
  }

  const columns: DataTableColumn<AssignmentOut>[] = [
    { key: "target", header: "Assigned to", cell: (a) => <span title={assignmentTargetTitle(a)} className="line-clamp-2 min-w-0 max-w-[32ch] font-semibold text-heading [overflow-wrap:anywhere]">{assignmentTargetLabel(a)}</span>, sortValue: assignmentTargetLabel },
    { key: "due", header: "Due", className: "w-[1%] whitespace-nowrap", cell: (a) => <Tag tone={dueTone(a.due_date)} className="whitespace-nowrap tabular-nums">{dueText(a.due_date)}</Tag>, sortValue: (a) => a.due_date },
    {
      key: "rules", header: "Rules", cell: (a) => (
        <div className="min-w-0 space-y-1 text-dense">
          <Tag tone={a.delivery_mode === "offline" ? "neutral" : "accent"} className="whitespace-nowrap">{DELIVERY_LABEL[a.delivery_mode ?? "online"]}</Tag>
          <p className="whitespace-nowrap text-fg-muted tabular-nums" title={a.delivery_mode === "offline" ? "Online attempts and timer do not apply." : undefined}>
            {a.delivery_mode === "offline" ? "No online timer or attempts" :
              `${a.max_attempts ?? 1} ${(a.max_attempts ?? 1) === 1 ? "attempt" : "attempts"} · ${minutes(a.duration_min ?? test.duration_min)}`}
          </p>
          <p className="text-fg-muted" title={VISIBILITY_DETAIL[a.result_visibility ?? "after_release"]}>
            {RESULT_VISIBILITY_LABEL[a.result_visibility ?? "after_release"]}
          </p>
        </div>
      ),
    },
    {
      key: "progress", header: "Progress", cell: (a) => (
        <div className="min-w-0 space-y-2 text-dense tabular-nums">
          <p className="flex flex-wrap gap-1">
            <Tag className="whitespace-nowrap" title={`${a.started ?? 0} started`}>{a.started ?? 0} started</Tag>
            <Tag tone={a.submitted ? "ok" : "neutral"} className="whitespace-nowrap" title={`${a.submitted ?? 0} submitted`}>{a.submitted ?? 0} submitted</Tag>
            <Tag tone={a.expired ? "bad" : "neutral"} className="whitespace-nowrap" title={`${a.expired ?? 0} expired`}>{a.expired ?? 0} expired</Tag>
          </p>
          <p className="text-fg-muted">{a.printed_sheets ?? 0} printed sheets graded</p>
        </div>
      ),
    },
    {
      key: "link", header: "Test link", align: "right", cell: (a) => (
        <div className="flex flex-wrap justify-end gap-1">
          <Button size="sm" variant="quiet" icon={Pencil} disabled={busy || Boolean(disabledReason)} onClick={() => edit(a)} aria-label={`Edit assignment for ${assignmentTargetLabel(a)}`} className="relative z-10">Edit</Button>
          <Button size="sm" variant="quiet" icon={Link2} onClick={() => copy(a)} className="relative z-10">Copy link</Button>
        </div>
      ),
    },
  ];

  return (
    <Panel
      id="assign"
      title="Assign approved assessment"
      icon={Send}
      description="Choose who takes the test, how, and when scores become visible · only that batch or the named students can take it."
      className={className}
      flush
    >
      <div className="min-w-0 space-y-3 px-3 pb-4 sm:px-4">
        {disabledReason ? <Notice tone="warn">{disabledReason}</Notice> : null}
        <Segmented<AssignmentTarget> label="Assign to" value={target} onChange={(value) => { setTarget(value); setEmailInput({ text: "", error: null }); }} options={[
          { value: "batch", label: "Batch", disabled: busy || Boolean(disabledReason) },
          { value: "students", label: "Students", disabled: busy || Boolean(disabledReason) },
        ]} />
        {target === "batch" ? <Field label="Batch" helper="Students must sign in with an account in this batch.">
          <Select value={chosen} disabled={Boolean(disabledReason) || busy || !all.length} onChange={(e) => setBatchId(e.target.value)}>
            {all.length ? all.map((b) => <option key={b.id} value={b.id}>{b.name}</option>) :
              <option value="">{batches.loading ? "Loading batches" : "No batches"}</option>}
          </Select>
        </Field> : <div className="min-w-0 space-y-2">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            {existing ? <p className="text-dense font-semibold text-heading">Editing student list ASG-{existing.id}</p> : <span />}
            <Button variant="quiet" size="sm" disabled={busy || Boolean(disabledReason)} onClick={() => selectStudentList()}>New student list</Button>
          </div>
          <Field label="Student emails" helper="Paste or type emails separated by commas, spaces or new lines. A student who has not signed up yet gets the test when they sign in with that email.">
            <EmailChips key={chipRevision} emails={emails} onChange={setEmails} lookups={lookups} notes={notes}
              disabled={busy || Boolean(disabledReason)} onInputStateChange={setEmailInput} />
          </Field>
          {lookupFailed ? <p className="text-xs text-fg-muted">Could not check sign-ups. You can still assign.</p> : null}
          {blockedReason && !emailInput.text.trim() ? <p role="status" className="text-xs font-semibold text-danger">{blockedReason}</p> : null}
        </div>}
        <AssignmentForm
          key={target === "batch" ? `batch:${chosen}:${existing?.id ?? (state.data ? "new" : "loading")}` : `students:${editingId ?? "new"}`}
          test={test}
          target={target}
          batchId={Number(chosen)}
          emails={emails}
          blockedReason={blockedReason}
          existing={existing}
          disabled={Boolean(disabledReason) || (target === "batch" && !chosen) || !state.data}
          onBusy={setBusy}
          onAssigned={onAssigned}
          onReload={state.reload}
        />
        {batches.error ? <ErrorState what="Could not refresh the batches." onRetry={batches.reload} retrying={batches.loading} detail={errorMessage(batches.error)} /> : null}
        {state.error ? <ErrorState what="Could not refresh the assignments." onRetry={state.reload} retrying={state.loading} detail={errorMessage(state.error)} /> : null}
        <Notice tone="info">
          Nothing is sent in this demo · copy the link and share it with the batch or the students.
        </Notice>
      </div>
      <DataTable
        caption="Who this test is assigned to"
        columns={columns}
        rows={state.data ? [...state.data].sort((a, b) => a.due_date.localeCompare(b.due_date)) : null}
        rowKey={(a) => a.id}
        loading={!state.data && state.loading}
        empty={<EmptyState title="Not assigned yet." body={disabledReason ?? "Pick a batch or add student emails, then set the rules above."} />}
      />
    </Panel>
  );
}

function AssignmentForm({ test, target, batchId, emails, blockedReason, existing, disabled, onBusy, onAssigned, onReload }: {
  test: TestOut;
  target: AssignmentTarget;
  batchId: number;
  emails: string[];
  blockedReason?: string;
  existing?: AssignmentOut;
  disabled: boolean;
  onBusy: (busy: boolean) => void;
  onAssigned: (assignment: AssignmentOut, updated: boolean) => void;
  onReload: () => Promise<void>;
}) {
  const [due, setDue] = useState(existing?.due_date ?? "");
  const [mode, setMode] = useState<DeliveryMode>(existing?.delivery_mode ?? "online");
  const [maxAttempts, setMaxAttempts] = useState(String(existing?.max_attempts ?? 1));
  const [time, setTime] = useState(String(existing?.duration_min ?? test.duration_min));
  const [visibility, setVisibility] = useState<ResultVisibility>(existing?.result_visibility ?? "after_release");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<{ field: "emails" | "due" | "attempts" | "time" | "form"; text: string } | null>(null);
  const [pending, setPending] = useState<{ assignment: AssignmentOut; input: AssignmentInput } | null>(null);
  const deliveryMode = existing?.delivery_mode ?? mode;
  const online = deliveryMode === "online";
  const locked = disabled || blocked;
  const review = pending && (target === "batch" || JSON.stringify(pending.input.student_emails) === JSON.stringify(emails)) ? pending : null;

  function changed() { setPending(null); setError(null); }

  async function save(input: AssignmentInput, assignment?: AssignmentOut) {
    if (locked || busy) return;
    if (target === "students" && blockedReason) return setError({ field: "emails", text: blockedReason });
    setBusy(true);
    onBusy(true);
    setError(null);
    try {
      const row = assignment
        ? await updateAssignment(test.id, assignment.id, {
          due_date: input.due_date,
          max_attempts: input.max_attempts,
          duration_min: input.duration_min,
          result_visibility: input.result_visibility,
          ...(target === "students" ? { student_emails: input.student_emails } : {}),
        })
        : await assignTest(test.id, input);
      setPending(null);
      onAssigned(row, Boolean(assignment));
    } catch (err) {
      if (errorStatus(err) === 409 && errorCode(err) === "already_assigned") {
        try {
          const rows = await getAssignments(test.id);
          const row = rows.find((a) => a.batch_id === batchId && a.target !== "students");
          if (!row) throw err;
          setMode(row.delivery_mode ?? "online");
          const nextInput = { ...input, delivery_mode: row.delivery_mode ?? "online" };
          if (nextInput.delivery_mode === "offline") { nextInput.max_attempts = 1; nextInput.duration_min = null; }
          setPending({ assignment: row, input: nextInput });
          await onReload();
        } catch (refreshError) {
          setError({ field: "form", text: errorMessage(refreshError) });
        }
      } else if (errorCode(err) === "already_assigned_students") {
        setError({ field: "emails", text: errorMessage(err) });
        await onReload();
      } else {
        if (errorCode(err) === "test_not_approved") setBlocked(true);
        setError({ field: "form", text: errorCode(err) === "test_not_approved"
          ? "Approve the draft after checking the paper and the key before assigning it."
          : errorMessage(err) });
      }
    } finally {
      setBusy(false);
      onBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (locked || busy || (target === "batch" && !batchId)) return;
    if (target === "students") {
      if (!emails.length) return setError({ field: "emails", text: "Add at least one student email." });
      if (emails.length > MAX_RECIPIENTS) return setError({ field: "emails", text: "Up to 100 students per assignment. Use a batch for a whole class." });
      if (blockedReason) return setError({ field: "emails", text: blockedReason });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || due < todayIso()) return setError({ field: "due", text: "Pick a due date today or later." });
    const count = Number(maxAttempts);
    const duration = Number(time);
    if (online && (!Number.isInteger(count) || count < 1 || count > 3)) return setError({ field: "attempts", text: "Choose 1, 2 or 3 attempts." });
    if (online && (!Number.isInteger(duration) || duration < 5 || duration > 300)) return setError({ field: "time", text: "Enter a whole number from 5 to 300 minutes." });
    const input: AssignmentInput = {
      ...(target === "batch" ? { batch_id: batchId } : { student_emails: emails }), due_date: due, delivery_mode: deliveryMode,
      max_attempts: online ? count : 1, duration_min: online ? duration : null, result_visibility: visibility,
    };
    setError(null);
    if (existing) setPending({ assignment: existing, input });
    else await save(input);
  }

  return (
    <form onSubmit={submit} noValidate className="min-w-0 space-y-3">
      <fieldset disabled={locked || busy} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <legend className="sr-only">Assignment rules</legend>
        <Field label="Due date" error={error?.field === "due" ? error.text : undefined} helper="Students can start and submit through the end of this date (IST).">
          <Input type="date" min={todayIso()} value={due} onChange={(e) => { changed(); setDue(e.target.value); }} />
        </Field>
        <Field label="How it is given" helper={existing ? "The delivery mode of an existing assignment stays fixed." : undefined}>
          <Select value={deliveryMode} disabled={Boolean(existing)} onChange={(e) => { changed(); setMode(e.target.value as DeliveryMode); }}>
            {Object.entries(DELIVERY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        {online ? <>
          <Field label="Attempts allowed" error={error?.field === "attempts" ? error.text : undefined}>
            <Select value={maxAttempts} onChange={(e) => { changed(); setMaxAttempts(e.target.value); }}>
              {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
            </Select>
          </Field>
          <Field label="Time allowed" helper="Minutes per attempt, from 5 to 300." error={error?.field === "time" ? error.text : undefined}>
            <Input type="number" inputMode="numeric" min={5} max={300} value={time} onChange={(e) => { changed(); setTime(e.target.value); }} />
          </Field>
        </> : <p className="text-dense text-fg-muted sm:col-span-2">Students take the printed paper in class. Online attempts and the online timer do not apply.</p>}
        <Field label="Results" helper={VISIBILITY_DETAIL[visibility]} className="sm:col-span-2">
          <Select value={visibility} title={VISIBILITY_DETAIL[visibility]} onChange={(e) => { changed(); setVisibility(e.target.value as ResultVisibility); }}>
            {Object.entries(RESULT_VISIBILITY_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Button type="submit" variant="primary" icon={Plus} busy={busy} disabled={locked || Boolean(review) || (target === "students" && blockedReason === "Remove the emails marked in red.")}>
            {existing ? "Review update" : target === "batch" ? "Assign to batch" : `Assign to ${emails.length} ${emails.length === 1 ? "student" : "students"}`}
          </Button>
        </div>
      </fieldset>
      {review ? <div className="space-y-2 rounded-control border-l-[3px] border-l-notice-warn bg-warn-50/60 px-3 py-2.5" role="status">
        <p className="text-sm font-medium text-heading [overflow-wrap:anywhere]">
          {target === "students" ? <>
            Update the assignment for {assignmentTargetLabel(review.assignment)}?{" "}
            {(review.input.student_emails ?? []).filter((email) => !review.assignment.student_emails?.includes(email)).length} added,{" "}
            {(review.assignment.student_emails ?? []).filter((email) => !review.input.student_emails?.includes(email)).length} removed.
          </> : <>{assignmentTargetLabel(review.assignment)} already has this test (due {fmtDate(review.assignment.due_date)}). Update its due date and rules?</>}
        </p>
        <p className="text-dense text-fg-muted">Delivery stays as set: {DELIVERY_LABEL[review.assignment.delivery_mode ?? "online"]}.</p>
        <div className="flex flex-wrap gap-2">
          <Button busy={busy} disabled={locked || (target === "students" && Boolean(blockedReason))} onClick={() => save(review.input, review.assignment)}>{target === "students" ? "Update assignment" : "Update due date and rules"}</Button>
          <Button variant="quiet" disabled={busy} onClick={() => setPending(null)}>Cancel</Button>
        </div>
      </div> : null}
      {error ? <p role="alert" className="text-sm font-medium text-danger [overflow-wrap:anywhere]">Could not assign the test. {error.text}</p> : null}
    </form>
  );
}

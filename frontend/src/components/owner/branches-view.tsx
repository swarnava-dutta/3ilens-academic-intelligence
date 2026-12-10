"use client";

import { Building2, ChartColumn, Plus } from "lucide-react";
import { useCallback, useId, useRef, useState, type FormEvent } from "react";
import { useSession } from "@/components/shell/session-context";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { Button, DataTable, Dialog, Field, Input, LinkButton, Notice, PageHeader, Panel, PanelSkeleton, Progress, RefreshButton, Select, Tag, type DataTableColumn } from "@/components/ui";
import { getOwnerDashboard, updateBatch, errorMessage } from "@/lib/api";
import { createBranch, updateBranch, getStaff } from "@/lib/org-api";
import type { Batch, BranchOut, BranchStats, StaffOut } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { today } from "@/components/account/batch-dialog";
import { RosterField, useRosterDraft } from "@/components/account/roster-field";
import { formatDay, STRATEGY_LABEL, STRATEGY_TONE } from "@/components/account/format";
import { plural } from "@/lib/format";
import { fmt, pct } from "./format";
import { agoText } from "./owner-ui";
import { ErrorNote } from "./states";

export function BranchTable({ branches, branchId }: { branches: BranchStats[]; branchId?: number | null }) {
  const staff = useStaffRoutes();
  const columns: DataTableColumn<BranchStats>[] = [
    { key: "name", header: "Branch", cell: (b) => <span className="block">
      <span className="flex items-center gap-2 whitespace-nowrap">{b.name}{b.id === branchId ? <Tag tone="accent">Selected</Tag> : null}</span>
      <span className="row-meta mt-0.5 block text-xs font-normal text-fg-muted">{b.city} · {b.batches} batch{b.batches === 1 ? "" : "es"} · {b.faculty_count} faculty</span>
    </span>, sortValue: (b) => b.name },
    { key: "students", header: "Students", align: "right", cell: (b) => b.students, sortValue: (b) => b.students },
    { key: "score", header: "Observed score", cell: (b) => <div className="min-w-24"><span className="tabular-nums">{pct(b.avg_pct, 1)}</span>{b.avg_pct !== null ? <Progress value={b.avg_pct} label={<span className="sr-only">{b.name} observed score</span>} /> : null}</div>, sortValue: (b) => b.avg_pct },
    { key: "risk", header: "At risk", align: "right", cell: (b) => <Tag tone={b.at_risk ? "warn" : "neutral"}>{b.at_risk}</Tag>, sortValue: (b) => b.at_risk },
    { key: "pending", header: "Reports awaiting release", align: "right", cell: (b) => <Tag tone={b.release_pending ? "warn" : "neutral"}>{b.release_pending}</Tag>, sortValue: (b) => b.release_pending },
    { key: "release-time", header: "Median release time", align: "right", hideBelow: "sm", cell: (b) => b.median_release_hours === null ? "—" : `${fmt(b.median_release_hours)} h`, sortValue: (b) => b.median_release_hours },
    { key: "last-test", header: "Last test", align: "right", cell: (b) => agoText(b.last_test_date), sortValue: (b) => b.last_test_date },
    { key: "interventions", header: "Interventions logged / improved", align: "right", cell: (b) => `${b.interventions_logged} / ${b.interventions_improved}`, sortValue: (b) => b.interventions_logged },
  ];
  return <DataTable columns={columns} rows={branches} rowKey={(b) => b.id} rowHref={(b) => `${staff.owner}?branch_id=${b.id}`} caption="Branch comparison across all cities" empty={<p className="text-sm text-fg-muted">No branches yet. Add your first branch on Branches.</p>} />;
}

export function BranchComparison({ branches, branchId }: { branches: BranchStats[]; branchId?: number | null }) {
  const staff = useStaffRoutes();
  return (
    <Panel id="branches" title="Branch comparison" icon={ChartColumn} className="scroll-mt-20" description="Select a branch to scope the dashboard. Observed scores use each student's latest graded test." action={<LinkButton href={`${staff.owner}/branches`} size="sm">Manage branches</LinkButton>} flush>
      <BranchTable branches={branches} branchId={branchId} />
    </Panel>
  );
}

function BranchForm({ branch, onSaved, onClose }: { branch?: BranchStats; onSaved: (branch: BranchOut) => void | Promise<void>; onClose: () => void }) {
  const user = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const values = new FormData(e.currentTarget);
    const name = String(values.get("name") ?? "").trim();
    const city = String(values.get("city") ?? "").trim();
    if (!name || !city) {
      setError("Enter a branch name and city.");
      formRef.current?.querySelector<HTMLInputElement>(!name ? '[name="name"]' : '[name="city"]')?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = branch ? await updateBranch(branch.id, { name, city }, user.institutionId) : await createBranch({ name, city }, user.institutionId);
      await onSaved(result);
    } catch (err) {
      setError(`${errorMessage(err)} Check the branch name and city, then try again.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title={branch ? "Edit branch" : "Add branch"} onClose={onClose} dismissible={!busy}>
    <form ref={formRef} onSubmit={(e) => void submit(e)} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Branch name" required><Input name="name" required maxLength={120} defaultValue={branch?.name} disabled={busy} /></Field>
        <Field label="City" required><Input name="city" required maxLength={120} defaultValue={branch?.city} autoComplete="address-level2" disabled={busy} /></Field>
      </div>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" busy={busy}>{branch ? "Save" : "Add branch"}</Button>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
      </div>
    </form>
    </Dialog>
  );
}

type BatchPrevious = { branch_id: number | null; faculty_id: number | null; faculty_lead: string | null; exam_date?: string | null };

function BatchPlacementDialog({ batch, branches, faculty, students, onClose, onSaved }: {
  batch: Batch; branches: BranchStats[]; faculty: StaffOut[]; students: number;
  onClose: () => void; onSaved: (batch: Batch, previous: BatchPrevious | null) => Promise<void>;
}) {
  const [branchId, setBranchId] = useState(batch.branch_id ?? "");
  const [facultyId, setFacultyId] = useState(batch.faculty_id ?? "");
  const savedDate = batch.exam_date_assumed ? "" : batch.exam_date ?? "";
  const [examDate, setExamDate] = useState(savedDate);
  const [dateError, setDateError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const roster = useRosterDraft(batch.id);
  const rosterId = useId();
  const count = roster.saved.data?.length || students; // the saved roster, else the students of the batch's sheets
  const moving = (branchId || null) !== (batch.branch_id ?? null);
  const facultyChanged = (facultyId || null) !== (batch.faculty_id ?? null);
  const dateChanged = examDate !== savedDate;
  const placed = moving || facultyChanged || dateChanged;
  const changed = placed || roster.changed;

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !changed) return;
    if (dateChanged && examDate && examDate < today()) { setDateError("Choose today or a later date."); return; }
    if (roster.invalid) { roster.check(); document.getElementById(rosterId)?.focus(); return; }
    if (moving && !confirming) { setConfirming(true); return; }
    setBusy(true);
    setError(null);
    try {
      const result = placed ? await updateBatch(batch.id, { ...(moving ? { branch_id: Number(branchId) || null } : {}), ...(facultyChanged ? { faculty_id: Number(facultyId) || null } : {}), ...(dateChanged ? { exam_date: examDate || null } : {}) }) : batch;
      if (roster.changed) await roster.save();
      await onSaved(result, placed ? { branch_id: batch.branch_id ?? null, faculty_id: batch.faculty_id ?? null, faculty_lead: batch.faculty_lead ?? null, ...(dateChanged ? { exam_date: savedDate || null } : {}) } : null);
    } catch (err) {
      setError(`${errorMessage(err)} Your changes are kept here. Try saving again.`);
    } finally { setBusy(false); }
  }
  return (
    <Dialog open title={`Edit ${batch.name}`} description={`${count} students · Changes apply when you save.`} onClose={onClose} dismissible={!busy}>
      <form onSubmit={(e) => void save(e)} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Move to branch">
          <Select value={branchId} disabled={busy} onChange={(e) => { setBranchId(e.target.value ? Number(e.target.value) : ""); setConfirming(false); }}>
            <option value="">No branch</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.city}</option>)}
          </Select>
        </Field>
        <Field label="Set faculty">
          <Select value={facultyId} disabled={busy} onChange={(e) => { setFacultyId(e.target.value ? Number(e.target.value) : ""); setConfirming(false); }}>
            <option value="">No faculty record{batch.faculty_lead && !batch.faculty_id ? ` · ${batch.faculty_lead}` : ""}</option>
            {faculty.map((f) => <option key={f.id} value={f.id}>{f.name}{f.branch_name ? ` · ${f.branch_name}` : ""}</option>)}
          </Select>
        </Field>
        <Field label="Exam date" error={dateError} helper={examDate ? "Clear the date to use the usual NEET date." : "Empty: the usual NEET date is used."}>
          <Input type="date" min={today()} value={examDate} disabled={busy} onChange={(e) => { setExamDate(e.target.value); setDateError(null); }} />
        </Field>
      </div>
      <RosterField roster={roster} id={rosterId} disabled={busy} />
      {confirming ? <Notice tone="warn">Move {batch.name} and its {count} students to {branches.find((b) => b.id === branchId)?.name ?? "no branch"}? This changes their branch scope.</Notice> : null}
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" busy={busy} disabled={!changed}>{confirming ? "Confirm move & save" : "Save"}</Button>
        <Button onClick={onClose} disabled={busy}>Cancel</Button>
      </div>
      </form>
    </Dialog>
  );
}

export function BranchesView() {
  const staff = useStaffRoutes();
  const user = useSession();
  const fetcher = useCallback(async () => {
    const [dashboard, faculty] = await Promise.all([getOwnerDashboard(user.institutionId), getStaff(null, user.institutionId)]);
    return { dashboard, faculty };
  }, [user.institutionId]);
  const { data, error, loading, reload, setData } = useAsync(fetcher);
  const [adding, setAdding] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchStats | null>(null);
  const [editingBatch, setEditingBatch] = useState<Batch | null>(null);
  const [undo, setUndo] = useState<({ id: number } & BatchPrevious) | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  async function undoBatch() {
    if (saving || !undo) return;
    setSaving(true);
    setSaveError(null);
    try {
      const restored = await updateBatch(undo.id, { branch_id: undo.branch_id, faculty_id: undo.faculty_id, ...(undo.exam_date !== undefined ? { exam_date: undo.exam_date } : {}), ...(!undo.faculty_id ? { faculty_lead: undo.faculty_lead } : {}) });
      setData((previous) => previous ? { ...previous, dashboard: { ...previous.dashboard, batches: previous.dashboard.batches.map((b) => b.batch.id === restored.id ? { ...b, batch: restored } : b) } } : previous);
      setUndo(null);
      setSaved("Previous batch details restored.");
      await reload();
    } catch (err) {
      setSaveError(`${errorMessage(err)} Try Undo again.`);
    } finally {
      setSaving(false);
    }
  }

  const branches = data?.dashboard.branches ?? [];
  const batches = data?.dashboard.batches.map((b) => b.batch) ?? [];
  const unassigned = batches.filter((b) => b.branch_id === null || b.branch_id === undefined);
  const studentsIn = new Map(data?.dashboard.batches.map((b) => [b.batch.id, b.students]));
  const batchColumns: DataTableColumn<Batch>[] = [
    { key: "name", header: "Batch", cell: (b) => <span className="inline-flex min-w-0 flex-wrap items-center gap-2"><span className="[overflow-wrap:anywhere]">{b.name}</span>{studentsIn.get(b.id) ? null : <Tag tone="warn">No students</Tag>}</span>, sortValue: (b) => b.name },
    { key: "lead", header: "Lead", cell: (b) => b.faculty_lead || <span className="text-fg-muted">Not set</span>, sortValue: (b) => b.faculty_lead },
    { key: "students", header: "Students", align: "right", cell: (b) => studentsIn.get(b.id) ?? 0, sortValue: (b) => studentsIn.get(b.id) ?? 0 },
    { key: "date", header: "Exam date", cell: (b) => <span className="inline-flex flex-wrap items-center gap-2"><span className="whitespace-nowrap tabular-nums">{formatDay(b.exam_date)}</span>{b.exam_date_assumed ? <Tag title="The usual NEET date: no date set for this batch">Assumed</Tag> : null}</span>, sortValue: (b) => b.exam_date },
    { key: "plan", header: "Study plan", cell: (b) => b.strategy_mode ? <Tag tone={STRATEGY_TONE[b.strategy_mode]}>{STRATEGY_LABEL[b.strategy_mode]}</Tag> : <span className="text-fg-muted">Not set</span> },
    { key: "edit", header: <span className="sr-only">Edit batch</span>, align: "right", stackFull: true, cell: (b) => <Button size="sm" onClick={() => setEditingBatch(b)} disabled={saving} aria-label={`Edit batch ${b.name}`}>Edit batch</Button> },
  ];
  const batchTable = (rows: Batch[], caption: string) => <DataTable columns={batchColumns} rows={rows} rowKey={(b) => b.id} caption={caption} />;

  return (
    <div className="min-w-0 space-y-3">
      <PageHeader title="Branches" description="Branch details, and each batch's branch, faculty lead, exam date and students." controls={<><RefreshButton onRefresh={() => void reload()} busy={loading} /><Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>Add branch</Button></>} />
      {error ? <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Could not load branches and faculty" /> : null}
      {saveError ? <Notice tone="bad">{saveError}</Notice> : null}
      {saved ? <div role="status" className="sticky top-16 z-20 flex flex-wrap items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-sm text-ok-600"><span>{saved}</span>{undo ? <Button size="sm" busy={saving} onClick={() => void undoBatch()}>Undo</Button> : null}</div> : null}
      {!data && loading ? <PanelSkeleton rows={4} label="Loading branches" /> : null}
      {data && branches.length === 0 ? <Notice>No branches yet. Use Add branch, then assign the batches below.</Notice> : null}
      <div className="min-w-0 space-y-3">
        {branches.map((branch) => {
          const branchBatches = batches.filter((b) => b.branch_id === branch.id);
          return (
            <Panel key={branch.id} title={branch.name} icon={Building2} description={`${branch.city} · ${plural(branchBatches.length, "batch", "batches")} · ${plural(branch.students, "student")} · ${branch.faculty_count} faculty`} action={<><LinkButton href={`${staff.owner}?branch_id=${branch.id}`} size="sm">Dashboard</LinkButton><Button size="sm" onClick={() => setEditingBranch(branch)} aria-label={`Edit branch ${branch.name}`}>Edit branch</Button></>} flush={branchBatches.length > 0}>
              {branchBatches.length ? batchTable(branchBatches, `Batches in ${branch.name}`) : <p className="text-sm text-fg-muted">No batches assigned. Move a batch here from another branch or the unassigned list.</p>}
            </Panel>
          );
        })}
      </div>
      {unassigned.length ? (
        <Panel title="Batches without a branch" icon={Building2} flush>
          {batchTable(unassigned, "Batches without a branch")}
        </Panel>
      ) : null}
      {adding || editingBranch ? <BranchForm branch={editingBranch ?? undefined} onClose={() => { setAdding(false); setEditingBranch(null); }} onSaved={async (branch) => { setUndo(null); setSaveError(null); setSaved(`${editingBranch ? "Saved" : "Added"} ${branch.name}.`); setAdding(false); setEditingBranch(null); await reload(); }} /> : null}
      {editingBatch ? <BatchPlacementDialog batch={editingBatch} branches={branches} faculty={data?.faculty ?? []} students={data?.dashboard.batches.find((b) => b.batch.id === editingBatch.id)?.students ?? 0} onClose={() => setEditingBatch(null)} onSaved={async (batch, previous) => { setData((current) => current ? { ...current, dashboard: { ...current.dashboard, batches: current.dashboard.batches.map((b) => b.batch.id === batch.id ? { ...b, batch } : b) } } : current); setUndo(previous ? { id: batch.id, ...previous } : null); setSaved(`Saved ${batch.name}.`); setSaveError(null); setEditingBatch(null); await reload(); }} /> : null}
    </div>
  );
}

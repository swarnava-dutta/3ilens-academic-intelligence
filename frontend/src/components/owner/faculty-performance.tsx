"use client";

import { GraduationCap, Plus, RotateCw } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";
import { useSession } from "@/components/shell/session-context";
import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { Button, DataTable, Dialog, Field, Input, Notice, PageHeader, Panel, PanelSkeleton, Select, Tag, type DataTableColumn } from "@/components/ui";
import { errorMessage, getOwnerDashboard } from "@/lib/api";
import { createStaff, getStaff } from "@/lib/org-api";
import type { Batch, BranchStats, FacultyStats, OwnerDashboard, StaffOut } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { fmt, fmtDateTime, pct } from "./format";
import { agoText } from "./owner-ui";
import { parseBranchId } from "./scope";
import { ErrorNote } from "./states";

export function FacultyAttention({ data }: { data: OwnerDashboard }) {
  const routes = useStaffRoutes();
  const rows = data.faculty_perf.flatMap((f) => {
    const batches = data.batches.filter((b) => b.batch.branch_id === f.branch_id && (f.staff_id !== null ? b.batch.faculty_id === f.staff_id : b.batch.faculty_lead === f.name));
    const batchIds = new Set(batches.map((b) => b.batch.id));
    const pending = (data.at_risk_students ?? []).filter((s) => batchIds.has(s.batch_id) && !s.actioned);
    return pending.length ? [{ f, batches, pending }] : [];
  }).sort((a, b) => b.pending.length - a.pending.length).slice(0, 3);
  return rows.length ? <ul className="divide-y divide-line-soft">{rows.map(({ f, batches, pending }) => {
    return <li key={`${f.staff_id}:${f.branch_id}:${f.name}`}><Link href={routes.students({ batch_id: pending[0]?.batch_id ?? batches[0].batch.id })} className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-control py-2 text-sm text-heading hover:text-primary focus-visible:outline-3 focus-visible:outline-focus"><span><span className="font-semibold">{f.name}</span><span className="ml-2 text-xs text-fg-muted">{f.branch_name ?? "Unassigned"}</span></span><span>{pending.length} at risk with no intervention since their latest test</span></Link></li>;
  })}</ul> : <p className="text-sm text-fg-muted">No faculty have at-risk students waiting for an intervention.</p>;
}

export function FacultyPerformanceTable({ faculty, staff = [], batches = [] }: { faculty: FacultyStats[]; staff?: StaffOut[]; batches?: Batch[] }) {
  const routes = useStaffRoutes();
  const staffById = new Map(staff.map((f) => [f.id, f]));
  const ordered = [...faculty].sort((a, b) => b.at_risk - a.at_risk || a.name.localeCompare(b.name));
  const facultyBatches = (f: FacultyStats) => batches.filter((b) => b.branch_id === f.branch_id && (f.staff_id !== null ? b.faculty_id === f.staff_id : b.faculty_lead === f.name));
  const columns: DataTableColumn<FacultyStats>[] = [
    { key: "name", header: "Faculty", cell: (f) => {
      const subjects = f.staff_id === null ? [] : staffById.get(f.staff_id)?.subjects ?? [];
      const batchNames = facultyBatches(f).map((b) => b.name).join(", ");
      return <span className="block min-w-40"><span className="block whitespace-nowrap font-semibold">{f.name}</span><span className="mt-0.5 block text-xs font-normal text-fg-muted">{[f.branch_name ?? "Unassigned", batchNames || "No batches", ...subjects].join(" · ")}</span></span>;
    }, sortValue: (f) => f.name },
    { key: "students", header: "Students", align: "right", cell: (f) => f.students, sortValue: (f) => f.students },
    { key: "score", header: "Observed score", align: "right", cell: (f) => pct(f.avg_pct, 1), sortValue: (f) => f.avg_pct },
    { key: "risk", header: "At risk", align: "right", cell: (f) => <Tag tone={f.at_risk ? "warn" : "neutral"}>{f.at_risk}</Tag>, sortValue: (f) => f.at_risk },
    { key: "released", header: "Reports released", align: "right", cell: (f) => f.released, sortValue: (f) => f.released },
    { key: "release-time", header: "Median release time", align: "right", hideBelow: "sm", cell: (f) => f.median_release_hours === null ? "—" : `${fmt(f.median_release_hours)} h`, sortValue: (f) => f.median_release_hours },
    { key: "active", header: "Last active", align: "right", cell: (f) => f.last_active ? <span title={fmtDateTime(f.last_active)}>{agoText(f.last_active)}</span> : <Tag tone="warn">No activity</Tag>, sortValue: (f) => f.last_active },
    { key: "interventions", header: "Interventions logged / improved", align: "right", cell: (f) => `${f.interventions_logged} / ${f.interventions_improved}`, sortValue: (f) => f.interventions_logged },
  ];
  return <div onClick={(event) => {
    const target = event.target as Element;
    if (!target.closest("a, button, input, select, details")) target.closest("tbody tr")?.querySelector<HTMLAnchorElement>("a[href]")?.click();
  }}><DataTable columns={columns} rows={ordered} rowKey={(f) => `${f.staff_id ?? "lead"}:${f.branch_id ?? "none"}:${f.name}`} rowHref={(f) => {
    const batch = facultyBatches(f)[0];
    if (!batch) return null;
    const params = new URLSearchParams({ batch_id: String(batch.id) });
    if (f.branch_id !== null) params.set("branch_id", String(f.branch_id));
    return `${routes.cohort()}?${params}`;
  }} className="sm:[&_th:first-child]:sticky sm:[&_th:first-child]:left-0 sm:[&_th:first-child]:z-20 sm:[&_th:first-child]:bg-table-head sm:[&_td:first-child]:sticky sm:[&_td:first-child]:left-0 sm:[&_td:first-child]:z-10 sm:[&_td:first-child]:bg-surface" caption="Faculty performance by branch. Select faculty to open their batch." defaultSort={{ key: "risk", dir: "desc" }} empty={<p className="text-sm text-fg-muted">No faculty in this scope. Add faculty to a branch, then set the lead for its batches.</p>} /></div>;
}

function AddFacultyDialog({ branches, branchId, onClose, onSaved }: {
  branches: BranchStats[]; branchId: number | null; onClose: () => void; onSaved: () => Promise<void>;
}) {
  const user = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const values = new FormData(e.currentTarget);
    const name = String(values.get("name") ?? "").trim();
    const email = String(values.get("email") ?? "").trim().toLowerCase();
    if (!name || !email) {
      setError("Enter a faculty name and email address.");
      e.currentTarget.querySelector<HTMLInputElement>(!name ? '[name="name"]' : '[name="email"]')?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createStaff({
        name, email,
        role: values.get("role") === "academic_head" ? "academic_head" : "faculty",
        branch_id: parseBranchId(String(values.get("branch") ?? "")),
        subjects: [...new Set(String(values.get("subjects") ?? "").split(",").map((s) => s.trim()).filter(Boolean))],
      }, user.institutionId);
      await onSaved();
      onClose();
    } catch (err) {
      const message = errorMessage(err);
      setError(message.includes("staff_email_taken") ? "This email is already used in the institute. Enter a different email." : `${message} Check the details and try again.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open title="Add faculty" description="Create a staff record for the owner to monitor." onClose={onClose} dismissible={!busy}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3">
        <Field label="Name" required><Input name="name" required maxLength={120} autoComplete="name" disabled={busy} /></Field>
        <Field label="Email" required><Input name="email" type="email" required maxLength={254} autoComplete="email" disabled={busy} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Role"><Select name="role" defaultValue="faculty" disabled={busy}><option value="faculty">Faculty</option><option value="academic_head">Academic head</option></Select></Field>
          <Field label="Branch"><Select name="branch" defaultValue={branchId ?? ""} disabled={busy}><option value="">Unassigned</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name} · {b.city}</option>)}</Select></Field>
        </div>
        <Field label="Subjects" optional helper="Separate subjects with commas, for example Physics, Chemistry."><Input name="subjects" maxLength={500} disabled={busy} /></Field>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" icon={Plus} busy={busy}>Add faculty</Button>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
        </div>
      </form>
    </Dialog>
  );
}

export function FacultyPerformanceView() {
  const user = useSession();
  const params = useSearchParams();
  const branchId = parseBranchId(params.get("branch_id"));
  const fetcher = useCallback(async () => {
    const [dashboard, staff] = await Promise.all([getOwnerDashboard(user.institutionId, { branchId }), getStaff(null, user.institutionId)]);
    return { dashboard, staff };
  }, [branchId, user.institutionId]);
  const { data, error, loading, reload } = useAsync(fetcher);
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const inScope = (data?.dashboard.scope_branch_id ?? null) === branchId;


  return (
    <div className="min-w-0 space-y-3">
      <PageHeader title="Faculty performance" description="Review faculty across branches. Select a column heading to sort." controls={<>

        <Button icon={RotateCw} onClick={() => void reload()} busy={loading}>Refresh</Button>
        <Button variant="primary" icon={Plus} onClick={() => { setAdding(true); setSaved(false); }} disabled={!data || !inScope}>Add faculty</Button>
      </>} />
      {error ? <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Could not load faculty performance" /> : null}
      {saved ? <p role="status" className="text-sm text-ok-600">Faculty record added.</p> : null}
      {!data || !inScope ? (!error ? <PanelSkeleton rows={5} label="Loading faculty performance" /> : null) : (
        <Panel title="Faculty across branches" icon={GraduationCap} description="Observed scores use students' latest graded tests; release time is measured from grading to faculty release." flush>
          <FacultyPerformanceTable key={branchId ?? "all"} faculty={data.dashboard.faculty_perf ?? []} staff={data.staff} batches={data.dashboard.batches.map((b) => b.batch)} />
        </Panel>
      )}
      {adding && data ? <AddFacultyDialog branches={data.dashboard.branches ?? []} branchId={branchId} onClose={() => setAdding(false)} onSaved={async () => { await reload(); setSaved(true); }} /> : null}
    </div>
  );
}

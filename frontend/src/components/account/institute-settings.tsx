"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { Building2, Layers, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { Button, DataTable, ErrorState, LinkButton, PageHeader, Panel, Tag, link, type DataTableColumn, type Tone } from "@/components/ui";
import { plural } from "@/lib/format";
import type { Batch } from "@/lib/types";
import { ErrorNote } from "@/components/owner/states";
import { TechnicalSettings } from "@/components/integrations/integrations-view";
import { BatchDialog } from "./batch-dialog";
import { DetailList } from "./details";
import { formatDay, PLAN_STATUS, STRATEGY_LABEL, STRATEGY_TONE } from "./format";

export interface AccountRow {
  id: string;
  roleLabel: string;
  name: string;
  email: string;
}

const ROLE_TONE: Record<string, Tone> = { student: "info", faculty: "ok", admin: "warn" };

export function InstituteSettings({ accounts }: { accounts: readonly AccountRow[]; sessionEnds: ReactNode }) {
  const staff = useStaffRoutes();
  const user = useSession();
  const { batches, error, loading, refresh } = useHealth();
  const [editing, setEditing] = useState<Batch | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [showAllBatches, setShowAllBatches] = useState(false);
  const admin = user.role === "admin";
  const signedUp = user.id.startsWith("signup:");

  const columns: DataTableColumn<Batch>[] = [
    { key: "name", header: "Batch", cell: (b) => <span className="inline-flex min-w-0 flex-wrap items-center gap-2 font-semibold text-heading"><span className="min-w-0 [overflow-wrap:anywhere]">{b.name}</span>{b.id === user.batchId ? <Tag tone="accent">Your default</Tag> : null}</span>, sortValue: (b) => b.name },
    { key: "lead", header: "Faculty lead", cell: (b) => b.faculty_lead || "None" },
    { key: "date", header: "Exam date", cell: (b) => <span className="inline-flex flex-wrap items-center gap-2"><span className="whitespace-nowrap tabular-nums">{formatDay(b.exam_date)}</span>{b.exam_date_assumed ? <Tag title="The usual NEET date: no date set for this batch">Assumed</Tag> : null}</span>, sortValue: (b) => b.exam_date },
    { key: "plan", header: "Study plans", cell: (b) => b.strategy_mode ? <Tag tone={STRATEGY_TONE[b.strategy_mode]}>{STRATEGY_LABEL[b.strategy_mode]}</Tag> : <span className="text-fg-muted">Not set</span>, hideBelow: "lg" },
    { key: "edit", header: <span className="sr-only">Edit</span>, align: "right", stackFull: true, cell: (b) => <Button size="sm" onClick={() => setEditing(b)} aria-label={`Edit ${b.name}`}>Edit</Button> },
  ];
  const branchCount = new Set(batches?.map((b) => b.branch_id).filter((id) => id != null)).size;
  const accountColumns: DataTableColumn<AccountRow>[] = [
    { key: "account", header: "Account", cell: (a) => <span className="block min-w-0 [overflow-wrap:anywhere]"><span className="block font-semibold text-heading">{a.name}</span><span className="mt-0.5 block font-mono text-xs text-fg-muted">{a.email}</span></span> },
    { key: "role", header: "Role / scope", cell: (a) => <span className="inline-flex flex-wrap items-center gap-2"><Tag tone={ROLE_TONE[a.id] ?? "neutral"}>{a.id === "admin" ? "Institute owner" : a.roleLabel}</Tag>{a.id === user.id ? <Tag tone="info">You</Tag> : null}</span> },
    { key: "status", header: "Status", cell: () => <Tag tone="ok">Active</Tag> },
  ];
  async function retry() {
    setRetrying(true);
    try { await refresh(); } finally { setRetrying(false); }
  }
  const failed = !loading && batches !== null && batches.length === 0 && error;
  return <div className="min-w-0 space-y-3">
    <PageHeader title="Settings" description={admin ? "Institute details, batches, sign-in accounts and integrations." : "Institute details, batches and sign-in accounts."} />
    <Panel title="Institute & plan" icon={Building2}>
      <DetailList items={[
        { term: "Name", value: user.institutionLabel },
        { term: "Exam", value: user.exam || "NEET" },
        ...(admin ? [{ term: "Pilot stage", value: PLAN_STATUS.stage }, { term: "Commercial status", value: PLAN_STATUS.commercial }] : []),
        { term: "Release policy", value: "Faculty checks and releases each report" },
      ]} />
    </Panel>
    {/* Owners manage batches on Branches (one batch editor); faculty, who have no Branches page, edit here. */}
    {admin ? (
      <Panel title="Batches" icon={Layers} description={batches === null ? "Loading batches" : `${plural(batches.length, "batch", "batches")} across ${plural(branchCount, "branch", "branches")} · leads, exam dates and students are managed on Branches`} action={<LinkButton href={`${staff.owner}/branches`} size="sm">Edit on Branches</LinkButton>}>
        {error ? <ErrorNote error={error} onRetry={() => void retry()} retrying={retrying} prefix="Could not refresh batches" /> : null}
      </Panel>
    ) : <Panel title="Batches" icon={Layers} description="Exam dates guide students' study plans. Edit a batch to list its students." flush>
      {saved ? <p role="status" className="mx-3 mb-3 text-sm text-ok-600 sm:mx-4">{saved}</p> : null}
      {error && !failed ? <div className="mx-3 mb-3 sm:mx-4"><ErrorNote error={error} onRetry={() => void retry()} retrying={retrying} prefix="Could not refresh batches" /></div> : null}
      <DataTable caption="Batches of the institute" columns={columns} rows={failed ? [] : showAllBatches ? batches : batches?.slice(0, 4)} rowKey={(b) => b.id} loading={batches === null} loadingRows={3} error={failed ? <ErrorState what="Could not load the batches." hint="Try loading the batch list again." onRetry={() => void retry()} retrying={retrying} detail={error} /> : undefined} empty={<p className="text-sm text-fg-muted">No batches yet.</p>} />
      {batches && batches.length > 4 ? <div className="mx-3 my-3 border-t border-line-soft pt-2 sm:mx-4"><Button size="sm" variant="quiet" aria-expanded={showAllBatches} onClick={() => setShowAllBatches((all) => !all)}>{showAllBatches ? "Show fewer batches" : `View all ${batches.length} batches`}</Button></div> : null}
    </Panel>}
    <Panel title="Sign-in accounts" icon={UserRound} description={admin ? <>Demo sign-in accounts. Faculty records are on <Link href={`${staff.owner}/faculty`} className={link}>Faculty performance</Link>.</> : "Demo sign-in accounts and their access."} flush>
      <DataTable caption="Demo accounts and their roles" columns={accountColumns} rows={accounts} rowKey={(a) => a.id} />
      {signedUp ? <p className="mx-3 my-3 text-xs text-fg-muted [overflow-wrap:anywhere] sm:mx-4">You signed up as {user.name}. This temporary account is not on the list.</p> : null}
    </Panel>
    {admin ? <TechnicalSettings /> : null}
    {editing ? <BatchDialog batch={editing} onClose={() => setEditing(null)} onSaved={async (b) => { setEditing(null); setSaved(`Saved ${b.name}: exam date ${formatDay(b.exam_date)}${b.exam_date_assumed ? " (assumed)" : ""}.`); await refresh(); }} /> : null}
  </div>;
}

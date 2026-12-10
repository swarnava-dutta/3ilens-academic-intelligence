"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, ClipboardList, GraduationCap } from "lucide-react";
import { useSession } from "@/components/shell/session-context";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { Button, Disclosure, LinkButton, Notice, PageHeader, Panel, RefreshButton, Select, jumpLink, jumpList } from "@/components/ui";
import { BandSkeleton, EmptyState, PanelSkeleton, Skeleton } from "@/components/ui/states";
import { getOwnerDashboard } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { AttentionList, type AttentionHandle } from "./attention-list";
import { BranchComparison } from "./branches-view";
import { FacultyAttention } from "./faculty-performance";
import { parseBranchId } from "./scope";
import { OwnerKpis } from "./kpis";
import { GovernanceSummary } from "./governance-summary";
import { EffectivenessCard } from "./effectiveness-card";
import { CostPanel } from "./cost-panel";
import { WhatIfSimulator } from "./what-if";
import { ProgressPanel } from "./progress-panel";
import { clockText, periodText } from "./owner-ui";
import type { OwnerTab } from "./owner-tabs";
import { ErrorNote } from "./states";

/** Governance & renewal: one scrolling page; these jump links reach each section. */
const SECTIONS = [
  { anchor: "evidence", label: "Pilot evidence" },
  { anchor: "interventions", label: "Intervention effectiveness" },
  { anchor: "cost", label: "Cost & speed" },
] as const;

export function OwnerSkeleton() {
  return (
    <div aria-busy="true" className="space-y-3">
      <span role="status" className="sr-only">Loading the institute dashboard</span>
      <div aria-hidden className="space-y-2">
        <Skeleton className="h-7 w-56 max-w-full" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <BandSkeleton label="Loading the monthly review" />
      <PanelSkeleton rows={3} label="Loading decisions" />
      <PanelSkeleton rows={4} label="Loading branch comparison" />
    </div>
  );
}

export function OwnerDashboard() {
  const staff = useStaffRoutes();
  const user = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const branchId = parseBranchId(searchParams.get("branch_id"));
  const institutionId = user.institutionId;
  const fetcher = useCallback(() => getOwnerDashboard(institutionId, { branchId }), [institutionId, branchId]);
  const { data, error, loading, reload } = useAsync(fetcher);
  const currentTab = searchParams.get("tab");
  const governance = ["governance", "faculty", "interventions", "cost", "whatif"].includes(currentTab ?? "");
  const attention = useRef<AttentionHandle>(null);
  const [effectBatchId, setEffectBatchId] = useState<number | null>(null);
  const [scenarioOpened, setScenarioOpened] = useState(false);

  useEffect(() => {
    if (!data || loading || (data.scope_branch_id ?? null) !== branchId) return;
    const anchor = window.location.hash.slice(1) || (currentTab === "cost" ? "cost" : currentTab === "interventions" || currentTab === "whatif" ? "interventions" : "");
    if (anchor) document.getElementById(anchor)?.scrollIntoView({ block: "start" });
  }, [data, loading, branchId, currentTab]);

  function scopeBranch(id: number | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (id === null) params.delete("branch_id"); else params.set("branch_id", String(id));
    router.replace(`${pathname}${params.size ? `?${params}` : ""}`, { scroll: false });
  }

  function openDetail(tab: OwnerTab | "cost" | "interventions") {
    if (tab === "progress") {
      document.getElementById("progress-title")?.focus();
      document.getElementById("owner-details")?.scrollIntoView({ block: "start" });
    } else if (tab === "cost" || tab === "interventions") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", tab);
      router.push(`${pathname}?${params}#${tab}`);
    } else {
      const params = new URLSearchParams();
      params.set("tab", tab === "topics" ? "chapters" : tab);
      if (branchId !== null) params.set("branch_id", String(branchId));
      router.push(`${staff.cohort()}?${params}`);
    }
  }

  if (!data || (data.scope_branch_id ?? null) !== branchId) {
    if (error) return (
      <div className="space-y-3">
        <PageHeader title={governance ? "Governance & renewal" : "Dashboard"} description={user.institutionLabel} />
        <Panel title="Institute summary" icon={Building2}>
          <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Could not load this branch's dashboard" />
          {branchId !== null ? <Button className="mt-3" onClick={() => scopeBranch(null)}>All branches</Button> : null}
        </Panel>
      </div>
    );
    return <OwnerSkeleton />;
  }

  const instId = data.institution?.id ?? institutionId;
  const period = periodText(data.period?.first, data.period?.last) ?? "No graded sheets yet";
  const selected = data.branches?.find((b) => b.id === branchId);
  const signals = data.signals ?? [];
  const scopeQuery = branchId === null ? "" : `?branch_id=${branchId}`;
  const effectBatch = data.batches.some((b) => b.batch.id === effectBatchId) ? effectBatchId : branchId === null ? null : data.batches[0]?.batch.id ?? null;
  const defaultBatch = [...data.batches].sort((a, b) => (b.at_risk_unactioned ?? 0) - (a.at_risk_unactioned ?? 0))[0]?.batch.id ?? null;

  return (
    <div className="min-w-0 space-y-3">
      <PageHeader
        title={governance ? "Governance & renewal" : "Dashboard"}
        description={`${user.institutionLabel} · ${period}${selected ? ` · ${selected.name}, ${selected.city}` : ""}`}
        controls={<>
          <RefreshButton onRefresh={() => void reload()} busy={loading} />
          <span aria-live="polite" className="sr-only">{loading ? "Refreshing" : `Updated ${clockText(data.generated_at)}`}</span>
        </>}
      />
      {error ? <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Refresh failed, showing the last data" /> : null}
      {!governance && data.is_demo ? <Notice>Synthetic sample records · {data.demo_count} of {data.totals.submissions} sheets are demo data.</Notice> : null}
      {governance ? (
        <>
          <nav aria-label="On this page" className={jumpList}>
            {SECTIONS.map((s) => <a key={s.anchor} href={`#${s.anchor}`} className={jumpLink}>{s.label}</a>)}
          </nav>
          <GovernanceSummary data={data} />
          <section id="interventions" aria-label="Intervention effectiveness" className="scroll-mt-20 space-y-3">
            {branchId === null || effectBatch !== null ? <EffectivenessCard key={branchId ?? "all"} institutionId={instId} batchId={effectBatch} variant="owner" filter={
              <label className="flex items-center gap-2 text-dense font-semibold text-heading">
                Batch
                <Select value={effectBatch ?? ""} onChange={(e) => setEffectBatchId(parseBranchId(e.target.value))} className="w-48 max-w-full">
                  {branchId === null ? <option value="">All batches</option> : null}
                  {data.batches.map((b) => <option key={b.batch.id} value={b.batch.id}>{b.batch.name}</option>)}
                </Select>
              </label>
            } /> : <Notice>No batches in this branch yet.</Notice>}
            <Disclosure summary="Explore an intervention scenario" onToggle={(open) => { if (open) setScenarioOpened(true); }} className="rounded-panel border border-line bg-surface p-3">
              {scenarioOpened && (branchId === null || data.batches.length > 0) ? <WhatIfSimulator key={branchId ?? "all"} institutionId={instId} defaultBatchId={defaultBatch} calibration={data.interventions} allowedBatchIds={branchId === null ? undefined : data.batches.map((b) => b.batch.id)} /> : null}
            </Disclosure>
          </section>
          <CostPanel data={data} />
        </>
      ) : (
        <>
          <OwnerKpis data={data} onJump={(key) => attention.current?.open(key)} canJump={(key) => signals.some((s) => s.key === key)} />
          <AttentionList ref={attention} signals={signals} atRisk={data.at_risk_students ?? []} release={data.release ?? null} generatedAt={data.generated_at} onOpenTab={openDetail} />
          <BranchComparison branches={data.branches ?? []} branchId={branchId} />
          <Panel title="Faculty needing attention" icon={GraduationCap} action={<LinkButton href={`${staff.owner}/faculty${scopeQuery}`} size="sm">View all</LinkButton>}>
            <FacultyAttention data={data} />
          </Panel>
          {data.totals.completed === 0 ? (
            <Panel title="No graded sheets yet" icon={ClipboardList}>
              <EmptyState title="Observed scores and progress appear after sheets are graded." body="Manage branches and faculty now, or upload sheets on Intake & review." action={<LinkButton href={staff.intake()}>Intake &amp; review</LinkButton>} />
            </Panel>
          ) : null}
          <ProgressPanel data={data} />
        </>
      )}
    </div>
  );
}

"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Building2, ClipboardList, RotateCw } from "lucide-react";
import { Notice } from "@/components/ui/notice";
import { PageHeader } from "@/components/ui/page-header";
import { Panel } from "@/components/ui/panel";
import { BandSkeleton, EmptyState, PanelSkeleton, Skeleton } from "@/components/ui/states";
import { btn, field, label as labelCls, tag } from "@/components/ui/styles";
import { FALLBACK_INSTITUTION } from "@/components/workspace/format";
import { getOwnerDashboard, updateBatch } from "@/lib/api";
import type { OwnerDashboard as OwnerData } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { AnswerMix } from "./answer-mix";
import { AssessmentOperations } from "./assessment-operations";
import { AttentionList, type AttentionHandle } from "./attention-list";
import { BatchesTable } from "./batches-table";
import { EffectivenessCard } from "./effectiveness-card";
import { OwnerKpis } from "./kpis";
import { GovernanceExports, GovernanceSummary } from "./governance-summary";
import { OperationalLinks } from "./operational-links";
import { clockText } from "./owner-ui";
import { OwnerTabs, parseOwnerTab, type OwnerTab, type OwnerTabsHandle } from "./owner-tabs";
import { ErrorNote } from "./states";
import { WhatIfSimulator } from "./what-if";

const TITLE = "Dashboard";

/** Loading placeholder shaped like the page: title, summary band, attention list beside the answer mix, batches. */
export function OwnerSkeleton() {
  return (
    <div aria-busy="true" className="space-y-6">
      <span role="status" className="sr-only">
        Loading the institute dashboard
      </span>
      <div aria-hidden className="space-y-2">
        <Skeleton className="h-7 w-56 max-w-full" />
        <Skeleton className="h-4 w-96 max-w-full" />
      </div>
      <BandSkeleton label="Loading the institution summary" />
      <div className="grid gap-4 xl:grid-cols-12">
        <PanelSkeleton rows={4} label="Loading what needs attention" className="xl:col-span-8" />
        <PanelSkeleton rows={3} label="Loading how students answered" className="xl:col-span-4" />
      </div>
      <PanelSkeleton rows={3} label="Loading batches" />
    </div>
  );
}

function patchLead(data: OwnerData | null, batchId: number, lead: string | null): OwnerData | null {
  if (!data) return data;
  return {
    ...data,
    batches: data.batches.map((s) => (s.batch.id === batchId ? { ...s, batch: { ...s.batch, faculty_lead: lead } } : s)),
  };
}

/**
 * Institute-owner overview (FR-5.9): the summary band (students at risk first), what needs
 * attention beside how students answered, the batches, then detail tabs (progress, topics, exam
 * behaviour, faculty, interventions, what-if, cost). Every count is of students by their latest
 * test unless it says sheets. Demo sign-in only; the API behind this page is open in this proof of concept.
 */
export function OwnerDashboard() {
  const staff = useStaffRoutes();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [institutionId, setInstitutionId] = useState<number | null>(null);
  const fetcher = useCallback(() => getOwnerDashboard(institutionId), [institutionId]);
  const { data, error, loading, reload, setData } = useAsync(fetcher);
  // With no valid ?tab, open on Progress only when there is a like-for-like change to show; otherwise on
  // Chapters, so the last module of the page is never an empty state beside tabs with data.
  const progressEmpty = data ? (data.progress?.students ?? 0) === 0 : false;
  const defaultTab: OwnerTab = progressEmpty ? "topics" : "progress";
  const tab = parseOwnerTab(searchParams.get("tab"), defaultTab);
  const governance = tab === "faculty" || tab === "interventions" || tab === "cost";
  const attention = useRef<AttentionHandle>(null);
  const tabs = useRef<OwnerTabsHandle>(null);
  const pendingTabFocus = useRef<OwnerTab | null>(null);

  const setTab = useCallback(
    (next: OwnerTab) => {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", next);
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [router, pathname, searchParams],
  );

  const openTab = useCallback(
    (next: OwnerTab) => {
      pendingTabFocus.current = next;
      setTab(next);
      if (next === tab) {
        tabs.current?.focus(next);
        pendingTabFocus.current = null;
      }
    },
    [setTab, tab],
  );

  useEffect(() => {
    if (pendingTabFocus.current !== tab) return;
    tabs.current?.focus(tab);
    pendingTabFocus.current = null;
  }, [tab]);

  const saveLead = useCallback(
    async (batchId: number, lead: string | null) => {
      const before = data?.batches.find((s) => s.batch.id === batchId)?.batch.faculty_lead ?? null;
      setData((d) => patchLead(d, batchId, lead));
      try {
        const saved = await updateBatch(batchId, { faculty_lead: lead });
        setData((d) => patchLead(d, batchId, saved.faculty_lead));
      } catch (err) {
        setData((d) => patchLead(d, batchId, before));
        throw err;
      }
    },
    [data, setData],
  );

  if (!data) {
    if (error) {
      return (
        <div className="space-y-6">
          <PageHeader title={governance ? "Governance & renewal" : TITLE} description="Assess cohort → Identify gaps → Assign intervention → Retest → Review" />
          <Panel title="Institute Summary" icon={Building2}>
            <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Could not load the institute dashboard" />
          </Panel>
          {/* These two sections have their own endpoints, so they still work when the overview call fails. */}
          <EffectivenessCard institutionId={institutionId} variant="owner" hideCalibration />
          <WhatIfSimulator institutionId={institutionId} />
        </div>
      );
    }
    return <OwnerSkeleton />;
  }

  const t = data.totals;
  const empty = (t?.completed ?? 0) === 0;
  const instId = data.institution?.id ?? institutionId;
  // The placeholder institution ("Instit-42") is never shown as if it were a real name (as in the rail).
  const instName = data.institution?.name && data.institution.name !== FALLBACK_INSTITUTION ? data.institution.name : null;
  const signals = data.signals ?? [];
  const counts = `${t.batches} batch${t.batches === 1 ? "" : "es"}, ${t.students} student${t.students === 1 ? "" : "s"}`;
  const description = `${instName ? `${instName}: ` : ""}${counts} · Assess cohort → Identify gaps → Assign intervention → Retest → Review`;
  const hasMix = (data.exam_behaviour?.overall?.mcqs ?? 0) > 0;

  return (
    <div className="min-w-0 space-y-3">
      <PageHeader
        title={governance ? "Governance & renewal" : TITLE}
        description={description}
        controls={
          <>
            {data.institutions?.length > 1 ? (
              <label className="flex min-w-0 flex-col gap-1">
                <span className={labelCls}>Institution</span>
                <select
                  value={instId ?? ""}
                  onChange={(e) => setInstitutionId(e.target.value ? Number(e.target.value) : null)}
                  className={cn(field, "w-56 max-w-full")}
                >
                  {data.institutions.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {data.is_demo ? (
              <span
                className={cn(tag("neutral"), "min-w-0 max-w-full whitespace-nowrap px-2")}
                title={`${data.demo_count} of ${t.submissions} sheets are sample data. Synthetic sample records · not real students.`}
              >
                <span className="truncate">{data.demo_count} of {t.submissions} sheets are sample data</span>
              </span>
            ) : null}
            <button type="button" onClick={() => void reload()} disabled={loading} className={btn.secondary}>
              <RotateCw className={cn("size-4", loading && "motion-safe:animate-spin")} strokeWidth={1.75} aria-hidden />
              Refresh
            </button>
            <span aria-live="polite" className="sr-only">
              {loading ? "Refreshing" : `Updated ${clockText(data.generated_at)}`}
            </span>
          </>
        }
      />

      {error ? (
        <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Refresh failed, showing the last data" />
      ) : null}

      {governance ? (
        <>
          <GovernanceSummary data={data} />
          <GovernanceExports />
        </>
      ) : (
        <OwnerKpis
          data={data}
          onJump={(key) => attention.current?.open(key)}
          canJump={(key) => signals.some((s) => s.key === key)}
        />
      )}
      {empty ? (
        <Panel title="No Graded Sheets Yet" icon={ClipboardList}>
          <EmptyState
            title="Progress, chapters and faculty figures appear here once sheets are graded."
            body="Upload the answer key and the ticked papers on Intake & review. Set each batch's faculty lead on the institute dashboard."
            action={
              <Link href={staff.intake()} className={btn.secondary}>
                Intake &amp; review
              </Link>
            }
          />
        </Panel>
      ) : null}
      <OwnerTabs
        ref={tabs}
        data={data}
        ids={governance ? ["faculty", "interventions", "cost"] : ["progress", "topics", "behaviour", "whatif"]}
        institutionId={instId}
        tab={tab}
        onTab={setTab}
        side={!governance && data.signals ? (
          <AttentionList
            ref={attention}
            signals={signals}
            atRisk={data.at_risk_students ?? []}
            release={data.release ?? null}
            generatedAt={data.generated_at}
            onOpenTab={openTab}
          />
        ) : undefined}
        overview={governance ? undefined : (
          <div className="min-w-0 space-y-3">
            <BatchesTable batches={data.batches ?? []} samePaper={data.same_paper ?? []} onSaveLead={saveLead} />
            <div className="grid min-w-0 items-start gap-3 min-[701px]:grid-cols-2">
              <AssessmentOperations totals={t} />
              {hasMix ? (
                <AnswerMix
                  behaviour={data.exam_behaviour ?? null}
                  onOpenDetail={() => openTab("behaviour")}
                />
              ) : null}
            </div>
          </div>
        )}
      />

      <OperationalLinks current={governance ? `${pathname}?tab=faculty` : undefined} />
      <Notice>Demo sign-in only. The API behind this page is open in this proof of concept.</Notice>
    </div>
  );
}

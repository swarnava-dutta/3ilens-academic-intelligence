"use client";

import { useOptionalSession } from "@/components/shell/session-context";
import { useStaffRoutes } from "@/components/shell/staff-area";

import { ClipboardList } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useHealth } from "@/components/app-shell";
import { getCohortSittings } from "@/lib/api";
import type { Cohort } from "@/lib/types";
import { btn, EmptyState, Panel } from "@/components/ui";
import { cn } from "@/lib/utils";
import { AboutData } from "./about-data";
import { ActionStrip } from "./action-strip";
import { CohortHeader, StaleBanner } from "./cohort-header";
import { CohortTabs, type RevealRequest, type TabDef } from "./cohort-tabs";
import { Toast, type ToastMessage } from "./dialog";
import { HeadlineTiles } from "./headline";
import { CohortOverview } from "./overview-tab";
import { ScopeBar, ScopeNotes } from "./scope-bar";
import { ScoreDistribution } from "./score-distribution";
import { CohortEmpty, CohortErrorCard, CohortSkeleton, ScopeGone } from "./states";
import { AtRiskCard, RankingCard } from "./student-lists";
import { BehaviourTab } from "./tab-behaviour";
import { ChaptersTab } from "./tab-chapters";
import { ProgressTab } from "./tab-progress";
import { QuestionsTab } from "./tab-questions";
import { TopicMastery } from "./topic-mastery";
import { TodayRow } from "./today-row";
import { useCohortParams, type CohortTab } from "./url";
import { useCohort } from "./use-cohort";
import { WhatsAppDialog } from "./whatsapp-dialog";

/** An API without the cohort page fields: the v1 sections, so the page never breaks. */
function LegacyCohort({ cohort }: { cohort: Cohort }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <RankingCard ranking={cohort.ranking ?? []} mixed={cohort.mixed_rubrics ?? false} />
        <AtRiskCard rows={cohort.at_risk ?? []} />
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
        <TopicMastery topics={cohort.topic_mastery} className="lg:col-span-3" />
        <ScoreDistribution buckets={cohort.score_distribution} className="lg:col-span-2" />
      </div>
    </>
  );
}

/**
 * Cohort page: one test sitting of one batch (each student once, their latest sheet), or each
 * student's latest test. The title with the batch and test, what needs doing, the navy summary
 * band, then the overview: students who need you (the focal module) beside the chapters to
 * re-teach; subjects, answers, questions to check and the change since the last test. Below that the detail, one tab at a time, and "About this data" at the bottom. Links in the
 * band, the panels and the notice open a tab or a panel and scroll it into view.
 * Reads the URL (useSearchParams): render inside <Suspense>.
 */
export function CohortDashboard() {
  const { params, current, href, update } = useCohortParams();
  const branch = Number(new URLSearchParams(current).get("branch_id"));
  const branchId = Number.isInteger(branch) && branch > 0 ? branch : null;
  // Faculty land here as their Dashboard; the owner reaches it as Cohort intelligence.
  const user = useOptionalSession();
  const pageTitle = user?.role === "faculty" ? "Dashboard" : "Cohort intelligence";
  const { health } = useHealth();
  const testRef = useRef<HTMLSelectElement>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [whatsApp, setWhatsApp] = useState<{ ids: number[]; names: Map<number, string> } | null>(null);
  const [aboutOpen, setAboutOpen] = useState(params.keyOpen);
  const [focusKey, setFocusKey] = useState(params.keyOpen ? 1 : 0);
  const [reveal, setReveal] = useState<RevealRequest | null>(null);
  const closeToast = useCallback(() => setToast(null), []);
  const onReveal = useCallback((tab: CohortTab) => setReveal((r) => ({ tab, n: (r?.n ?? 0) + 1 })), []);
  const router = useRouter();
  const staff = useStaffRoutes();

  // One student table per role: old links to this page's Students tab open Students & interventions.
  useEffect(() => {
    if (params.tab !== "students") return;
    const q = new URLSearchParams();
    if (params.batchId !== null) q.set("batch_id", String(params.batchId));
    if (params.rubricId !== null) q.set("rubric_id", String(params.rubricId));
    if (branchId !== null) q.set("branch_id", String(branchId));
    if (params.urgency) q.set("urgency", params.urgency);
    if (params.chapter) q.set("topic", params.chapter);
    if (params.notReleased) q.set("release", "unreleased");
    router.replace(q.size ? `${staff.students()}?${q}` : staff.students());
  }, [params, branchId, router, staff]);

  // First visit (no test and not "all tests"): open the latest class sitting (3+ students) of the
  // batch, or of any batch. Without one: the batch's only test when every student sat that one,
  // else each student's latest test. On an older API, each student's latest test.
  const needsDefault = params.rubricId === null && params.view !== "all";
  const batchKey = String(params.batchId ?? "");
  const [noDefaultFor, setNoDefaultFor] = useState<string | null>(null);
  const resolving = needsDefault && noDefaultFor !== batchKey;
  useEffect(() => {
    if (!resolving) return;
    let cancelled = false;
    getCohortSittings(params.batchId)
      .then((list) => {
        if (cancelled) return;
        const mine = list.filter((s) => params.batchId === null || s.batch_id === params.batchId);
        const pick = mine.find((s) => s.is_class);
        if (pick) update({ batch_id: pick.batch_id, rubric_id: pick.test_id, view: null });
        else if (params.batchId !== null && mine.length === 1) update({ rubric_id: mine[0].test_id, view: null });
        else if (mine.length > 0) update({ rubric_id: null, view: "all" });
        else setNoDefaultFor(batchKey);
      })
      .catch(() => {
        if (!cancelled) setNoDefaultFor(batchKey);
      });
    return () => {
      cancelled = true;
    };
  }, [resolving, params.batchId, batchKey, update]);

  const { cohort, error, scopeGone, updatedLabel, switching, refreshing, refresh, announcement, pollSeconds } = useCohort(
    resolving ? null : { batch_id: params.batchId, branch_id: branchId, test_id: needsDefault || params.view === "all" ? null : params.rubricId },
  );

  const openKey = useCallback(() => {
    setAboutOpen(true);
    setFocusKey((k) => k + 1);
  }, []);
  const pickTest = useCallback(() => {
    if (window.matchMedia("(max-width: 700px)").matches) {
      document.getElementById("cohort-scope-trigger")?.click();
      return;
    }
    const select = testRef.current?.isConnected ? testRef.current : document.querySelector<HTMLSelectElement>("[data-cohort-paper]");
    select?.focus();
    select?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, []);
  const toLatest = useCallback(() => update({ rubric_id: null, view: null }), [update]);
  const toAllBatches = useCallback(() => update({ batch_id: null, rubric_id: null, view: "all" }), [update]);

  if (!cohort) {
    return <div className="space-y-3">
      {user?.role === "faculty" ? <TodayRow batchId={params.batchId} /> : null}
      {scopeGone ? <ScopeGone kind={scopeGone} onLatest={toLatest} onAllBatches={toAllBatches} /> : error && !resolving ? <CohortErrorCard title={pageTitle} message={error} onRetry={() => void refresh()} retrying={refreshing} /> : <CohortSkeleton />}
    </div>;
  }

  const scope = cohort.scope ?? null;
  const n = scope?.students ?? 0;
  // Old data stays on screen (dimmed) while a new scope loads or a new batch's latest test is found.
  const busy = (switching && !scopeGone) || resolving;
  const noSheets = scope !== null && n === 0 && (cohort.sittings ?? []).length === 0;
  const chapterCount = (cohort.chapters ?? []).filter((c) => !c.subject_level).length;
  const items = scope?.mode === "sitting" ? cohort.item_analysis ?? null : null;
  const tabs: TabDef[] = [
    { id: "overview", label: "Overview" },
    { id: "chapters", label: "Chapters", count: chapterCount },
    { id: "questions", label: "Questions", count: items?.length ?? null },
    { id: "behaviour", label: "Behaviour" },
    { id: "progress", label: "Progress" },
  ];

  let panel = null;
  if (params.tab === "overview") {
    panel = <CohortOverview cohort={cohort} href={href} onReveal={onReveal} onOpenKey={openKey} />;
  } else if (params.tab === "chapters") {
    panel = <ChaptersTab cohort={cohort} />;
  } else if (params.tab === "questions") {
    panel = <QuestionsTab cohort={cohort} params={params} update={update} onOpenKey={openKey} onPickTest={pickTest} />;
  } else if (params.tab === "behaviour") {
    panel = <BehaviourTab cohort={cohort} />;
  } else {
    panel = <ProgressTab cohort={cohort} />;
  }

  return (
    <div className="min-w-0 space-y-3 [&_button]:min-h-11 max-[700px]:[&_a]:inline-flex max-[700px]:[&_a]:min-h-11 max-[700px]:[&_a]:items-center min-[701px]:[&_button]:min-h-0" aria-busy={busy || refreshing}>
      <CohortHeader
        title={pageTitle}
        cohort={cohort}
        updatedLabel={updatedLabel}
        pollSeconds={pollSeconds}
        refreshing={refreshing}
        onRefresh={() => void refresh()}
        announcement={announcement}
        onOpenAbout={() => setAboutOpen(true)}
        paused={Boolean(error) && !scopeGone}
        controls={
          <ScopeBar
            cohort={cohort}
            params={params}
            update={update}
            switching={busy}
            testRef={testRef}
            onExamSaved={refresh}
            onRefresh={() => void refresh()}
            refreshing={refreshing}
            refreshHint={
              error && !scopeGone
                ? `Refresh failed${updatedLabel ? `; showing data from ${updatedLabel}` : ""}. Retrying on its own.`
                : `${updatedLabel ? `Last change ${updatedLabel}. ` : ""}Checks for new results every ${pollSeconds} s.`
            }
            onWhatsApp={() =>
              setWhatsApp({
                ids: (cohort.students_view ?? []).map((r) => r.submission_id),
                names: new Map((cohort.students_view ?? []).map((r) => [r.submission_id, r.student_name])),
              })
            }
          />
        }
      />
      {user?.role === "faculty" ? <TodayRow batchId={params.batchId} refreshKey={updatedLabel}
        scopeLabel={`Tests and sheets for ${scope?.batch_name ?? "all batches"}`}
      /> : null}
      {error && !scopeGone ? <StaleBanner message={error} updatedLabel={updatedLabel} /> : null}
      <ScopeNotes cohort={cohort} testRef={testRef} onOpenKey={openKey} />

      {scopeGone ? (
        <ScopeGone kind={scopeGone} onLatest={toLatest} onAllBatches={toAllBatches} />
      ) : (
        <div className={cn("min-w-0 max-w-full space-y-4 transition-opacity duration-150", busy && "pointer-events-none opacity-60")}>
          <ActionStrip cohort={cohort} />

          {!scope ? (
            <LegacyCohort cohort={cohort} />
          ) : noSheets ? (
            <CohortEmpty reading={cohort.processing ?? 0} />
          ) : n === 0 ? (
            <Panel icon={ClipboardList} title={`No graded sheets for ${scope.test_name ?? "this test"}${scope.batch_name ? ` in ${scope.batch_name}` : ""}`}>
              <EmptyState
                title="Sheets held for your check, still being read or not readable are not counted."
                body="Pick another test, or open the latest one."
                action={
                  <button type="button" onClick={toLatest} className={btn.secondary}>
                    Open the latest test
                  </button>
                }
              />
            </Panel>
          ) : (
            <>
              <HeadlineTiles cohort={cohort} href={href} onReveal={onReveal} />
              <CohortTabs tabs={tabs} selected={params.tab} onSelect={(tab: CohortTab) => update({ tab })} reveal={reveal}>
                {panel}
              </CohortTabs>
            </>
          )}

          <AboutData
            cohort={cohort}
            open={aboutOpen}
            onToggle={setAboutOpen}
            focusKey={focusKey}
            onRerunQueued={refresh}
            onToast={setToast}
          />
        </div>
      )}

      <WhatsAppDialog
        open={whatsApp !== null}
        onClose={() => setWhatsApp(null)}
        submissionIds={whatsApp?.ids ?? []}
        names={whatsApp?.names ?? new Map()}
        whatsappMode={health?.whatsapp_mode ?? null}
      />
      <Toast toast={toast} onClose={closeToast} />
    </div>
  );
}

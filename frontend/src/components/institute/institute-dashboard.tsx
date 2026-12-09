"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";
import {
  CalendarClock,
  ChartColumn,
  CircleCheck,
  ClipboardCheck,
  ClipboardList,
  FileUp,
  Gauge,
  HandHeart,
  ListTodo,
  Route,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useHealth } from "@/components/app-shell";
import { useSession } from "@/components/shell/session-context";
import { BandSkeleton, Button, KpiBand, LinkButton, Notice, PageHeader, Panel, tab, type KpiItem } from "@/components/ui";
import { formatDay, hasAnswersToConfirm, needsTeacher, sheetCount } from "@/components/workspace/format";
import { useSubmissions } from "@/components/workspace/use-submissions";
import { getFilters, getInterventionEffectiveness, getStudentRoster } from "@/lib/api";
import { plural } from "@/lib/format";
import { getTests } from "@/lib/tests-api";
import type { InterventionEffectiveness, StudentRoster, Submission } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { ActOnFirst } from "./act-on-first";
import { AssessmentOperations } from "./assessment-operations";
import { BatchesPanel } from "./batches-panel";
import {
  ClassTrend,
  CommonErrors,
  cohortHref,
  loadClassData,
  ReteachMatrix,
  TopicAccuracy,
  type ClassData,
  type ClassState,
} from "./class-panels";
import { DAY_MS, greetingFor, greetingName, pctWhole, shortDay, signedPts, timeOf } from "./format";
import { RecentResults, sittingsOf, type Sitting } from "./recent-results";
import { SheetsToCheck } from "./sheets-to-check";
import { TestsDue, upcomingAssignments, type DueTest } from "./tests-due";

const noSubscribe = () => () => {};

/** "Good afternoon" from the viewer's clock; null on the server, so the first paint never mismatches. */
function useGreeting(): string | null {
  return useSyncExternalStore(
    noSubscribe,
    () => greetingFor(new Date().getHours()),
    () => null,
  );
}

/** Workflow counts and the latest class score; unloaded figures stay unknown. */
function ClassBand({
  institution,
  cls,
  submissions,
  submissionsError,
  now,
  due,
  roster,
  interventions,
  sittings,
}: {
  institution: string;
  cls: ClassState;
  submissions: Submission[] | null;
  submissionsError: string | null;
  now: number | null;
  /** Upcoming assignments; null while the saved tests are not loaded. */
  due: DueTest[] | null;
  roster: StudentRoster | null;
  interventions: InterventionEffectiveness | null;
  sittings: Sitting[] | null;
}) {
  const staff = useStaffRoutes();
  if ((!submissions && !submissionsError) || (!cls.data && !cls.error)) return <BandSkeleton label="Loading the institute dashboard summary" />;

  const data: ClassData | null = cls.data;
  const cohort = data?.cohort ?? null;
  const pick = data?.pick ?? null;
  const headline = cohort?.headline ?? null;
  const scoreSitting = pick ? sittings?.find((sitting) => sitting.batchId === pick.batch_id &&
    (sitting.rubricId === pick.test_id || sitting.rubricId === pick.latest_rubric_id || pick.rubric_ids.includes(sitting.rubricId))) : null;

  const held = submissions ? submissions.filter(needsTeacher).length : null;
  const toConfirm = submissions ? submissions.filter(hasAnswersToConfirm).length : 0;
  const graded = submissions?.filter((s) => s.status === "COMPLETED") ?? [];
  const thisWeek = now === null ? null : graded.filter((s) => now - timeOf(s.completed_at ?? s.updated_at) < 7 * DAY_MS).length;
  const batches = submissions ? new Set(submissions.map((s) => s.batch_id)).size : 0;
  const newest = submissions
    ?.map((s) => s.created_at)
    .sort()
    .at(-1);

  const average = scoreSitting?.averagePct ?? null;
  const sameScope = scoreSitting && scoreSitting.students === cohort?.scope?.students && headline?.average_pct != null &&
    average !== null && Math.abs(average - headline.average_pct) < 0.001;
  const delta = sameScope ? headline?.delta_pts ?? null : null;
  const averageChange: KpiItem["change"] =
    delta !== null && delta !== undefined
      ? { text: `${signedPts(delta)} vs last test`, tone: delta >= 0.5 ? "ok" : delta <= -0.5 ? "bad" : "neutral" }
      : sameScope && headline?.median_pct != null && average !== null && Math.round(headline.median_pct) !== Math.round(average)
        ? { text: `Median ${pctWhole(headline.median_pct)}` }
        : undefined;

  const items: KpiItem[] = [
    {
      label: "Roster in scope",
      icon: Users,
      value: roster?.summary.students ?? "—",
      caption: "All batches",
      href: staff.students(),
    },
    {
      label: "Needs review",
      icon: ClipboardCheck,
      value: held ?? "—",
      change:
        held === null
          ? undefined
          : held === 0
            ? { text: "Nothing held", tone: "ok" }
            : {
                text: toConfirm === held ? "Answers to confirm" : toConfirm ? "Held and to confirm" : "Held before grading",
                tone: "warn",
              },
      href: "#sheets-to-check",
    },
    {
      label: "Released reports",
      icon: CircleCheck,
      value: submissions ? submissions.filter((s) => s.release_status === "RELEASED").length : "—",
      caption: "Released by faculty",
      href: "#assessment-operations",
    },
    {
      label: "Tests due",
      icon: CalendarClock,
      value: due ? due.length : "—",
      change: due
        ? due.length
          ? { text: <span className="whitespace-nowrap">Next: {shortDay(due[0].dueDate)}</span>, tone: due[0].days <= 1 ? "warn" : "neutral" }
          : { text: "None assigned" }
        : undefined,
      href: "#tests-due",
    },
    {
      label: "Observed score",
      icon: Gauge,
      value: average === null ? "—" : Math.round(average),
      unit: average === null ? undefined : "%",
      caption: (
        <>
          {pick ? <span className="line-clamp-2" title={pick.short_name || pick.test_name}>{pick.short_name || pick.test_name}</span> : "No class test yet"}
          {averageChange ? (
            <span className={`mt-0.5 block ${averageChange.tone === "ok" ? "text-success" : averageChange.tone === "bad" ? "text-danger" : "text-fg-muted"}`}>
              {averageChange.text}
            </span>
          ) : null}
          {!averageChange && scoreSitting ? <span className="mt-0.5 block whitespace-nowrap">{plural(scoreSitting.students, "graded sheet")}</span> : null}
        </>
      ),
      captionTone: "neutral",
      change: averageChange,
      href: "#class-trend",
    },
    {
      label: "Intervention backlog",
      icon: ListTodo,
      value: interventions?.pending ?? "—",
      caption: "Awaiting a later test",
      href: `${staff.students()}?tab=topics`,
    },
  ];

  const basis = submissions
    ? [
        submissions.length
          ? `${sheetCount(submissions.length)} uploaded across ${batches === 1 ? "1 batch" : `${batches} batches`}`
          : "No answer sheets uploaded yet",
        thisWeek !== null && submissions.length ? `${thisWeek} graded in the last 7 days` : null,
        newest ? `latest upload ${formatDay(newest)}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  return (
    <KpiBand
      label="Institute dashboard summary"
      intro={{
        title: "Class summary",
        description: "Scoped institute workflow",
        note: <>
          {institution}
          {pick ? <> · <span className="whitespace-nowrap tabular-nums">{shortDay(pick.date)}</span></> : null}
          {cohort?.is_demo ? " · Demo data" : null}
        </>,
      }}
      items={items}
      basis={basis}
    />
  );
}

/** Links to the class views, styled as the demo's tab grid (navigation, not ARIA tabs). */
function ViewLinks({ pick }: { pick: ClassData["pick"] }) {
  const staff = useStaffRoutes();
  const views: { label: string; icon: LucideIcon; href: string }[] = [
    { label: "Assessment planning", icon: ClipboardList, href: staff.tests },
    { label: "Intake & review", icon: FileUp, href: staff.intake() },
    { label: "Cohort intelligence", icon: ChartColumn, href: cohortHref(staff, pick, "chapters") },
    { label: "Interventions & retests", icon: HandHeart, href: `${staff.students()}?tab=topics` },
    { label: "Students", icon: Users, href: staff.students() },
    { label: "Progress", icon: TrendingUp, href: cohortHref(staff, pick, "progress") },
  ];
  return (
    <Panel title="Next operational step" icon={Route} className="print:hidden">
      <nav aria-label="Next operational step">
        <ul className="flex flex-wrap gap-2.5">
          {views.map((v) => (
            <li key={v.label} className="flex min-w-0 flex-[1_1_auto]">
              <Link href={v.href} className={`${tab} w-full max-[700px]:min-h-11`}>
                <v.icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
                <span className="whitespace-nowrap">{v.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Notice className="mt-3">
        The cohort excludes students&apos; own practice attempts. Absence and missing evidence do not count as zero performance.
      </Notice>
    </Panel>
  );
}

/** Panel rows: three across from 1101 px, two from 701 px (the third then spans the row), one on phones. */
const ROW =
  "grid min-w-0 gap-3 min-[701px]:grid-cols-2 min-[1101px]:grid-cols-[minmax(0,0.94fr)_minmax(0,1.26fr)_minmax(0,0.9fr)] [&>*:nth-child(3)]:min-[701px]:max-[1100px]:col-span-2";

/**
 * The faculty dashboard (/institute) in the demo layout: the greeting, the class summary band, links
 * to the class views, then two rows of panels (sheets to check, topic accuracy, the re-teach matrix;
 * common errors, the class trend, recent results) beside a side column (students to act on first,
 * tests due, batches). Every figure comes from the API; empty and failed loads say so.
 */
export function InstituteDashboard() {
  const staff = useStaffRoutes();
  const user = useSession();
  const greeting = useGreeting();
  const { batches, error: healthError } = useHealth();
  const queue = useSubmissions();
  const filters = useAsync(getFilters);
  const tests = useAsync(getTests);
  const rosterFetcher = useCallback(() => getStudentRoster(), []);
  const roster = useAsync(rosterFetcher);
  const interventionFetcher = useCallback(() => getInterventionEffectiveness({}), []);
  const interventions = useAsync(interventionFetcher);
  const cls = useAsync(loadClassData);
  const classState: ClassState = { data: cls.data, error: cls.error, loading: cls.loading, onRetry: () => void cls.reload() };

  const now = queue.fetchedAt;
  const due = tests.data && now !== null ? upcomingAssignments(tests.data, now) : null;
  const sittings = queue.submissions ? sittingsOf(queue.submissions, batches ?? filters.data?.batches ?? null, filters.data?.tests ?? null) : null;
  const name = greetingName(user.name);
  const hello = greeting ?? "Welcome";

  return (
    <div className="space-y-3.5">
      <PageHeader
        title={user.role === "admin" ? "Faculty dashboard" : "Institute dashboard"}
        description={`${name ? `${hello}, ${name}` : hello} · Assess cohort → Identify gaps → Assign intervention → Retest → Review`}
        primary={
          <LinkButton href={staff.intake()} variant="primary" icon={<FileUp />}>
            Grade answer sheets
          </LinkButton>
        }
      />
      <ClassBand
        institution={user.institutionLabel}
        cls={classState}
        submissions={queue.submissions}
        submissionsError={queue.error}
        now={now}
        due={due}
        roster={roster.data}
        interventions={interventions.data}
        sittings={sittings}
      />
      {interventions.error ? (
        <Notice
          tone="warn"
          action={<Button variant="quiet" onClick={() => void interventions.reload()} disabled={interventions.loading}>Try again</Button>}
        >
          {interventions.data ? "Intervention backlog shows the last loaded count." : "Intervention backlog could not be loaded."}
        </Notice>
      ) : null}
      <ViewLinks pick={cls.data?.pick ?? null} />

      <div className="grid gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,16.7%)] min-[1101px]:items-start">
        <div className="grid min-w-0 gap-3">
          <div className={ROW}>
            <SheetsToCheck submissions={queue.submissions} error={queue.error} onRetry={() => void queue.refresh()} />
            <TopicAccuracy state={classState} />
            <ReteachMatrix state={classState} />
          </div>
          <div className={ROW}>
            <CommonErrors state={classState} />
            <ClassTrend state={classState} />
            <RecentResults sittings={sittings} unavailable={!!queue.error} />
          </div>
          <div className="grid min-w-0 gap-3 min-[701px]:grid-cols-2">
            <TestsDue tests={tests.data} error={tests.error} loading={tests.loading} now={now} onRetry={() => void tests.reload()} />
            <BatchesPanel
              batches={batches ?? filters.data?.batches ?? null}
              submissions={queue.submissions}
              unavailable={!!queue.error || (!!healthError && !!filters.error)}
            />
          </div>
        </div>
        <aside aria-label="Next steps" className="grid min-w-0 self-start content-start gap-3 min-[701px]:max-[1100px]:grid-cols-2 min-[1101px]:sticky min-[1101px]:top-4">
          <AssessmentOperations submissions={queue.submissions} error={queue.error} onRetry={() => void queue.refresh()} />
          <ActOnFirst roster={roster.data} error={roster.error} loading={roster.loading} onRetry={() => void roster.reload()} />
        </aside>
      </div>
    </div>
  );
}

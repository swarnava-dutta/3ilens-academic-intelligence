"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ClipboardList, TriangleAlert, Target, Users, CircleHelp } from "lucide-react";
import { btn, EmptyState, link, nameLink, Notice, Panel, Tag, tapTarget, td, th, tr } from "@/components/ui";
import { clampPct, pct1, plural } from "@/lib/format";
import type { Cohort, CohortChapter, CohortItem, CohortStudentRow, Urgency } from "@/lib/types";
import { cn } from "@/lib/utils";
import { nOf, reportHref, RETEACH_LINE, changeText, signed1, subjectFill } from "./format";
import type { CohortTab, ParamPatch } from "./url";

/** Rows in the focal list before "View all". */
const MAX_ROWS = 5;

/** Students & interventions in this cohort's scope: its batch, its paper when one is picked, its branch. */
function useStudentsHref(cohort: Cohort, tab?: "topics"): string {
  const staff = useStaffRoutes();
  const branch = useSearchParams().get("branch_id");
  const q = new URLSearchParams(tab ? { tab } : undefined);
  if (cohort.scope?.batch_id != null) q.set("batch_id", String(cohort.scope.batch_id));
  if (cohort.scope?.mode === "sitting" && cohort.scope.test_id != null) q.set("rubric_id", String(cohort.scope.test_id));
  if (branch) q.set("branch_id", branch);
  return q.size ? `${staff.students()}?${q}` : staff.students();
}

/** The cohort page's Chapters tab in this scope: the one home of the full chapter table. */
function useChapterTableHref(cohort: Cohort): string {
  const staff = useStaffRoutes();
  const branch = useSearchParams().get("branch_id");
  const sitting = cohort.scope?.mode === "sitting";
  const href = staff.cohort({ batch_id: cohort.scope?.batch_id, rubric_id: sitting ? cohort.scope?.test_id : null, tab: "chapters" });
  return branch ? `${href}&branch_id=${encodeURIComponent(branch)}` : href;
}

/** A panel's action: a quiet link that opens a tab below and scrolls it into view. */
export function RevealLink({
  href,
  tab,
  onReveal,
  className,
  children,
}: {
  href: string;
  tab: CohortTab;
  onReveal: (tab: CohortTab) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} scroll={false} onClick={() => onReveal(tab)} className={cn(link, tapTarget, className)}>
      {children}
    </Link>
  );
}

/**
 * Chapter mean as a 6 px bar in the subject's colour, with a tick at the 60% re-teach line and the
 * value beside it. Without a subject the bar is the context grey.
 */
export function MeanBar({ mean, label, subject }: { mean: number; label?: string; subject?: string | null }) {
  return (
    <span className="flex items-center gap-2">
      <span
        role="img"
        aria-label={label ?? `Class mean ${pct1(mean)}`}
        className="relative h-1.5 min-w-16 flex-1 rounded-tag bg-line-soft"
      >
        <span
          className={cn("block h-full rounded-tag", subject === undefined ? "bg-series-context" : subjectFill(subject))}
          style={{ width: `${clampPct(mean)}%` }}
        />
        <span className="absolute -top-1 -bottom-1 w-px bg-fg-muted" style={{ left: `${RETEACH_LINE}%` }} aria-hidden />
      </span>
      <span className="w-12 shrink-0 whitespace-nowrap text-right text-dense tabular-nums text-heading">{pct1(mean)}</span>
    </span>
  );
}

function reasonText(row: CohortStudentRow): string {
  if (row.short_reason === "below_55") return "Below 55%";
  if (row.short_reason === "below_70") return "Below 70%";
  if (row.short_reason === "low_chapters") return `${row.low_chapters} chapters below 40%`;
  return "";
}

const STATE_FILL: Record<Urgency, string> = {
  at_risk: "bg-bad-600",
  needs_attention: "bg-warn-500",
  on_track: "bg-ok-600",
};

/** Score as a short state-coloured bar with the value beside it. */
function ScoreCell({ row }: { row: CohortStudentRow }) {
  return (
    <span className="flex items-center justify-end gap-2">
      <span aria-hidden className="hidden h-1.5 w-16 rounded-tag bg-line-soft md:block">
        <span className={cn("block h-full rounded-tag", STATE_FILL[row.urgency])} style={{ width: `${clampPct(row.pct)}%` }} />
      </span>
      <span className="w-12 text-right font-medium tabular-nums text-heading">{pct1(row.pct)}</span>
    </span>
  );
}

/** Change since the student's previous test, in visible words (no colour-only meaning). */
function ChangeText({ row }: { row: CohortStudentRow }) {
  if (row.change_pts === null) {
    return <span className="text-fg-muted">{row.prev_pct === null ? "first test" : "not comparable"}</span>;
  }
  const v = row.change_pts;
  return (
    <span className={cn("tabular-nums", changeText(v))}>
      {signed1(v)}
      <span className="sr-only"> points</span>
    </span>
  );
}

interface Group {
  key: string;
  title: string;
  rows: CohortStudentRow[];
}

/**
 * The focal module: the students who need the teacher, at risk first (lowest score first), then
 * those who need attention, then anyone who dropped 10 or more points since their last test. Each
 * row says why, the weakest chapter and the change; a column every row shares is dropped.
 */
export function StudentsCard({ cohort, className }: { cohort: Cohort; className?: string }) {
  const staff = useStaffRoutes();
  const studentsHref = useStudentsHref(cohort);
  const rows = cohort.students_view ?? [];
  const sitting = cohort.scope?.mode === "sitting";
  const classPrev = sitting ? cohort.previous?.short_name ?? null : null;
  const byPct = (a: CohortStudentRow, b: CohortStudentRow) => a.pct - b.pct || a.student_name.localeCompare(b.student_name);
  const atRisk = rows.filter((r) => r.urgency === "at_risk").sort(byPct);
  const attention = rows.filter((r) => r.urgency === "needs_attention").sort(byPct);
  const shownRisk = atRisk.slice(0, MAX_ROWS);
  const shownAttention = attention.slice(0, Math.max(0, MAX_ROWS - shownRisk.length));
  const listed = new Set([...shownRisk, ...shownAttention].map((r) => r.submission_id));
  const watch = rows
    .filter((r) => r.urgency !== "at_risk" && !listed.has(r.submission_id) && r.change_pts !== null && r.change_pts <= -10)
    .sort((a, b) => (a.change_pts ?? 0) - (b.change_pts ?? 0))
    .slice(0, Math.max(0, MAX_ROWS - listed.size));
  const groups: Group[] = [
    { key: "at_risk", title: "At risk", rows: shownRisk },
    { key: "needs_attention", title: "Needs attention", rows: shownAttention },
    { key: "watch", title: `Dropped 10 or more points${classPrev ? ` since ${classPrev}` : ""}`, rows: watch },
  ].filter((g) => g.rows.length > 0);
  const shown = groups.flatMap((g) => g.rows);
  const more = atRisk.length + attention.length - shownRisk.length - shownAttention.length;
  const fresh = cohort.previous?.newly_at_risk ?? atRisk.filter((r) => r.newly_at_risk).length;
  const scopeWord = sitting ? "on this test" : "in this view";

  const anyChange = shown.some((r) => r.change_pts !== null);
  const released = shown.filter((r) => r.release_status === "RELEASED").length;
  const mixedRelease = released > 0 && released < shown.length;
  const anyWeakest = shown.some((r) => r.weakest_topic);
  const changeHead = classPrev ? `vs ${classPrev}` : "Since last test";

  const counts = cohort.urgency_counts;
  const bands = ([[counts.at_risk, "at risk"], [counts.needs_attention, "need attention"], [counts.on_track, "on track"]] as const)
    .filter(([count]) => count > 0)
    .map(([count, word]) => `${count} ${word}`)
    .join(" · ");
  const order = shown.length
    ? [
        atRisk.length ? "At risk first, lowest score first" : "Nobody is at risk; these need attention",
        classPrev && fresh ? `${fresh} newly at risk since ${classPrev}` : "",
        shown.length && released === shown.length ? "all of their reports are released" : "",
      ]
        .filter(Boolean)
        .join("; ") + "."
    : "";
  const description = [bands, order].filter(Boolean).join(". ") || undefined;

  return (
    <Panel icon={Users}
      id="need-you"
      className={cn("scroll-mt-4", className)}
      title="Students to support"
      description={description}
      flush={shown.length > 0}
      bodyClassName="@container max-w-full overflow-x-auto"
      action={
        rows.length ? (
          <Link href={studentsHref} className={cn(link, tapTarget)}>
            {rows.length === 1 ? "Open the student list" : more > 0 ? `View all ${rows.length} (${more} more need you)` : `View all ${rows.length} students`}
          </Link>
        ) : null
      }
    >
      {shown.length === 0 ? (
        <EmptyState
          title={`No student is at risk or needs attention ${scopeWord}.`}
          body="Every student scored 70% or more with fewer than two chapters below 40%."
        />
      ) : (
        <>
          {/* Wide panels: a table with group rows. */}
          <table className="hidden w-full border-collapse @xl:table">
            <caption className="sr-only">Students who need you, grouped by urgency</caption>
            <thead>
              <tr>
                <th scope="col" className={th}>
                  Student
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Score
                </th>
                {anyChange ? (
                  <th scope="col" className={cn(th, "text-right")}>
                    {changeHead}
                  </th>
                ) : null}
                <th scope="col" className={th}>
                  {anyWeakest ? "Why, and the weakest chapter" : "Why"}
                </th>
                {mixedRelease ? (
                  <th scope="col" className={th}>
                    Report
                  </th>
                ) : null}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.key}>
                {groups.length > 1 || g.key !== "at_risk" ? (
                  <tr className="border-b border-line-soft">
                    <th scope="rowgroup" colSpan={6} className="bg-surface px-3 pt-3 pb-1 text-left text-xs font-medium text-fg-muted">
                      <Tag tone={g.key === "at_risk" ? "bad" : "warn"}>{g.title}</Tag>
                    </th>
                  </tr>
                ) : null}
                {g.rows.map((r) => (
                  <tr key={r.submission_id} className={tr}>
                    <th scope="row" className={cn(td, "text-left font-normal")}>
                      <Link href={reportHref(staff, r.submission_id)} className={cn(nameLink, "line-clamp-2 max-w-48 break-words")} title={r.student_name}>
                        {r.student_name}
                      </Link>
                    </th>
                    <td className={cn(td, "text-right")}>
                      <ScoreCell row={r} />
                    </td>
                    {anyChange ? (
                      <td className={cn(td, "text-right whitespace-nowrap")}>
                        <ChangeText row={r} />
                      </td>
                    ) : null}
                    <td className={cn(td, "min-w-40 text-fg")}>
                      {r.newly_at_risk && r.urgency === "at_risk" && r.prev_pct !== null ? (
                        <span className="font-medium text-heading">Newly at risk. </span>
                      ) : null}
                      {reasonText(r)}
                      {r.weakest_topic ? (
                        <span className="line-clamp-2 max-w-72 text-xs text-fg-muted" title={r.weakest_topic}>
                          Weakest: {r.weakest_topic}
                        </span>
                      ) : null}
                    </td>
                    {mixedRelease ? (
                      <td className={cn(td, "whitespace-nowrap")}>
                        {r.release_status === "RELEASED" ? (
                          <Tag tone="ok">Released</Tag>
                        ) : (
                          <Link href={reportHref(staff, r.submission_id, "#release-gate")} className={link}>
                            Review<span className="sr-only"> and release {r.student_name}&apos;s report</span>
                          </Link>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>

          {/* Narrow panels: stacked details for each student. */}
          <div className="@xl:hidden">
            {groups.map((g) => (
              <section key={g.key} aria-label={g.title} className="border-t border-line-soft first:border-t-0">
                {groups.length > 1 || g.key !== "at_risk" ? (
                  <h3 className="px-4 pt-3 text-xs font-medium text-fg-muted">{g.title}</h3>
                ) : null}
                <ul className="divide-y divide-line-soft">
                  {g.rows.map((r) => (
                    <li key={r.submission_id} className="px-4 py-2.5">
                      <p className="flex items-baseline gap-3">
                        <Link href={reportHref(staff, r.submission_id)} className={cn(nameLink, tapTarget, "min-w-0 flex-1 text-sm")} title={r.student_name}>
                          <span className="line-clamp-2 min-w-0 break-words text-balance">{r.student_name}</span>
                        </Link>
                        <span className="shrink-0 whitespace-nowrap text-sm font-medium tabular-nums text-heading">{pct1(r.pct)}</span>
                      </p>
                      <p className="mt-0.5 text-xs"><ChangeText row={r} />{r.change_pts !== null ? ` pts ${classPrev ? `since ${classPrev}` : "since last test"}` : null}</p>
                      <p className="mt-0.5 text-xs text-fg-muted">
                        {[
                          r.newly_at_risk && r.urgency === "at_risk" && r.prev_pct !== null ? "Newly at risk" : "",
                          reasonText(r),
                        ]
                          .filter(Boolean)
                          .map((part, i) => (i ? part.charAt(0).toLowerCase() + part.slice(1) : part))
                          .join(", ")}
                      </p>
                      {r.weakest_topic ? <p className="mt-0.5 line-clamp-2 break-words text-xs text-fg-muted" title={r.weakest_topic}>Weakest: {r.weakest_topic}</p> : null}
                      {mixedRelease ? (
                        <div className="mt-1 text-xs">
                          {r.release_status === "RELEASED" ? <Tag tone="ok">Released</Tag> : (
                            <Link href={reportHref(staff, r.submission_id, "#release-gate")} className={cn(link, tapTarget, "whitespace-nowrap")}>
                              Review<span className="sr-only"> and release {r.student_name}&apos;s report</span>
                            </Link>
                          )}
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}

/** "Hardest: Q16, 5 of 12 right" (MCQ) or "Hardest: Q3, 41% of the marks, 0 of 12 full marks";
 * a one-question chapter names its question ("Q3, 41% of the marks ..."). */
function hardestLine(c: CohortChapter): string {
  const h = c.hardest_question;
  if (!h) return plural(c.questions, "question");
  const lead = c.questions < 2 ? `Q${h.question}` : `Hardest: Q${h.question}`;
  if (h.type && h.type !== "mcq" && typeof h.p === "number") {
    return `${lead}, ${Math.round(h.p * 100)}% of the marks, ${h.correct} of ${h.n} full marks`;
  }
  return `${lead}, ${h.correct} of ${h.n} right`;
}

/** One chapter: name, subject and how many are below the line (actions on the right), its bar, its
 * hardest question, then the students below the line when the page passes them. */
function ChapterRow({
  c,
  hint,
  action,
  bar = true,
  rank,
  details,
}: {
  c: CohortChapter;
  hint?: boolean;
  action?: ReactNode;
  /** False when every listed chapter has the same mean: the panel says it once instead of empty bars. */
  bar?: boolean;
  rank?: number;
  details?: ReactNode;
}) {
  return (
    <li className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 py-2.5">
      {rank !== undefined ? <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-plan-rank text-xs font-bold text-plan-rank-foreground" aria-label={`Priority ${rank}`}>{rank}</span> : null}
      <div className="col-start-2 flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-48">
          <p className="line-clamp-2 break-words text-balance text-sm font-semibold text-heading" title={c.topic}>
            {c.topic}
          </p>
          <p className="mt-0.5 text-xs tabular-nums text-fg-muted">
            {c.subject ? <>{c.subject} · </> : null}
            <span className="whitespace-nowrap">{plural(c.questions, "question")}</span>,{" "}
            <span className="whitespace-nowrap"><span className="font-medium text-heading">{c.below_60}</span> of {c.students} below {RETEACH_LINE}%</span>
          </p>
        </div>
        {action ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{action}</div> : null}
      </div>
      {bar ? (
        <div className="col-start-2 mt-1.5 min-w-0">
          <MeanBar
            mean={c.mean}
            subject={c.subject}
            label={`${c.topic}: class mean ${pct1(c.mean)}, re-teach line ${RETEACH_LINE}%`}
          />
        </div>
      ) : null}
      {c.hardest_question || hint ? (
        <p className="col-start-2 mt-1 text-xs tabular-nums text-fg-muted">
          {hint ? "A hint (1 question). " : ""}
          {c.hardest_question ? hardestLine(c) : ""}
        </p>
      ) : null}
      {details ? <div className="col-start-2 mt-1">{details}</div> : null}
    </li>
  );
}

/**
 * The top chapters to re-teach (backend rank: most students below 60%, then NEET weight). The
 * Dashboard shows the top 3 and links to the working view (`expanded`, on Students & interventions),
 * the one place to log an intervention or assign a retest.
 */
export function ReteachCard({
  cohort,
  onLog,
  className,
  expanded = false,
  details,
  actions,
}: {
  cohort: Cohort;
  onLog?: (chapter: CohortChapter) => void;
  className?: string;
  expanded?: boolean;
  /** Under each chapter (the working view): its students below the line. */
  details?: (chapter: CohortChapter) => ReactNode;
  /** After "Log intervention" (the working view): the chapter's intervention status and retest. */
  actions?: (chapter: CohortChapter) => ReactNode;
}) {
  const chapterHref = useStudentsHref(cohort, "topics");
  const tableHref = useChapterTableHref(cohort);
  const [showAll, setShowAll] = useState(false);
  const chapters = cohort.chapters ?? [];
  const chapterCount = chapters.filter((c) => !c.subject_level).length;
  const ranked = chapters
    .filter((c) => !c.subject_level && c.reteach_rank !== null)
    .sort((a, b) => (a.reteach_rank ?? 0) - (b.reteach_rank ?? 0));
  const canLog = expanded && onLog !== undefined && cohort.scope?.batch_id != null;
  const top = expanded ? MAX_ROWS : 3;
  const logAction = (c: CohortChapter, needsBelow = true) => canLog && (!needsBelow || c.below_60 > 0) ? <>
    <button type="button" onClick={() => onLog?.(c)} className={cn(btn.quiet, "h-auto min-h-11 whitespace-nowrap px-0 py-2 text-left sm:min-h-9")}>
      <ClipboardList className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
      Log intervention
    </button>
    {actions?.(c)}
  </> : undefined;
  // "View all" (the working view) adds the other chapters below the line; the full chapter table lives on the cohort page.
  const ordered = [...ranked, ...chapters.filter((c) => !c.subject_level && c.reteach_rank === null && c.below_60 > 0)];
  const shownRanked = expanded && showAll ? ordered : ranked.slice(0, top);
  const allHints = shownRanked.length > 0 && shownRanked.every((c) => c.hint);
  // Most students below the line first, chapters with 2+ questions before one-question ones.
  const lowest = chapters
    .filter((c) => !c.subject_level && c.below_60 > 0)
    .sort(
      (a, b) =>
        b.below_60 - a.below_60 ||
        Number(b.questions >= 2) - Number(a.questions >= 2) ||
        a.mean - b.mean ||
        // Same tie-break as Students and the report: most questions first, then by name.
        b.questions - a.questions ||
        a.topic.localeCompare(b.topic),
    )
    .slice(0, expanded && showAll ? undefined : top);
  const sameMean = (list: CohortChapter[]) => list.length > 1 && list.every((c) => Math.round(c.mean) === Math.round(list[0].mean));
  const n = cohort.scope?.students ?? 0;
  const few = n < 3;
  const belowLine = chapters.filter((c) => !c.subject_level && c.below_60 > 0).length;

  // The first view lists the ranked chapters (else the lowest ones) up to `top`; "View all" adds the rest below the line.
  const more = (ranked.length > 0 || !few) && belowLine > Math.min(ranked.length || belowLine, top);

  let description: ReactNode;
  let body: ReactNode;
  if (ranked.length) {
    description = `Class re-teach · Most students below ${RETEACH_LINE}% first`;
    body = (
      <>
        {allHints ? (
          <Notice tone="warn" className="mb-2">
            Short paper: each chapter rests on one question, so treat these as hints.
          </Notice>
        ) : null}
        <ol className="divide-y divide-line-soft">
          {shownRanked.map((c) => (
            <ChapterRow
              key={c.topic}
              c={c}
              bar={!sameMean(shownRanked)}
              rank={c.reteach_rank ?? undefined}
              hint={c.hint && !allHints}
              details={details?.(c)}
              action={logAction(c)}
            />
          ))}
        </ol>
        {expanded && !canLog ? <p className="mt-2 text-xs text-fg-muted">Pick a batch to log a class intervention.</p> : null}
      </>
    );
  } else if (chapters.length > 0 && chapters.every((c) => c.subject_level)) {
    const subject = [...(cohort.subjects ?? [])].sort((a, b) => a.mean - b.mean)[0];
    description = "This paper's questions are tagged by subject only, so no chapter can be picked.";
    body = subject ? (
      <p className="text-sm text-fg">
        Weakest subject: <span className="font-medium text-heading">{subject.subject}</span> at {pct1(subject.mean)}.
      </p>
    ) : null;
  } else if (lowest.length && few) {
    // One or two students: a "class mean" would be one student's mark, so no chapter is listed here.
    description = "Too few students to summarise.";
    body = (
      <p className="text-dense text-fg-muted">
        A class view needs 3 or more students; {plural(n, "student")} sat this test. Each student&apos;s report shows
        their own chapters.
      </p>
    );
  } else if (lowest.length) {
    description = "None flagged yet. Lowest chapters so far:";
    body = (
      <>
        <p className="text-dense text-fg-muted">
          {`No chapter has a third of the class below ${RETEACH_LINE}% on two or more questions.`}
          {sameMean(lowest) ? ` Each of these has a class mean of ${pct1(lowest[0].mean)}.` : ""}
        </p>
        <ol className="divide-y divide-line-soft">
          {lowest.map((c, i) => (
            <ChapterRow key={c.topic} c={c} rank={i + 1} bar={!sameMean(lowest)} details={details?.(c)} action={logAction(c, false)} />
          ))}
        </ol>
      </>
    );
  } else {
    description = undefined;
    body = <EmptyState title={`Every student is at ${RETEACH_LINE}% or more in every chapter.`} />;
  }

  return (
    <Panel icon={Target}
      id="reteach"
      className={cn("scroll-mt-4", className)}
      title="Chapters to re-teach"
      tone="plan"
      description={expanded ? <>{belowLine} chapters below {RETEACH_LINE}%{description ? <> · {description}</> : null}</> : description}
      bodyClassName="pb-2"
      action={
        chapterCount ? (
          expanded ? <>
            {more ? <button type="button" onClick={() => setShowAll((value) => !value)} aria-expanded={showAll} className={cn(link, "inline-flex min-h-11 items-center whitespace-nowrap")}>
              {showAll ? "Show fewer" : `View all ${belowLine}`}
            </button> : null}
            <Link href={tableHref} className={cn(link, "inline-flex min-h-11 items-center whitespace-nowrap")}>Full chapter table</Link>
          </> : <Link href={chapterHref} className={cn(link, "inline-flex min-h-11 items-center")}>All chapters to re-teach</Link>
        ) : null
      }
    >
      {body}
    </Panel>
  );
}

function answered(item: CohortItem) {
  return item.correct + item.wrong + item.partial;
}

/** The commonest wrong option, only when 2+ students chose it and no other wrong option tied. */
export function commonWrongPick(item: CohortItem): string | null {
  if (!item.top_wrong_option || item.top_wrong_count < 2 || item.top_wrong_tied) return null;
  return `${item.top_wrong_option} (${item.top_wrong_count})`;
}

/** "Q16 Mechanics: 5 of 12 right, 4 blank, common wrong pick A (2)". */
function itemLine(item: CohortItem): string {
  const parts =
    item.type === "mcq"
      ? [`${item.correct} of ${item.n} right`]
      : [`${Math.round(item.p * 100)}% of the marks`, `${item.correct} of ${item.n} full marks`];
  if (item.blank) parts.push(`${item.blank} blank`);
  const pick = commonWrongPick(item);
  if (pick) parts.push(`common wrong pick ${pick}`);
  return parts.join(", ");
}

export function keyErrorLine(item: CohortItem): string {
  const top =
    item.top_group_size && item.top_group_chose_wrong
      ? `, including ${item.top_group_chose_wrong} of the top ${item.top_group_size} students`
      : "";
  return `Key ${item.key ?? "?"}; ${item.top_wrong_count} of ${answered(item)} who answered chose ${item.top_wrong_option}${top}`;
}

/** One paper's possible key errors first, then the hardest questions and the most skipped one (nothing
 * until the paper has question analysis). */
export function QuestionsCard({
  cohort,
  href,
  onOpenKey,
  onReveal,
  className,
}: {
  cohort: Cohort;
  href: (patch: ParamPatch) => string;
  onOpenKey: () => void;
  onReveal: (tab: CohortTab) => void;
  className?: string;
}) {
  const items = cohort.item_analysis ?? null;
  // Too few sheets for question analysis: About this data says when it appears.
  if (!items || items.length === 0) return null;
  const mcq = items.some((i) => i.type === "mcq");
  const flagged = items.filter((i) => i.flags.includes("possible_key_error"));
  const hardest = items
    .filter((i) => !i.flags.includes("possible_key_error"))
    .sort((a, b) => a.p - b.p || b.blank - a.blank || a.question - b.question)
    .slice(0, Math.max(0, 4 - Math.min(3, flagged.length)));
  const skipped = [...items].sort((a, b) => b.blank - a.blank || a.question - b.question)[0];

  return (
    <Panel icon={CircleHelp}
      id="questions-check"
      className={cn("scroll-mt-4", className)}
      title="Questions to check"
      description={
        mcq
          ? flagged.length
            ? `${plural(flagged.length, "possible key error")} first, then the hardest.`
            : "No question looks mis-keyed. Hardest first."
          : "Hardest first, by share of the marks."
      }
      bodyClassName="pb-2"
      action={
        <RevealLink href={href({ tab: "questions", flag: null })} tab="questions" onReveal={onReveal}>
          View all {items.length}
        </RevealLink>
      }
    >
      <ul className="divide-y divide-line-soft">
        {flagged.slice(0, 3).map((item) => (
          <li key={`k${item.question}`} className="flex items-start gap-2 py-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-bad-600" strokeWidth={1.75} aria-label="Possible key error" />
            <div className="min-w-0">
              <p className="text-sm text-heading">
                <span className="font-medium text-heading">Q{item.question}</span> {item.topic}
              </p>
              <p className="mt-0.5 text-xs text-fg-muted">{keyErrorLine(item)}.</p>
              <button type="button" onClick={onOpenKey} className={cn(link, "mt-1 text-xs")}>
                Check the key
              </button>
            </div>
          </li>
        ))}
        {hardest.map((item) => (
          <li key={`h${item.question}`} className="py-2.5">
            <p className="text-sm text-heading">
              <span className="font-medium text-heading">Q{item.question}</span> {item.topic}
            </p>
            <p className="mt-0.5 text-xs tabular-nums text-fg-muted">{itemLine(item)}</p>
          </li>
        ))}
      </ul>
      {skipped && skipped.blank > 0 ? (
        <p className="border-t border-line-soft py-2.5 text-dense text-fg">
          Most skipped: <span className="font-medium text-heading">Q{skipped.question}</span>,{" "}
          {nOf(skipped.blank, skipped.n)} left it blank.
        </p>
      ) : null}
    </Panel>
  );
}


"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { BookOpen, ChartScatter, ChevronRight, Target, Grid2X2, Lightbulb, ListOrdered } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Quadrant, type QuadrantPoint } from "@/components/charts";
import { DataTable as ChartDataTable } from "@/components/charts/chart-frame";
import { EmptyState, link, Notice, Panel, Tag, td, th, tr } from "@/components/ui";
import { formatWeight, pct1, plural } from "@/lib/format";
import type { Cohort, CohortChapter } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  CHAPTER_TONES,
  chapterTone,
  FOCUS_RING,
  formatHours,
  formatRoi,
  neetWeight,
  RETEACH_LINE,
  RETEACH_RULE,
  changeText,
  signed1,
  subjectFill,
  type ChapterTone,
} from "./format";

const SUMMARY = cn("flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-tag py-1 text-sm font-semibold text-heading hover:text-accent-700 min-[701px]:min-h-0 [&::-webkit-details-marker]:hidden", FOCUS_RING);
const NOT_IN_TABLE = "Not in the NEET chapter table";

function Change({ value }: { value: number | null }) {
  if (value === null) return <span className="text-fg-muted">—</span>;
  return (
    <span className={cn("tabular-nums", changeText(value))}>
      {signed1(value)}
    </span>
  );
}

/** Why a chapter's figure is thin: one question, or very few students. */
function thinNote(c: CohortChapter): string {
  if (c.questions < 2) return c.questions === 1 ? "1 question" : "no question";
  return plural(c.students, "student");
}

function Weight({ value }: { value: number | null | undefined }) {
  return value == null ? (
    <span className="text-fg-muted" title={NOT_IN_TABLE}>
      —<span className="sr-only">{NOT_IN_TABLE}</span>
    </span>
  ) : (
    <>{neetWeight(value)}</>
  );
}

function groups(chapters: CohortChapter[]) {
  const out: { subject: string; level: CohortChapter | null; rows: CohortChapter[] }[] = [];
  for (const c of chapters) {
    const key = c.subject || "Other";
    let group = out.find((g) => g.subject === key);
    if (!group) {
      group = { subject: key, level: null, rows: [] };
      out.push(group);
    }
    if (c.subject_level) group.level = c;
    else group.rows.push(c);
  }
  return out;
}

function ReteachTag({ c }: { c: CohortChapter }) {
  if (suppressed(c) || c.reteach_rank === null) return null;
  return (
    <Tag tone="warn" className="ml-1.5">
      Re-teach #{c.reteach_rank}
      {c.hint ? ", a hint" : ""}
    </Tag>
  );
}

function suppressed(c: CohortChapter): boolean {
  return c.suppressed === true || c.students < 3 || c.questions < 1;
}

function Confidence({ c }: { c: CohortChapter }) {
  const level = c.confidence ?? (c.students >= 10 && c.questions >= 4 ? "high" : c.students >= 3 && c.questions >= 2 ? "moderate" : "limited");
  return <Tag tone={level === "high" ? "ok" : level === "moderate" ? "warn" : "neutral"} className="ml-1.5">{level.charAt(0).toUpperCase() + level.slice(1)} Evidence</Tag>;
}

function ChapterMean({ c }: { c: CohortChapter }) {
  if (!c.students || !c.questions) return <span className="text-xs text-fg-muted">Not assessed · n={c.students}</span>;
  if (suppressed(c)) return <span className="text-xs text-fg-muted">Too few students to summarise · n={c.students}</span>;
  return (
    <span className="flex items-center gap-2">
      <span aria-hidden className="relative h-1.5 min-w-12 flex-1 rounded-tag bg-line-soft">
        <span className={cn("block h-full rounded-tag", subjectFill(c.subject))} style={{ width: `${Math.max(0, Math.min(100, c.mean))}%` }} />
        <span className="absolute -top-1 -bottom-1 w-px bg-fg-muted" style={{ left: `${RETEACH_LINE}%` }} />
      </span>
      <span className={cn("shrink-0 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-semibold tabular-nums", chapterTone(c.mean).chip)}>
        {pct1(c.mean)} · n={c.students}
      </span>
    </span>
  );
}

const CORNERS = { topLeft: "Deprioritize", topRight: "Maintain (keep warm)", bottomLeft: "Quick wins", bottomRight: "Re-teach first" };

/**
 * Chapters placed by their share of NEET marks and the class mean (chapters with two or more
 * questions and a weight in the chapter table), with the "Re-teach first" corner listed beside it
 * under the same numbers.
 */
export function WeightMap({ cohort, compact = false }: { cohort: Cohort; compact?: boolean }) {
  const [all, setAll] = useState(false);
  const usable = (cohort.chapters ?? []).filter((c) => !suppressed(c) && !c.subject_level && c.questions >= 2 && c.neet_weight != null);
  if (usable.length < 4) return null;
  const xs = usable.map((c) => (c.neet_weight ?? 0) * 100).sort((a, b) => a - b);
  const xSplit = xs[Math.floor(xs.length / 2)];
  const first = (c: CohortChapter) => c.mean < RETEACH_LINE && (c.neet_weight ?? 0) * 100 >= xSplit;
  // The "Re-teach first" corner first (heaviest, then weakest), so its numbers start at 1.
  const ordered = [...usable].sort(
    (a, b) =>
      Number(first(b)) - Number(first(a)) || (b.neet_weight ?? 0) - (a.neet_weight ?? 0) || a.mean - b.mean,
  );
  const top = ordered.filter(first);
  const plotted = ordered.slice(0, Math.max(20, top.length));
  const points: QuadrantPoint[] = plotted.map((c, i) => ({
    label: c.topic,
    x: (c.neet_weight ?? 0) * 100,
    y: c.mean,
    subject: c.subject || undefined,
    tag: i + 1,
  }));
  return (
    <div className={cn("grid min-w-0 grid-cols-1 items-start gap-3", !compact && "min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(248px,21%)]")}>
      <Panel icon={ChartScatter}
        title="Re-teach Priority Matrix"
        description={`${plotted.length} of ${usable.length} chapters plotted · Median weight · ${RETEACH_LINE}% re-teach line`}
      >
        <Quadrant
          points={points}
          xLabel="Share of NEET marks"
          yLabel="Class mean"
          xSplit={xSplit}
          ySplit={RETEACH_LINE}
          yDomain={[0, 100]}
          corners={CORNERS}
          table={false}
        />
        <ChartDataTable table={{
          columns: ["#", "Chapter", "Subject", "Share of NEET marks", "Class mean", "Priority"],
          rows: ordered.map((c, i) => [
            i + 1,
            c.topic,
            c.subject || "—",
            neetWeight(c.neet_weight),
            pct1(c.mean),
            c.mean < RETEACH_LINE ? first(c) ? CORNERS.bottomRight : CORNERS.bottomLeft : (c.neet_weight ?? 0) * 100 >= xSplit ? CORNERS.topRight : CORNERS.topLeft,
          ]),
        }} />
        <Notice className="mt-2">Illustrative NEET weights from a sample chapter table · Chapters with two or more questions.</Notice>
      </Panel>
      {!compact ? (
      <Panel icon={Target}
        title="Re-teach First"
        tone="plan"
        action={top.length > 5 ? <button type="button" className={cn(link, "min-h-11 sm:min-h-0")} aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : "View all"}</button> : null}
        description={`Above median weight · Below ${RETEACH_LINE}% · Heaviest first`}
      >
        {top.length ? (
          <ol className="divide-y divide-line-soft">
            {(all ? top : top.slice(0, 5)).map((c, i) => (
              <li key={c.topic} className="flex items-start gap-2 py-2 first:pt-0">
                <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-plan-rank text-xs font-bold text-plan-rank-foreground">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="line-clamp-2 min-w-0 flex-1 break-words text-balance text-sm font-semibold text-heading" title={c.topic}>
                      {c.topic}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-right text-sm font-semibold tabular-nums text-heading">
                      <span className="sr-only">Class mean </span>{pct1(c.mean)}
                    </span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums text-fg-muted">
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", subjectFill(c.subject))} />
                      {c.subject}
                    </span>
                    <span className="whitespace-nowrap">{c.subject ? "· " : ""}{neetWeight(c.neet_weight)} of marks</span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <EmptyState title={`No heavy chapter is below ${RETEACH_LINE}%.`} />
        )}
      </Panel>
      ) : null}
    </div>
  );
}

function ChapterTable({ cohort }: { cohort: Cohort }) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  const current = useSearchParams();
  function questionsHref(c: CohortChapter): string {
    const destination = staff.cohort({
      batch_id: cohort.scope?.batch_id,
      rubric_id: cohort.scope?.test_id,
      tab: "questions",
      chapter: c.topic,
    });
    const query = new URLSearchParams(current.toString());
    query.delete("topic");
    query.delete("flag");
    for (const [key, value] of new URLSearchParams(destination.split("?")[1])) query.set(key, value);
    return `${destination.split("?")[0]}?${query}`;
  }
  const chapters = cohort.chapters ?? [];
  const hasPrev = cohort.scope?.mode === "sitting" && cohort.previous != null;
  const subjects = new Map((cohort.subjects ?? []).map((s) => [s.subject, s]));
  const ordered = [...chapters].sort((a, b) => a.mean - b.mean || a.topic.localeCompare(b.topic));
  const grouped = groups(all || !ordered.some((c) => !c.subject_level) ? ordered : ordered.filter((c) => !c.subject_level).slice(0, 5));
  const sitting = cohort.scope?.mode === "sitting";
  const count = chapters.filter((c) => !c.subject_level).length;
  return (
    <Panel icon={BookOpen}
      title="Cohort topic heatmap"
      description={`${plural(count, "chapter")} · Weakest first · ${RETEACH_LINE}% re-teach line`}
      action={count > 5 || chapters.some((c) => c.subject_level) ? <button type="button" className={cn(link, "min-h-11 sm:min-h-0")} aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? "Show fewer" : "View all"}</button> : null}
      flush
      bodyClassName="max-w-full overflow-x-auto"
    >
      <Notice className="mx-3 mb-3">Graded institute evidence only. Per-topic counts are shown. Not assessed is not scored as weakness. One-question chapters are hints.</Notice>
      <p className="mx-3 mb-3 text-xs text-fg-muted">NEET weights are illustrative · Sample chapter table</p>
      {/* Tablet and desktop */}
      <table className="hidden w-full border-collapse sm:table">
        <caption className="sr-only">Chapters grouped by subject</caption>
        <thead>
          <tr>
            <th scope="col" className={th}>
              Chapter
            </th>
            <th scope="col" className={cn(th, "text-right")}>
              {sitting ? "Questions" : "Qs"}
            </th>
            <th scope="col" className={cn(th, "w-64")}>
              Accuracy · evidence n
            </th>
            <th scope="col" className={cn(th, "text-right")}>
              Below {RETEACH_LINE}%
            </th>
            {hasPrev ? (
              <th scope="col" className={cn(th, "text-right")}>
                Change, pts
              </th>
            ) : null}
            <th scope="col" className={cn(th, "hidden text-right md:table-cell")}>
              NEET weight
            </th>
          </tr>
        </thead>
        {grouped.map((g) => {
          const subject = subjects.get(g.subject);
          return (
            <tbody key={g.subject}>
              <tr className="border-b border-line-soft">
                <th scope="rowgroup" colSpan={hasPrev ? 6 : 5} className="px-3 pt-3 pb-1.5 text-left text-xs font-medium text-fg-muted">
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-heading">
                    <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", subjectFill(g.subject))} />
                    {g.subject}
                  </span>
                  {subject && subject.students >= 3 ? (
                    <span className="ml-2 tabular-nums">
                      class {pct1(subject.mean)}
                      {hasPrev && subject.change !== null ? `, ${signed1(subject.change)} pts` : ""}
                    </span>
                  ) : null}
                  {g.level ? <span className="ml-2">{plural(g.level.questions, "question")} tagged by subject only</span> : null}
                </th>
              </tr>
              {g.rows.map((c) => (
                <tr key={c.topic} className={tr}>
                  <th scope="row" className={cn(td, "text-left font-normal text-heading")}>
                    <span>{c.topic}</span>
                    <ReteachTag c={c} />
                    <Confidence c={c} />
                    {c.thin ? <span className="ml-1.5 text-xs text-fg-muted">({thinNote(c)})</span> : null}
                    <Link href={questionsHref(c)} className={cn(link, "mt-1 block w-fit text-xs")}>View questions / students</Link>
                  </th>
                  <td className={cn(td, "text-right")}>{c.questions}</td>
                  <td className={td}>
                    <ChapterMean c={c} />
                  </td>
                  <td className={cn(td, "text-right whitespace-nowrap")}>
                    {suppressed(c) ? <span className="text-fg-muted">—</span> : <><span className="font-medium text-heading">{c.below_60}</span> of {c.students}</>}
                  </td>
                  {hasPrev ? (
                    <td className={cn(td, "text-right")}>
                      <Change value={suppressed(c) ? null : c.change} />
                    </td>
                  ) : null}
                  <td className={cn(td, "hidden text-right md:table-cell")}>
                    <Weight value={c.neet_weight} />
                  </td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
      {/* Phone */}
      <div className="sm:hidden">
        {grouped.map((g) => {
          const subject = subjects.get(g.subject);
          return (
            <section key={g.subject} aria-label={g.subject} className="border-t border-line-soft first:border-t-0">
              <h3 className="px-4 pt-3 text-sm font-semibold text-heading">
                <span aria-hidden className={cn("mr-1.5 inline-block size-2.5 rounded-full", subjectFill(g.subject))} />
                {g.subject}
                {subject && subject.students >= 3 ? <span className="ml-2 text-xs font-normal tabular-nums text-fg-muted">class {pct1(subject.mean)}</span> : null}
              </h3>
              {g.level ? <p className="px-4 text-xs text-fg-muted">Some questions tagged by subject only</p> : null}
              <ul className="divide-y divide-line-soft">
                {g.rows.map((c) => (
                  <li key={c.topic} className="px-4 py-2.5">
                    <p className="text-sm text-heading">
                      <span>{c.topic}</span>
                      <ReteachTag c={c} />
                      <Confidence c={c} />
                    </p>
                    <Link href={questionsHref(c)} className={cn(link, "inline-flex min-h-11 items-center text-xs")}>View questions / students</Link>
                    <div className="mt-1">
                      <ChapterMean c={c} />
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-fg-muted">
                      {!suppressed(c) ? `${c.below_60} of ${c.students} below ${RETEACH_LINE}%, ` : ""}{plural(c.questions, "question")}
                      {!suppressed(c) && hasPrev && c.change !== null ? `, ${signed1(c.change)} pts` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </Panel>
  );
}

const LEGEND: ChapterTone[] = ["low", "under", "ok"];

function Legend() {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Cell colours">
      {LEGEND.map((key) => (
        <li key={key} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-[2px]", CHAPTER_TONES[key].bar)} aria-hidden />
          {CHAPTER_TONES[key].label}
        </li>
      ))}
    </ul>
  );
}

function WeakWhere({ cohort }: { cohort: Cohort }) {
  const [open, setOpen] = useState(false);
  const chapters = (cohort.chapters ?? []).filter((c) => !c.subject_level).sort((a, b) => a.mean - b.mean);
  const students = [...(cohort.students_view ?? [])].sort((a, b) => a.pct - b.pct);
  if (!chapters.length || students.length < 2) return null;
  return (
    <Panel icon={Grid2X2}
      title="Chapter Support Grid"
      className="min-w-0 max-w-full"
      description="Drill-down: students by chapter, weakest first."
      action={
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>
          {open ? "Hide the grid" : "Show the grid"}
        </button>
      }
    >
      {open ? (
        <>
          <Legend />
          <p className="mt-1 text-xs text-fg-muted">{plural(students.length, "student")} · {plural(chapters.length, "chapter")} · For remedial groups</p>
          <div className="relative mt-2 min-w-0 max-w-full max-h-[28rem] overflow-auto" role="region" aria-label="Student chapter grid" tabIndex={0}>
            <table className="border-collapse text-xs tabular-nums">
              <caption className="sr-only">Chapter mastery per student, weakest students and chapters first</caption>
              <thead className="sticky top-0 z-10 bg-table-head">
                <tr>
                  <th scope="col" className="sticky left-0 z-10 bg-table-head px-2 py-1 text-left font-bold text-table-head-foreground">
                    Student
                  </th>
                  {chapters.map((c) => (
                    <th key={c.topic} scope="col" className="max-w-20 bg-table-head px-1 py-1 align-bottom font-bold text-table-head-foreground">
                      <span aria-hidden className={cn("mb-1 block size-2 rounded-full", subjectFill(c.subject))} />
                      <span className="line-clamp-3 block w-20 text-left leading-tight" title={c.topic}>
                        {c.topic}
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {students.map((s) => {
                  const byTopic = new Map(s.topics.map((t) => [t.topic, t]));
                  return (
                    <tr key={s.submission_id}>
                      <th scope="row" className="sticky left-0 z-10 max-w-36 truncate bg-surface px-2 py-0.5 text-left font-normal text-fg">
                        {s.student_name}
                      </th>
                      {chapters.map((c) => {
                        const t = byTopic.get(c.topic);
                        if (!t || !t.questions) {
                          return (
                            <td key={c.topic} className="px-0.5 py-0.5 text-center text-fg-muted">
                              <span className="sr-only">Not assessed in this paper</span>
                              <span aria-hidden>–</span>
                            </td>
                          );
                        }
                        const title = `${s.student_name}, ${c.topic}: ${pct1(t.mastery)}${t.questions ? ` (${t.right} of ${t.questions} right)` : ""}`;
                        return (
                          <td key={c.topic} className="px-0.5 py-0.5" title={title}>
                            <span className={cn("block w-full min-w-9 rounded-tag px-1 py-0.5 text-center", chapterTone(t.mastery).chip)}>
                              {Math.round(t.mastery)}
                              <span className="sr-only">%</span>
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

function Confusions({ cohort }: { cohort: Cohort }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const list = (cohort.confusion_clusters ?? []).filter((c) => c.count >= 2);
  const n = cohort.scope?.students ?? 0;
  if (!list.length) return null;
  return (
    <Panel icon={Lightbulb}
      title="Concept Mix-ups"
      description="Students assessed on both concepts · Counts shown per pair"
      action={
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>
          {open ? "Hide names" : "Show names"}
        </button>
      }
    >
      <ul className="divide-y divide-line-soft">
        {(all ? list : list.slice(0, 5)).map((c) => (
          <li key={`${c.concept_a}-${c.concept_b}`} className="py-2 text-sm first:pt-0">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-heading">
                {c.concept_a} <span className="text-fg-muted">with</span> {c.concept_b}
              </span>
              <span className="text-xs tabular-nums text-fg-muted">
                {c.count} of {c.denominator ?? n}
              </span>
            </p>
            {open ? <p className="mt-0.5 text-xs text-fg-muted">{c.students.join(", ")}</p> : null}
          </li>
        ))}
      </ul>
      {list.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "mt-2 min-h-11 sm:min-h-0")}>{all ? "Show fewer" : "View all"}</button> : null}
    </Panel>
  );
}

/** The real re-teach order (the same as the overview): students below 60%, then NEET weight, then mean. */
function HowRanked({ cohort }: { cohort: Cohort }) {
  const ranked = (cohort.chapters ?? [])
    .filter((c) => c.reteach_rank !== null)
    .sort((a, b) => (a.reteach_rank ?? 0) - (b.reteach_rank ?? 0));
  return (
    <details className="group border-b border-line-soft py-2 last:border-b-0">
      <summary className={SUMMARY}>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-info transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <span className="min-w-0 text-balance">How re-teach is ranked{" "}
        <span className="font-normal text-fg-muted">
          ({ranked.length ? `${plural(ranked.length, "chapter")} qualify` : "no chapter qualifies"})
        </span></span>
      </summary>
      <div className="mt-2 space-y-3 pb-2">
        <p className="text-dense text-fg">
          A chapter qualifies with {RETEACH_RULE}, on two or more questions (on a short paper where every chapter has one
          question, three or more students below {RETEACH_LINE}%, as a hint). Order: most students below {RETEACH_LINE}%,
          then the NEET chapter weight, then the lowest class mean.
        </p>
        {ranked.length ? (
          <table className="w-full border-collapse">
            <caption className="sr-only">Re-teach order</caption>
            <thead>
              <tr>
                <th scope="col" className={cn(th, "text-right")}>
                  Order
                </th>
                <th scope="col" className={th}>
                  Chapter
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Below {RETEACH_LINE}%
                </th>
                <th scope="col" className={cn(th, "hidden text-right sm:table-cell")}>
                  NEET weight
                </th>
                <th scope="col" className={cn(th, "text-right")}>
                  Mean
                </th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((c) => (
                <tr key={c.topic} className={tr}>
                  <td className={cn(td, "text-right text-fg-muted")}>{c.reteach_rank}</td>
                  <th scope="row" className={cn(td, "text-left font-normal")}>
                    {c.topic}
                    {c.hint ? <span className="ml-1 text-xs text-fg-muted">(1 question)</span> : null}
                  </th>
                  <td className={cn(td, "text-right")}>
                    {c.below_60} of {c.students}
                  </td>
                  <td className={cn(td, "hidden text-right sm:table-cell")}>
                    <Weight value={c.neet_weight} />
                  </td>
                  <td className={cn(td, "text-right")}>{pct1(c.mean)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-fg-muted">No chapter qualifies in this view.</p>
        )}
        <p className="text-xs text-fg-muted">
          NEET weight is the chapter&apos;s average marks in NEET out of 720, from a sample chapter table.
        </p>
      </div>
    </details>
  );
}

/** Study-plan priority: a different ranking from re-teach, for planning revision hours. */
function StudyPriority({ cohort }: { cohort: Cohort }) {
  const rows = cohort.top_priorities ?? [];
  if (!rows.length) return null;
  return (
    <details className="group border-b border-line-soft py-2 last:border-b-0">
      <summary className={SUMMARY}>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-info transition-transform group-open:rotate-90 motion-reduce:transition-none" />
        <span className="min-w-0 text-balance">Study-plan priority <span className="font-normal text-fg-muted">(marks returned per revision hour)</span></span>
      </summary>
      <div className="mt-2 space-y-3 pb-2">
        <p className="text-dense text-fg">
          A different ranking from re-teach: where an hour of revision returns the most marks, for the students&apos; own
          study plans. Effort hours come from a sample chapter table, so this is a teaching aid, not a score forecast.
        </p>
        <table className="w-full border-collapse">
          <caption className="sr-only">Study-plan priority</caption>
          <thead>
            <tr>
              <th scope="col" className={th}>
                Chapter
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Mastery
              </th>
              <th scope="col" className={cn(th, "hidden text-right sm:table-cell")}>
                Weight
              </th>
              <th scope="col" className={cn(th, "hidden text-right sm:table-cell")}>
                Effort
              </th>
              <th scope="col" className={cn(th, "text-right")}>
                Marks per hour
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.topic} className={tr}>
                <th scope="row" className={cn(td, "text-left font-normal")}>
                  <span className="text-heading">{p.topic}</span>{" "}
                  <span className="text-xs text-fg-muted">{p.subject}</span>
                </th>
                <td className={cn(td, "text-right")}>{pct1(p.mastery)}</td>
                <td className={cn(td, "hidden text-right sm:table-cell")}>{formatWeight(p.weightage)}</td>
                <td className={cn(td, "hidden text-right sm:table-cell")}>{formatHours(p.effort_hours)}</td>
                <td className={cn(td, "text-right font-medium")}>{formatRoi(p.roi)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-fg-muted">
          Marks per hour = weightage times gain potential, divided by effort hours. Gain potential is 100 minus the class
          mastery; weightage is the subject&apos;s NEET share times the chapter&apos;s share of that subject&apos;s marks in
          this paper.
        </p>
      </div>
    </details>
  );
}

/** Chapters tab: the weight map, the chapter table, who is weak where, mix-ups and the ranking rules. */
export function ChaptersTab({ cohort }: { cohort: Cohort }) {
  if (!(cohort.chapters ?? []).length) {
    return (
      <Panel icon={BookOpen} title="Cohort topic heatmap">
        <EmptyState title="No chapter tags on the graded sheets in this view." />
      </Panel>
    );
  }
  const hasConfusions = (cohort.confusion_clusters ?? []).some((c) => c.count >= 2);
  return (
    <div className="min-w-0 max-w-full space-y-4">
      <WeightMap cohort={cohort} />
      <ChapterTable cohort={cohort} />
      <WeakWhere cohort={cohort} />
      <div className={cn("grid min-w-0 grid-cols-1 items-start gap-3", hasConfusions && "min-[701px]:grid-cols-2")}>
        <Confusions cohort={cohort} />
        <Panel icon={ListOrdered} title="Chapter Ranking" bodyClassName="pb-2">
          <HowRanked cohort={cohort} />
          <StudyPriority cohort={cohort} />
        </Panel>
      </div>
    </div>
  );
}

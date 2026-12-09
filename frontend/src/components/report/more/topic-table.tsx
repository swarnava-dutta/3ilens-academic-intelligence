"use client";

import { buttonClass } from "@/components/ui/styles";
import { DetailPanel } from "../analytics/shared";
import axios from "axios";
import { useEffect, useState } from "react";
import { API_BASE_URL } from "@/lib/api";
import type { QuestionEvaluation, Result, TopicMastery, WeightageMatrix } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtMarks, fmtPct1 } from "../format";
import { chapterLevel, kindCounts } from "../normalize-summary";
import { numeric } from "../summary/tokens";

type Row = { t: TopicMastery; right: number; wrong: number; blank: number; bonus: number };

function rows(result: Result): Row[] {
  const byNumber = new Map(result.question_evaluations.map((q) => [q.question, q]));
  return [...result.topic_mastery]
    .sort(
      (a, b) =>
        a.score / (a.max_marks || 1) - b.score / (b.max_marks || 1) || b.max_marks - a.max_marks || a.topic.localeCompare(b.topic),
    )
    .map((t) => {
      const c = kindCounts(t.questions.map((n) => byNumber.get(n)).filter((q): q is QuestionEvaluation => !!q));
      return { t, right: c.right, wrong: c.wrong + c.zero + c.partial, blank: c.blank, bonus: c.bonus };
    });
}

/** "42 chapters" / "3 subjects" for the fold teaser. */
export function topicTeaser(result: Result): string {
  const n = result.topic_mastery.length;
  const chapters = chapterLevel(result.topic_mastery) || result.topic_mastery.some((t) => t.topic !== t.subject);
  return `${n} ${chapters ? (n === 1 ? "chapter" : "chapters") : n === 1 ? "subject" : "subjects"}, weakest first`;
}

/** F1: every chapter (or subject) with its score, percentage and right / wrong / blank, weakest first. */
export function TopicTable({ result }: { result: Result }) {
  const [allRows, setAllRows] = useState(false);
  const [matrix, setMatrix] = useState<WeightageMatrix | null>(null);
  useEffect(() => {
    let live = true;
    axios.get<WeightageMatrix>(`${API_BASE_URL}/api/weightage`, { params: { exam: "NEET" } })
      .then(({ data }) => { if (live) setMatrix(data); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const list = rows(result);
  const visible = allRows ? list : list.slice(0, 5);
  const chapters = chapterLevel(result.topic_mastery) || result.topic_mastery.some((t) => t.topic !== t.subject);
  const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");
  const assessed = new Set(result.topic_mastery.flatMap((t) => [key(t.topic), key(t.chapter ?? "")]));
  // Syllabus chapters only: a rollup ("Electrostatics" grouping Current Electricity and others) is not
  // a chapter, and counting it would mark it assessed through another chapter's name.
  const syllabus = matrix?.chapters.filter((c) => !c.rollup) ?? [];
  const unassessed = syllabus.filter((c) => ![c.chapter, ...c.aliases].some((s) => assessed.has(key(s)))).length;
  // A subject-level row in a chapter table: questions whose chapter was not recorded.
  const label = (t: TopicMastery) => (chapters && t.topic === t.subject ? `${t.topic} (chapter not recorded)` : t.topic);
  const hint = (t: TopicMastery) => t.questions.length < 3 ? `${t.questions.length} ${t.questions.length === 1 ? "question" : "questions"}: a hint, not a measure` : null;
  if (!list.length) return <DetailPanel title="Topic Performance"><p className="text-sm text-fg-muted">No topic marks were recorded for this result.</p></DetailPanel>;
  return (
    <DetailPanel title="Topic Performance" description={`${list.length} topics · Weakest first`}>
      {matrix ? <p className="mb-3 text-dense text-fg-muted">Chapters not in this test: {unassessed} of {syllabus.length} NEET chapters. Not assessed is not the same as weak.</p>
        : <p className="mb-3 text-dense text-fg-muted">Chapter coverage is not available. Not assessed is not the same as weak.</p>}
      {chapters ? null : (
        <p className="text-dense text-fg-muted">
          This sheet was graded before chapters were read from the paper, so the rows are its subjects.
        </p>
      )}
      <div className="hidden overflow-x-auto sm:block">
        <table className="w-full border-collapse text-dense">
          <caption className="sr-only">{chapters ? "Chapters" : "Subjects"}, weakest first</caption>
          <thead className="bg-table-head text-table-head-foreground [&_th]:px-2.5 [&_th]:font-bold bg-table-head text-table-head-foreground [&_th]:px-2.5 [&_th]:font-bold [&_tr]:text-table-head-foreground">
            <tr className="border-b border-line text-left text-xs text-fg-muted">
              <th scope="col" className="py-2 pr-3 font-medium">{chapters ? "Chapter" : "Subject"}</th>
              {chapters ? <th scope="col" className="py-2 pr-3 font-medium">Subject</th> : null}
              <th scope="col" className="py-2 pr-3 text-right font-medium">Score</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">%</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Right</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Wrong</th>
              <th scope="col" className="py-2 pr-3 text-right font-medium">Blank</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ t, right, wrong, blank, bonus }) => (
              <tr key={t.topic} className="border-b border-line-soft">
                <th scope="row" className="py-1.5 pr-3 text-left font-medium text-heading">
                  {label(t)}
                  {hint(t) ? <span className="block text-xs font-normal text-warning">{hint(t)}</span> : null}
                  {bonus ? <span className="ml-1 text-xs font-normal text-fg-muted">({bonus} bonus)</span> : null}
                </th>
                {chapters ? <td className="py-1.5 pr-3 text-fg-muted">{t.subject}</td> : null}
                <td className={cn("py-1.5 pr-3 text-right", numeric)}>
                  {fmtMarks(t.score)}/{fmtMarks(t.max_marks)}
                </td>
                <td className={cn("py-1.5 pr-3 text-right font-medium", numeric)}>{fmtPct1(t.score, t.max_marks)}</td>
                <td className={cn("py-1.5 pr-3 text-right", numeric)}>{right}</td>
                <td className={cn("py-1.5 pr-3 text-right", numeric)}>{wrong}</td>
                <td className={cn("py-1.5 pr-3 text-right", numeric)}>{blank}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-2 sm:hidden">
        {visible.map(({ t, right, wrong, blank, bonus }) => (
          <li key={t.topic} className="border-t border-line-soft pt-2 text-dense first:border-t-0 first:pt-0">
            <p className="flex justify-between gap-2">
              <span className="font-medium text-heading">{label(t)}</span>
              <span className={numeric}>
                {fmtMarks(t.score)}/{fmtMarks(t.max_marks)}, {fmtPct1(t.score, t.max_marks)}
              </span>
            </p>
            {hint(t) ? <p className="text-xs text-warning">{hint(t)}</p> : null}
            <p className="mt-0.5 text-xs text-fg-muted">
              {chapters ? `${t.subject}, ` : ""}
              <span className={numeric}>{right}</span> right, <span className={numeric}>{wrong}</span> wrong,{" "}
              <span className={numeric}>{blank}</span> blank
              {bonus ? (
                <>
                  {" "}
                 , <span className={numeric}>{bonus}</span> bonus
                </>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
      {list.length > 5 ? <button type="button" className={cn(buttonClass("secondary", "sm"), "mt-3")} aria-expanded={allRows} onClick={() => setAllRows((v) => !v)}>{allRows ? "Show fewer" : `View all ${list.length} topics`}</button> : null}
    </DetailPanel>
  );
}

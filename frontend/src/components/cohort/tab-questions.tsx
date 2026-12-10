"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TriangleAlert, CircleHelp, FileSearch, SlidersHorizontal } from "lucide-react";
import { btn, EmptyState, field, label as labelCls, link, Notice, Panel, Tag, td, th, tr, type Tone } from "@/components/ui";
import { plural } from "@/lib/format";
import type { Cohort, CohortItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { commonWrongPick, keyErrorLine } from "./action-cards";
import { CHIP, CHIP_OFF, CHIP_ON, lost, subjectFill } from "./format";
import type { CohortParams, ParamPatch } from "./url";

const SHOW = 5;
/** Phones show fewer rows before "Show all" (each row is three lines there). */
const SHOW_PHONE = 5;
/** "Many wrong": a question 3+ students answered wrongly (an NEET MCQ costs a mark each). */
const MANY_WRONG = 3;

type Filter = "all" | "possible_key_error" | "hard" | "often_skipped" | "negatives";

const FLAG_LOOK: Record<string, { label: string; tone: Tone }> = {
  possible_key_error: { label: "Check key", tone: "bad" },
  hard: { label: "Hard", tone: "warn" },
  often_skipped: { label: "Often skipped", tone: "neutral" },
};

/** Right / partly right / wrong / blank as one small stacked bar, with the counts in text. Written
 * answers lead with the share of the marks (what "hard" is measured on). */
function AnswerBar({ item }: { item: CohortItem }) {
  const parts = [
    { n: item.correct, fill: "bg-answer-right", word: item.type === "mcq" ? "right" : "full" },
    { n: item.partial, fill: "bg-warn-500", word: "partly" },
    { n: item.wrong, fill: "bg-answer-wrong", word: "wrong" },
    { n: item.blank, fill: "bg-answer-blank", word: "blank" },
  ];
  const counts = parts.filter((p) => p.n > 0 || p === parts[0]).map((p) => `${p.n} ${p.word}`);
  const text = (item.type === "mcq" ? counts : [`${Math.round(item.p * 100)}% of marks`, ...counts]).join(", ");
  return (
    <span className="block min-w-0">
      <span role="img" aria-label={`${text} (of ${item.n})`} className="flex h-2 w-full max-w-40 gap-0.5 overflow-hidden rounded-tag">
        {parts.map((p) =>
          p.n > 0 ? <span key={p.word} className={cn("h-full", p.fill)} style={{ flexGrow: p.n, flexBasis: 0 }} /> : null,
        )}
      </span>
      <span className="mt-0.5 block text-xs tabular-nums text-fg-muted" aria-hidden>
        {text} · n={item.n}
      </span>
    </span>
  );
}

function separates(item: CohortItem): { label: string; className: string } | null {
  const d = item.discrimination;
  if (d === null) return null;
  if (d < 0) return { label: "Reversed", className: "text-bad-600" };
  if (d < 0.1) return { label: "Weak", className: "text-warn-700" };
  return { label: "Good", className: "text-fg" };
}

function SeparatesCell({ item }: { item: CohortItem }) {
  const s = separates(item);
  if (!s) return <span className="text-fg-muted" title="Shown from 8 answers">—</span>;
  return (
    <span
      className={cn("text-xs font-medium", s.className)}
      title={`Top 27% of the class minus bottom 27%: ${item.discrimination?.toFixed(2)} (share right)`}
    >
      {s.label}
    </span>
  );
}

function Flags({ item }: { item: CohortItem }) {
  const flags = item.flags.filter((f) => f in FLAG_LOOK);
  if (!flags.length) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {flags.map((f) => (
        <Tag key={f} tone={FLAG_LOOK[f].tone} icon={f === "possible_key_error" ? TriangleAlert : undefined}>
          {FLAG_LOOK[f].label}
        </Tag>
      ))}
    </span>
  );
}

function StudentResponses({ item }: { item: CohortItem }) {
  const staff = useStaffRoutes();
  if (item.type !== "mcq") return null;
  const wrong = item.students_wrong ?? [];
  const blank = item.students_blank ?? [];
  const options = [...new Set(wrong.map((s) => s.selected_option ?? "Unclear response"))].sort();
  return (
    <details className="mt-2 break-words text-xs [overflow-wrap:anywhere]">
      <summary className={cn(link, "min-h-11 cursor-pointer py-2")}>
        Students with wrong or blank responses ({wrong.length + blank.length})
      </summary>
      <div className="space-y-2 pb-2">
        {options.map((option) => (
          <div key={option}>
            <p className="font-medium text-heading">{option === "Unclear response" ? option : `Chose ${option}`}</p>
            <ul className="space-y-1">
              {wrong.filter((s) => (s.selected_option ?? "Unclear response") === option).map((s) => (
                <li key={s.submission_id}>
                  <Link href={staff.report(s.submission_id, { hash: `q-${item.question}` })} className={link}>
                    {s.student_name}
                  </Link> <span className="text-fg-muted">{s.student_ref}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {blank.length > 0 ? (
          <div>
            <p className="font-medium text-heading">Left blank</p>
            <ul className="space-y-1">
              {blank.map((s) => (
                <li key={s.submission_id}>
                  <Link href={staff.report(s.submission_id, { hash: `q-${item.question}` })} className={link}>
                    {s.student_name}
                  </Link> <span className="text-fg-muted">{s.student_ref}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {!wrong.length && !blank.length ? <p className="text-fg-muted">No wrong or blank responses recorded.</p> : null}
      </div>
    </details>
  );
}

/** Written-answer gaps grouped by question; the names are one click away. */
function WrittenErrors({ cohort }: { cohort: Cohort }) {
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const errors = cohort.common_errors;
  const list = useMemo(() => errors ?? [], [errors]);
  const byQuestion = useMemo(() => {
    const groups = new Map<number, { question: number; topic: string; denominator: number; gaps: typeof list }>();
    for (const e of list) {
      const g = groups.get(e.question) ?? { question: e.question, topic: e.topic, denominator: e.denominator, gaps: [] };
      g.gaps.push(e);
      groups.set(e.question, g);
    }
    return [...groups.values()];
  }, [list]);
  if (!list.length) return null;
  return (
    <Panel icon={FileSearch}
      title="Written Answer Gaps"
      description={`${plural(byQuestion.length, "question")} · Graded answer evidence`}
      action={
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>
          {open ? "Hide names" : "Show names"}
        </button>
      }
    >
      <ul className="divide-y divide-line-soft">
        {(all ? byQuestion : byQuestion.slice(0, 5)).map((g) => (
          <li key={g.question} className="py-2.5 first:pt-0">
            <p className="text-sm">
              <span className="font-medium text-heading">Q{g.question}</span> <span className="text-xs text-fg-muted">{g.topic}</span>
            </p>
            <ul className="mt-1 space-y-1">
              {g.gaps.map((e, i) => (
                <li key={i} className="text-sm text-heading">
                  <p className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0">{e.error}</span>
                    <span className="shrink-0 text-xs tabular-nums text-fg">
                      {e.count} of {e.denominator}
                    </span>
                  </p>
                  {open ? <p className="text-xs text-fg-muted">{e.students.join(", ")}</p> : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {byQuestion.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "mt-2 min-h-11 sm:min-h-0")}>{all ? "Show fewer" : "View all questions"}</button> : null}
    </Panel>
  );
}

/** Questions tab (one test): filter toggles on the canvas, the questions hardest first, written gaps. */
export function QuestionsTab({
  cohort,
  params,
  update,
  onOpenKey,
  onPickTest,
}: {
  cohort: Cohort;
  params: CohortParams;
  update: (patch: ParamPatch) => void;
  onOpenKey: () => void;
  onPickTest: () => void;
}) {
  const search = useSearchParams();
  const chapter = search.get("chapter") ?? params.chapter ?? "";
  const allItems = useMemo(
    () => (cohort.scope?.mode === "sitting" ? cohort.item_analysis ?? [] : []),
    [cohort.scope?.mode, cohort.item_analysis],
  );
  const chapters = [...new Set(allItems.map((i) => i.topic).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  if (chapter && !chapters.includes(chapter)) chapters.unshift(chapter);
  const items = allItems.filter((i) => !chapter || i.topic === chapter);
  const [showAll, setShowAll] = useState(false);
  const [jump, setJump] = useState("");
  const [target, setTarget] = useState<number | null>(null);
  const filter: Filter = (params.flag === "weak_discrimination" ? "all" : params.flag) ?? "all";
  const many = (i: CohortItem) => i.wrong >= MANY_WRONG && i.negative_marks > 0;

  const counts = {
    possible_key_error: items.filter((i) => i.flags.includes("possible_key_error")).length,
    hard: items.filter((i) => i.flags.includes("hard")).length,
    often_skipped: items.filter((i) => i.flags.includes("often_skipped")).length,
    negatives: items.filter(many).length,
  };

  const rows = (() => {
    if (filter === "negatives") {
      return items.filter(many).sort((a, b) => b.negative_marks - a.negative_marks || a.question - b.question);
    }
    const list = filter === "all" ? items : items.filter((i) => i.flags.includes(filter));
    return [...list].sort((a, b) => a.p - b.p || b.blank - a.blank || a.question - b.question);
  })();

  useEffect(() => {
    if (target === null) return;
    document.getElementById(`q-${target}`)?.scrollIntoView({ block: "center" });
  }, [target]);

  if (!allItems.length) {
    const sitting = cohort.scope?.mode === "sitting";
    return (
      <Panel icon={CircleHelp} title="Questions">
        {sitting ? (
          <EmptyState
            title="Question analysis needs 5 or more graded sheets of one paper."
            body={`This paper has ${plural(cohort.scope?.students ?? 0, "graded sheet")} so far.`}
          />
        ) : (
          <EmptyState
            title="Question analysis is per paper."
            body="Pick one paper to see which questions most students got wrong, skipped, or may have a wrong key."
            action={
              <button type="button" onClick={onPickTest} className={btn.secondary}>
                Pick a paper
              </button>
            }
          />
        )}
      </Panel>
    );
  }

  const mcq = items.some((i) => i.type === "mcq");
  const all = showAll || target !== null;
  const shown = all ? rows : rows.slice(0, SHOW);
  const chips: { id: Filter; label: string; n: number }[] = [
    { id: "all", label: "All", n: items.length },
    ...(mcq ? [{ id: "possible_key_error" as Filter, label: "Possible key error", n: counts.possible_key_error }] : []),
    { id: "hard", label: mcq ? "Hard (under 40% right)" : "Hard (under 40% of marks)", n: counts.hard },
    { id: "often_skipped", label: "Often skipped (30% or more blank)", n: counts.often_skipped },
    ...(mcq ? [{ id: "negatives" as Filter, label: `${MANY_WRONG} or more wrong`, n: counts.negatives }] : []),
  ];
  const bonus = cohort.attempt?.bonus_answers ?? 0;
  const notes = [
    mcq && counts.possible_key_error === 0 && filter === "all"
      ? "No question looks mis-keyed. One is flagged when it has 8 or more answers, 3 or more students chose the same wrong option and more than chose the key, and the top 27% of the class did no better on it than the bottom 27%."
      : "",
    bonus > 0 ? "Bonus questions (full marks to everyone) are left out of this list and of the attempt figures." : "",
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <Panel icon={SlidersHorizontal} title="Question Filters" bodyClassName="demo-filters flex min-w-0 flex-col gap-3 min-[701px]:flex-row min-[701px]:flex-wrap min-[701px]:items-end min-[701px]:justify-between [&_select]:bg-control">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor="question-chapter" className={labelCls}>Chapter</label>
          <select id="question-chapter" value={chapter} className={cn(field, "max-w-full sm:max-w-72")}
            onChange={(e) => { setShowAll(false); setTarget(null); update({ chapter: e.target.value || null, topic: null }); }}>
            <option value="">All chapters</option>
            {chapters.map((topic) => <option key={topic} value={topic}>{topic}</option>)}
          </select>
        </div>
        {/* One row that scrolls sideways on a phone; wraps on wider screens. */}
        <div
          role="group"
          aria-label="Filter questions"
          hidden={chips.filter((c) => c.n > 0 && c.id !== "all").length === 0 && filter === "all"}
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
        >
          {chips
            .filter((c) => c.n > 0 || c.id === "all" || filter === c.id)
            .map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={filter === c.id}
                onClick={() => update({ flag: c.id === "all" || filter === c.id ? null : c.id })}
                className={cn(CHIP, filter === c.id ? CHIP_ON : CHIP_OFF)}
              >
                {c.label} <span className="font-normal tabular-nums">{c.n}</span>
              </button>
            ))}
        </div>
        {items.length > 30 ? (
          <form
            className="flex flex-col gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(jump);
              if (Number.isInteger(n) && items.some((i) => i.question === n)) {
                update({ flag: null });
                setTarget(n);
              }
            }}
          >
            <label htmlFor="jump-q" className={labelCls}>
              Go to question
            </label>
            <input
              id="jump-q"
              inputMode="numeric"
              value={jump}
              onChange={(e) => setJump(e.target.value.replace(/\D/g, ""))}
              className={cn(field, "w-24 tabular-nums")}
            />
          </form>
        ) : null}
      </Panel>

      <Panel icon={CircleHelp}
        title="Question Analysis"
        description={`${plural(rows.length, "question")} of ${items.length} · ${filter === "negatives" ? "Most marks lost first" : "Hardest first"}`}
        flush
        bodyClassName="max-w-full overflow-x-auto"
      >
        {!rows.length ? <div className="px-4 pb-4"><EmptyState title="No questions match this chapter and filter." /></div> : null}
        {notes.length ? (
          <details className="mx-3 mb-3 text-dense">
            <summary className={cn(link, "min-h-11 cursor-pointer py-2 sm:min-h-0")}>Analysis Notes</summary>
            <Notice>{notes.map((t) => <p key={t}>{t}</p>)}</Notice>
          </details>
        ) : null}
        {/* Tablet and desktop */}
        <table className="hidden w-full min-w-[760px] border-collapse sm:table">
          <caption className="sr-only">Questions, hardest first</caption>
          <thead>
            <tr>
              <th scope="col" className={cn(th, "w-14")}>
                Question
              </th>
              <th scope="col" className={th}>
                Chapter
              </th>
              {mcq ? (
                <th scope="col" className={th}>
                  Key
                </th>
              ) : null}
              <th scope="col" className={cn(th, "w-64")}>
                Answers
              </th>
              {mcq ? (
                <th scope="col" className={cn(th, "hidden lg:table-cell")} title="The wrong option 2 or more students chose (none, or a tie, shows a dash)">
                  Common wrong pick
                </th>
              ) : null}
              {mcq ? (
                <th scope="col" className={cn(th, "text-right")}>
                  Lost
                </th>
              ) : null}
              <th scope="col" className={cn(th, "hidden md:table-cell")} title="Did the stronger students get it right more often than the weaker ones?">
                Separates strong and weak
              </th>
              <th scope="col" className={th}>
                Flag
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => {
              const keyError = item.flags.includes("possible_key_error");
              return (
                <tr
                  key={item.question}
                  id={target === item.question ? `q-${item.question}` : undefined}
                  className={cn(tr, target === item.question && "bg-accent-50")}
                >
                  <th scope="row" className={cn(td, "text-left font-medium text-heading")}>
                    Q{item.question}
                  </th>
                  <td className={cn(td, "max-w-48 truncate text-fg")} title={item.topic}>
                    <span aria-hidden className={cn("mr-1.5 inline-block size-2.5 rounded-full", subjectFill(item.subject))} />
                    {item.topic}
                  </td>
                  {mcq ? <td className={td}>{item.key ?? "—"}</td> : null}
                  <td className={td}>
                    <AnswerBar item={item} />
                    <StudentResponses item={item} />
                  </td>
                  {mcq ? (
                    <td className={cn(td, "hidden lg:table-cell")}>{commonWrongPick(item) ?? <span className="text-fg-muted">—</span>}</td>
                  ) : null}
                  {mcq ? <td className={cn(td, "text-right")}>{lost(item.negative_marks)}</td> : null}
                  <td className={cn(td, "hidden md:table-cell")}>
                    <SeparatesCell item={item} />
                  </td>
                  <td className={td}>
                    <Flags item={item} />
                    {keyError ? (
                      <button type="button" onClick={onOpenKey} className={cn(link, "mt-1 block text-xs")} title={keyErrorLine(item)}>
                        Check the key
                      </button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Phone */}
        <ul className="divide-y divide-line-soft border-t border-line-soft sm:hidden">
          {shown.map((item, index) => {
            const keyError = item.flags.includes("possible_key_error");
            const pick = commonWrongPick(item);
            return (
              <li
                key={item.question}
                id={target === item.question ? `q-${item.question}` : undefined}
                className={cn("px-4 py-2.5", !all && index >= SHOW_PHONE && "hidden")}
              >
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-medium text-heading">Q{item.question}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-fg"><span aria-hidden className={cn("mr-1.5 inline-block size-2.5 rounded-full", subjectFill(item.subject))} />{item.topic}</span>
                  {item.key ? <span className="text-xs text-fg-muted">key {item.key}</span> : null}
                </div>
                <div className="mt-1">
                  <AnswerBar item={item} />
                  <StudentResponses item={item} />
                </div>
                {pick || item.flags.some((f) => f in FLAG_LOOK) ? (
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted">
                    {pick ? <span>wrong pick {pick}</span> : null}
                    <Flags item={item} />
                    {keyError ? (
                      <button type="button" onClick={onOpenKey} className={cn(link, "text-xs")}>
                        Check the key
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        {target === null && (rows.length > SHOW || rows.length > SHOW_PHONE) ? (
          <div className={cn("border-t border-line-soft px-4 py-2.5", rows.length <= SHOW && "sm:hidden")}>
            <button type="button" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)} className={cn(link, "min-h-11 text-dense sm:min-h-0")}>
              {showAll ? "Show fewer" : `View all ${rows.length}`}
            </button>
          </div>
        ) : null}
      </Panel>

      {items.some((i) => i.type !== "mcq") ? <WrittenErrors cohort={cohort} /> : null}
    </div>
  );
}

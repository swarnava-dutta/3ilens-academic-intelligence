"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { btn, link, th } from "@/components/ui/styles";
import type { RosterRow, RosterTopic } from "@/lib/types";
import { cn } from "@/lib/utils";
import { pct0, subjectColor, WEAK_MASTERY } from "./format";
import { gapOrder, questionsOn, questionsPerTopic } from "./roster-logic";

const MAX_ITEMS = 5;

/** Mean score as a 6 px bar in the subject's colour, with a tick at the 60% line (the bar is hidden
 * below 640 px unless `always`). */
export function MeanBar({ value, subject, always = false }: { value: number | null; subject: string; always?: boolean }) {
  const v = value === null ? 0 : Math.min(100, Math.max(0, value));
  return (
    <span className="flex items-center justify-end gap-2">
      <span
        aria-hidden
        className={cn("relative h-1.5 w-20 rounded-tag bg-border-soft [print-color-adjust:exact]", always ? "block" : "hidden min-[701px]:block")}
      >
        {v > 0 ? (
          <span className="absolute inset-y-0 left-0 rounded-tag" style={{ width: `${v}%`, background: subjectColor(subject) }} />
        ) : null}
        <span className="absolute -inset-y-1 w-px bg-fg-muted" style={{ left: `${WEAK_MASTERY}%` }} />
      </span>
      <span className="w-9 text-right tabular-nums">{pct0(value)}</span>
    </span>
  );
}

/** "Shared weak chapters": the chapters most students are below 60% in on their latest paper
 * (whole-subject rows from untagged papers are left out). Same order as the Topics tab. */
export function SharedGaps({
  topics,
  graded,
  activeTopic,
  onTopic,
  onAll,
  rows = [],
}: {
  topics: RosterTopic[];
  /** Graded students in scope (0 = nothing to rank yet). */
  graded: number;
  activeTopic: string | null;
  onTopic: (topic: string) => void;
  onAll: () => void;
  /** Roster rows, for the number of questions on each chapter. */
  rows?: RosterRow[];
}) {
  const staff = useStaffRoutes();
  const questions = questionsPerTopic(rows);
  const all = topics.filter((t) => t.below_60 > 0 && !t.subject_level).sort(gapOrder(questions));
  const ranked = all.slice(0, MAX_ITEMS);
  const everyone = all.filter((t) => t.tested > 0 && t.below_60 === t.tested && t.tested === graded).length;
  // A column with the same value on every row is said once, in the description.
  const sameShare = ranked.length > 1 && ranked.every((t) => t.below_60 === ranked[0].below_60 && t.tested === ranked[0].tested);
  // Empty bars that all read 0% say nothing: the mean is said once instead.
  const sameMean =
    ranked.length > 1 && ranked.every((t) => Math.round(t.mean_mastery ?? -1) === Math.round(ranked[0].mean_mastery ?? -1));
  const baseDescription =
    graded < 2 || ranked.length === 0
      ? `Chapters where most students are below ${WEAK_MASTERY}% on their latest paper.`
      : sameShare && ranked[0].below_60 === graded
        ? everyone > ranked.length
          ? `All ${graded} graded students are below ${WEAK_MASTERY}% in ${everyone} chapters. Lowest mean first, then most questions.`
          : `All ${graded} graded students are below ${WEAK_MASTERY}% in each of these chapters.`
        : sameShare
          ? `${ranked[0].below_60} of ${ranked[0].tested} students are below ${WEAK_MASTERY}% in each. Lowest mean first.`
          : `Most students below ${WEAK_MASTERY}% first, on their latest paper.`;
  const description =
    sameMean && graded >= 2 ? `${baseDescription} Each has a mean of ${pct0(ranked[0].mean_mastery)}.` : baseDescription;

  return (
    <Panel
      icon={BookOpen}
      title="Shared weak chapters"
      description={description}
      action={
        graded > 0 && topics.length > 0 ? (
          <button type="button" onClick={onAll} className={cn(link, "inline-flex min-h-11 items-center min-[701px]:min-h-0")}>
            View all {topics.length} chapters
          </button>
        ) : null
      }
      flush
    >
      {graded === 0 ? (
        <EmptyState
          className="px-4 pb-4"
          title="Nothing graded yet."
          body="Shared gaps appear once answer sheets in this batch and test are marked."
          action={
            <Link href={staff.intake()} className={btn.secondary}>
              Go to Intake
            </Link>
          }
        />
      ) : graded === 1 ? (
        <EmptyState
          className="px-4 pb-4"
          title="Shared gaps need 2 or more graded students."
          body="Only 1 student is graded in this batch and test. Open their row below to see their weakest chapters."
        />
      ) : ranked.length === 0 ? (
        <EmptyState
          className="px-4 pb-4"
          title={`No chapter has a student below ${WEAK_MASTERY}%.`}
          body="Every graded student is at or above the line in every chapter of their latest paper."
        />
      ) : (
        <table className="w-full table-fixed border-collapse text-dense">
          <caption className="sr-only">
            Chapters by how many students are below {WEAK_MASTERY}% on their latest paper, with the questions on the paper
            and the mean score
          </caption>
          <thead>
            <tr>
              <th scope="col" className={th}>
                Chapter
              </th>
              <th scope="col" className={cn(th, "w-14 text-right")}>
                Qs
              </th>
              {sameShare ? null : (
                <th scope="col" className={cn(th, "w-24 text-right")}>
                  Below {WEAK_MASTERY}%
                </th>
              )}
              {sameMean ? null : (
                <th scope="col" className={cn(th, "w-20 text-right min-[701px]:w-36")}>
                  Mean
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {ranked.map((t) => {
              const active = activeTopic?.toLocaleLowerCase() === t.topic.toLocaleLowerCase();
              const qs = questionsOn(questions, t.topic);
              return (
                <tr
                  key={t.topic}
                  aria-selected={active}
                  className="border-b border-border-soft last:border-b-0 hover:bg-canvas aria-selected:bg-accent-50"
                >
                  <th scope="row" className="px-3 py-1.5 text-left font-normal">
                    <button
                      type="button"
                      aria-pressed={active}
                      onClick={() => onTopic(t.topic)}
                      title={`Show the students below ${WEAK_MASTERY}% in ${t.topic}`}
                      className="block min-h-11 w-full min-w-0 rounded-tag text-left underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus min-[701px]:min-h-0"
                    >
                      <span className="block truncate font-medium text-heading">{t.topic}</span>
                      <span className="block truncate text-xs text-fg-muted">{t.subject}</span>
                    </button>
                  </th>
                  <td className="px-3 py-1.5 text-right tabular-nums text-fg">{qs || "—"}</td>
                  {sameShare ? null : (
                    <td className="px-3 py-1.5 text-right tabular-nums text-fg">
                      {t.below_60} of {t.tested}
                    </td>
                  )}
                  {sameMean ? null : (
                    <td className="px-3 py-1.5 text-fg">
                      <MeanBar value={t.mean_mastery} subject={t.subject} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

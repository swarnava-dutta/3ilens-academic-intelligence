import type { ReactNode } from "react";
import { CircleCheck, Gauge, MinusCircle, Target, TrendingUp, TriangleAlert } from "lucide-react";
import { KpiBand, type KpiItem } from "@/components/ui";
import { pct1, plural } from "@/lib/format";
import type { Cohort } from "@/lib/types";
import { formatNumber, fullDate, changeTone, lost, signed1 } from "./format";
import type { CohortTab, ParamPatch } from "./url";

/** Fewer students than this: a spread (P25-P75) and a histogram say little, so they are hidden. */
export const MIN_SPREAD_N = 5;

/** "55" for the figure (the % is drawn smaller beside it): the app's whole-percent format without its sign. */
const figure = (value: number | null | undefined) => pct1(value).replace("%", "");

/** Where the numbers come from, in one line under the band. */
function basisLine(cohort: Cohort): ReactNode {
  const scope = cohort.scope;
  const head = cohort.headline;
  if (!scope || !head) return null;
  const parts: string[] = [];
  if (scope.mode === "sitting") {
    parts.push(
      `${scope.test_name ?? "Current paper"}${scope.batch_name ? ` · ${scope.batch_name}` : ""}${
        scope.date ? ` · ${fullDate(scope.date)}` : ""
      }`,
    );
    if (head.average_marks !== null && head.total_marks !== null) {
      parts.push(
        `Mean ${formatNumber(head.average_marks)} / ${formatNumber(head.total_marks)} marks${
          scope.students > 1 ? ` · Median ${pct1(head.median_pct)}` : ""
        }`,
      );
    }
  } else {
    parts.push(
      `${scope.batch_name ? `${scope.batch_name} · ` : ""}Latest paper per student${
        (scope.tests ?? 1) > 1 ? ` · ${scope.tests} papers compared by percentage` : ""
      }`,
    );
    if (scope.students > 1) parts.push(`Median ${pct1(head.median_pct)}`);
  }
  const negative = head.negative_scores ?? 0;
  if (negative > 0) {
    parts.push(`${plural(negative, "student")} below 0 marks · Counted as 0%`);
  }
  const demo = scope.demo_sheets ?? cohort.demo_count ?? 0;
  const total = scope.sheets_in_scope ?? demo;
  if (demo > 0) parts.push(demo === total ? "All sample data" : `${demo} / ${total} sample sheets`);
  return parts.join(" · ");
}

/**
 * The navy summary band: the batch average leads (with its change, where a fair comparison
 * exists), then at risk and, on a multiple-choice paper, negative marking, attempts and accuracy (on a
 * written paper the spread and the top score). One line of basis says what the figures count. The
 * change compares with the previous class sitting of the batch only when the papers are comparable
 * and half the class sat both; otherwise the students who sat a comparable earlier test speak for
 * themselves. Each figure links to the panel below that explains it.
 */
export function HeadlineTiles({
  cohort,
  href,
}: {
  cohort: Cohort;
  href?: (patch: ParamPatch) => string;
  onReveal?: (tab: CohortTab) => void;
}) {
  const scope = cohort.scope;
  const head = cohort.headline;
  if (!scope || !head || head.average_pct === null) return null;
  const n = scope.students;
  const overviewHref = (anchor: string) => href ? `${href({ tab: "overview" })}${anchor}` : anchor;
  const prev = scope.mode === "sitting" ? cohort.previous ?? null : null;
  const paired = cohort.paired_change ?? null;
  const counts = cohort.urgency_counts;
  const attempt = cohort.attempt ?? null;
  const vs = prev ? prev.short_name : "";
  const comparable = prev ? prev.comparable !== false : false;
  const delta = head.delta_pts ?? null;
  const newAtRisk = prev?.newly_at_risk ?? 0;

  let leadChange: KpiItem["change"];
  if (prev && comparable && delta !== null) {
    leadChange = { text: `${signed1(delta)} pts since ${vs} (${pct1(prev.average_pct)})`, tone: changeTone(delta) };
  } else if (paired && paired.paired > 0 && paired.mean_change !== null && scope.mode === "sitting") {
    const who =
      paired.paired === n
        ? n === 1
          ? "the student's last test"
          : "each student's last test"
        : `the last test of the ${plural(paired.paired, "student")} who sat one`;
    leadChange = { text: `${signed1(paired.mean_change)} pts against ${who}`, tone: changeTone(paired.mean_change) };
  } else if (prev && !comparable) {
    leadChange = { text: `Not compared with ${vs}: ${prev.note ?? "a different paper"}` };
  } else if (scope.mode === "sitting" && !scope.is_class) {
    leadChange = { text: `Not compared with other tests: ${plural(n, "student")} sat it` };
  }

  const lead: KpiItem = {
    label: "Observed score",
    icon: Gauge,
    value: figure(head.average_pct),
    unit: "%",
    change: leadChange,
    href: overviewHref("#subjects"),
  };

  const atRisk: KpiItem = {
    label: "At risk",
    icon: TriangleAlert,
    value: counts.at_risk,
    unit: `of ${n}`,
    href: overviewHref("#need-you"),
    change: prev
      ? {
          text: `${vs}: ${prev.urgency_counts.at_risk} of ${prev.students}${newAtRisk > 0 ? `, ${newAtRisk} new` : ""}`,
          tone: newAtRisk > 0 ? "bad" : "neutral",
        }
      : undefined,
  };

  const items: KpiItem[] = [atRisk];
  if (attempt) {
    const some = attempt.students < n ? ` (${attempt.students} with MCQs)` : "";
    items.push(
      {
        label: "Negative marking",
        icon: MinusCircle,
        caption: n > 1 ? `Marks lost per student${some}` : `Marks lost${some}`,
        captionTone: "bad",
        value: lost(attempt.negative_per_student),
        unit: undefined,
        href: overviewHref("#answers"),
        change:
          prev && prev.negative_per_student != null
            ? { text: `${vs}: ${lost(prev.negative_per_student)}` }
            : undefined,
      },
      {
        label: "Attempt rate",
        icon: Target,
        caption: "Questions attempted",
        value: figure(attempt.attempt_rate),
        unit: "%",
        href: overviewHref("#answers"),
        change: prev && prev.attempt_rate !== null ? { text: `${vs}: ${pct1(prev.attempt_rate)}` } : undefined,
      },
      {
        label: "Answer accuracy",
        icon: CircleCheck,
        caption: "Right when answered",
        value: figure(attempt.accuracy_attempted),
        unit: "%",
        href: overviewHref("#answers"),
        change: prev && prev.accuracy_attempted !== null ? { text: `${vs}: ${pct1(prev.accuracy_attempted)}` } : undefined,
      },
    );
  } else if (n >= MIN_SPREAD_N && head.p25_pct !== null && head.p75_pct !== null) {
    // These link to "Where the batch stands", shown from 2 students.
    items.push(
      {
        label: "Middle half",
        icon: TrendingUp,
        caption: "Class score range",
        value: `${Math.round(head.p25_pct)}–${Math.round(head.p75_pct)}`,
        unit: "%",
        href: overviewHref("#score-spread"),
      },
      {
        label: "Top score",
        icon: Target,
        value: figure(head.top_pct),
        unit: "%",
        href: overviewHref("#score-spread"),
        change: head.top_student ? { text: head.top_student } : undefined,
      },
    );
  } else if (n > 1) {
    items.push(
      {
        label: "Top score",
        icon: Target,
        value: figure(head.top_pct),
        unit: "%",
        href: overviewHref("#score-spread"),
        change: head.top_student ? { text: head.top_student } : undefined,
      },
      {
        label: "Lowest score",
        icon: MinusCircle,
        value: figure(head.lowest_pct ?? null),
        unit: "%",
        href: overviewHref("#score-spread"),
        change: head.lowest_student ? { text: head.lowest_student } : undefined,
      },
    );
  }

  return <KpiBand
    label="Class summary"
    intro={{
      title: "Class summary",
      description: `${scope.batch_name ?? "All batches"} · ${scope.mode === "sitting" ? scope.short_name ?? scope.test_name ?? "Current paper" : "Latest papers"}`,
      note: `${plural(n, "graded student")}${scope.date ? ` · ${fullDate(scope.date)}` : ""}`,
    }}
    lead={{ ...lead, caption: leadChange?.text ?? "Graded sheets" }}
    items={items.map((item) => ({ ...item, caption: item.caption ?? item.change?.text ?? (scope.mode === "all" ? "Latest papers" : "This paper") }))}
    basis={basisLine(cohort)}
  />;
}

"use client";

import { ClipboardCheck, Crosshair, FileClock, TrendingDown, TriangleAlert } from "lucide-react";
import { useSearchParams } from "next/navigation";
import type { MouseEvent, ReactNode } from "react";
import { KpiBand, type KpiItem } from "@/components/ui/kpi-band";
import { plural } from "@/lib/format";
import type { RosterSummary } from "@/lib/types";
import { TREND_PTS } from "./format";

export type TileKey = "at_risk" | "moving" | "technique" | "waiting";

type Target = TileKey | "release";

/** URL params each band item applies to the roster (the same ones the roster's own controls set). */
const APPLY: Record<Target, Record<string, string | null>> = {
  at_risk: { urgency: "at_risk", view: null, sort: null },
  moving: { urgency: null, view: "trend", sort: null },
  technique: { urgency: null, view: "technique", sort: "marks_lost" },
  waiting: { urgency: null, view: "waiting", sort: null },
  release: { release: "unreleased", view: null, urgency: null, sort: null },
};

function scrollToRoster() {
  const el = document.getElementById("roster");
  if (!el) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/**
 * The navy summary band at the top of /students: students at risk lead, then the four things that
 * need a teacher (a drop of 5+ points, exam technique, sheets to check, results not released).
 * Each figure links to the roster filtered to exactly the rows the figure counts, including when
 * the Interventions tab is open. (Kept as `SummaryTiles` for its callers.)
 */
export function SummaryTiles({
  summary,
  onSelect,
  onRelease,
  basis,
  title = "Student Summary",
}: {
  summary: RosterSummary;
  /** The roster filter that matches the URL (kept for callers; the band itself has no pressed state). */
  active: TileKey | null;
  onSelect: (key: TileKey) => void;
  /** The "not released" filter is on. */
  releaseActive: boolean;
  onRelease: () => void;
  /** One line of provenance under the figures. */
  basis?: ReactNode;
  title?: string;
}) {
  const searchParams = useSearchParams();
  const hrefFor = (target: Target) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const key of ["topic", "q", "tab", "student"]) next.delete(key);
    for (const [key, value] of Object.entries(APPLY[target])) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    return `?${next.toString()}#roster`;
  };

  const nm = summary.negative_marking;
  const graded = summary.graded;
  const atRisk = summary.urgency_counts.at_risk;
  const sheets = summary.held + summary.failed + summary.processing;
  const sheetParts = [
    summary.held ? `${summary.held} held for review` : "",
    summary.failed ? `${summary.failed} failed` : "",
    summary.processing ? `${summary.processing} being marked` : "",
  ].filter(Boolean);
  const techniqueParts = [
    nm.under_attempting ? `${nm.under_attempting} skipping too many` : "",
    nm.guessing_risk ? `${nm.guessing_risk} losing marks to wrong answers` : "",
  ].filter(Boolean);

  const lead: KpiItem = {
    label: "Students at Risk",
    icon: TriangleAlert,
    value: graded === 0 ? "—" : atRisk,
    unit: graded === 0 ? undefined : `of ${graded} graded`,
    // Who has no action yet is the "Act on first" panel just below, so the band does not repeat it.
    change:
      graded === 0
        ? { text: "Nothing graded yet" }
        : summary.urgency_counts.needs_attention > 0
          ? { text: `${summary.urgency_counts.needs_attention} more need attention`, tone: "warn" }
          : undefined,
    href: hrefFor("at_risk"),
  };

  const items: KpiItem[] = [
    {
      label: `Dropped ${TREND_PTS}+ Points`,
      icon: TrendingDown,
      value: summary.with_trend === 0 ? "—" : summary.slipping,
      change:
        summary.with_trend === 0
          ? { text: "No earlier paper to compare" }
          : summary.improving > 0
            ? { text: `${summary.improving} improved ${TREND_PTS}+ points`, tone: "ok" }
            : { text: `${summary.steady} steady, none improved` },
      href: summary.with_trend === 0 ? undefined : hrefFor("moving"),
    },
    {
      label: "Technique Flagged",
      icon: Crosshair,
      value: nm.profiled === 0 ? "—" : nm.flagged,
      change:
        nm.profiled === 0
          ? { text: "No negatively marked paper" }
          : nm.flagged === 0
            ? { text: `Working on all ${plural(nm.profiled, "paper")}`, tone: "ok" }
            : { text: techniqueParts.join(", "), tone: "warn" },
      href: nm.flagged > 0 ? hrefFor("technique") : undefined,
    },
    {
      label: "Sheets Waiting",
      icon: ClipboardCheck,
      value: sheets,
      // A note only when it adds the breakdown: "0" needs no "none held or failed" under it.
      change: sheets === 0 ? undefined : { text: sheetParts.join(", "), tone: "warn" },
      href: summary.waiting_students > 0 ? hrefFor("waiting") : undefined,
    },
    {
      label: "Results Not Released",
      icon: FileClock,
      value: graded === 0 ? "—" : summary.provisional_latest,
      unit: graded === 0 ? undefined : `of ${graded}`,
      change:
        graded === 0
          ? undefined
          : summary.provisional_latest === 0
            ? { text: "All latest results released", tone: "ok" }
            : undefined,
      href: summary.provisional_latest > 0 ? hrefFor("release") : undefined,
    },
  ];

  // Band links are real URLs (they work in a new tab); a plain click filters in place instead.
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = (e.target as Element).closest("a")?.getAttribute("href") ?? "";
    if (!href.startsWith("?")) return;
    const target = (Object.keys(APPLY) as Target[]).find((t) => hrefFor(t) === href);
    if (!target) return;
    e.preventDefault();
    if (target === "release") onRelease();
    else onSelect(target);
    requestAnimationFrame(scrollToRoster);
  };

  return (
    <div onClick={onClick}>
      <KpiBand
        label={title}
        intro={{
          title,
          description: `${summary.graded} of ${plural(summary.students, "student")} graded`,
          note: "Latest paper per student",
        }}
        lead={lead}
        items={items}
        basis={basis}
      />
    </div>
  );
}

"use client";

import { Fragment, useState, type ReactNode } from "react";
import type { KeyInsight, KeyInsightFigure, OutcomeCounts } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtMarks, fmtPctValue } from "../format";
import { openEvidence, type GridFilter } from "../report-events";
import { useReportView } from "../report-view-mode";
import { SHOW_FOCUS_EVENT } from "./focus-list";
import { linkButton, numeric } from "./tokens";

/** A figure's number as it reads in the detail line: 188, 80.2%. */
function figureNumber(f: KeyInsightFigure): string {
  if (typeof f.value === "string") return f.value;
  return f.unit === "%" ? fmtPctValue(f.value) : fmtMarks(f.value);
}

/** A figure with its unit, for the "How is this calculated?" list: "188 marks", "80.2%". */
function figureText(f: KeyInsightFigure): string {
  const n = figureNumber(f);
  return typeof f.value === "number" && f.unit && f.unit !== "%" ? `${n} ${f.unit}` : n;
}

const NUMBER = /([+−-]?\d[\d,]*(?:\.\d+)?%?(?:\/\d[\d,]*(?:\.\d+)?)?)/g;

/** The detail line with every number in tabular figures; the lead figure in semibold ink. */
export function Detail({ text, lead }: { text: string; lead: string | null }) {
  const parts = text.split(NUMBER);
  const bare = (s: string) => s.replace(/^[+−-]/, "");
  const leadIndex = lead ? parts.findIndex((p, i) => i % 2 === 1 && bare(p) === bare(lead)) : -1;
  const pick = lead === null ? -1 : leadIndex >= 0 ? leadIndex : parts.findIndex((_, i) => i % 2 === 1);
  return (
    <>
      {parts.map((p, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{p}</Fragment>;
        const hot = i === pick;
        return (
          <span key={i} className={cn(numeric, hot ? "font-bold text-heading" : "text-heading")}>
            {p}
          </span>
        );
      })}
    </>
  );
}

function EvidenceLink({ children, onClick, href }: { children: ReactNode; onClick: () => void; href: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        onClick();
      }}
      className={cn(linkButton, "whitespace-nowrap")}
    >
      {children}
    </a>
  );
}

function Insight({ insight, counts }: { insight: KeyInsight; counts: OutcomeCounts }) {
  const { area } = useReportView();
  const [open, setOpen] = useState(false);
  const ev = insight.evidence;
  const formulas = insight.figures.filter((f) => f.formula);
  // The server picks the number to highlight ("+35", "518/720"); else the first figure.
  const lead = insight.highlight ?? (insight.figures[0] ? figureNumber(insight.figures[0]) : null);
  const panelId = `insight-${insight.id}-how`;
  const detailId = `insight-${insight.id}-detail`;
  const fallback = ev?.kind === "questions" ? "questions" : ev?.kind === "subject" ? "subjects" : "focus";
  const blanks = counts.blank;
  const wrong = counts.wrong ?? 0;
  const owner = area === "student" ? "my" : "the";
  // Plain links that say what opens: the question grid filtered to the blanks / the wrong answers.
  const links: { key: string; label: string; open: () => void; href: string }[] = [];
  if (ev?.kind === "questions") {
    const show = (filter: GridFilter) => () => openEvidence({ anchor: ev.anchor, filter, fallback });
    const blankLink = blanks > 0 ? { key: "blank", label: `Show ${owner} ${blanks} ${blanks === 1 ? "blank" : "blanks"}`, open: show("blank"), href: `#${ev.anchor}` } : null;
    const wrongLink = wrong > 0 ? { key: "wrong", label: `Show ${owner} ${wrong} wrong ${wrong === 1 ? "answer" : "answers"}`, open: show("wrong"), href: `#${ev.anchor}` } : null;
    for (const l of ev.filter === "wrong" ? [wrongLink, blankLink] : [blankLink, wrongLink]) if (l) links.push(l);
  } else if (ev) {
    const where = ev.anchor.startsWith("focus-") ? "the study list" : (ev.topic ?? ev.subject ?? "the details");
    const open = () => {
      // A priority row past the first few is folded away: open the list first.
      if (ev.anchor.startsWith("focus-")) window.dispatchEvent(new CustomEvent<string>(SHOW_FOCUS_EVENT, { detail: ev.anchor.replace(/^#/, "") }));
      openEvidence({ anchor: ev.anchor, filter: null, fallback });
    };
    links.push({ key: "see", label: `See ${where}`, open, href: `#${ev.anchor}` });
  }

  return (
    <li className="grid grid-cols-[0.75rem_minmax(0,1fr)] gap-x-2 print:break-inside-avoid">
      <span aria-hidden className="mt-[5px] size-2 rounded-full bg-series-context [print-color-adjust:exact]" />
      <div className="min-w-0">
        <h3 className="max-w-[32ch] text-balance text-sm font-bold text-heading">{insight.headline}</h3>
        {insight.detail ? (
          <p id={detailId} className={cn("mt-0.5 text-dense text-fg print:line-clamp-none", !open && "line-clamp-2")}>
            <Detail text={insight.detail} lead={lead} />
          </p>
        ) : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 print:hidden">
          {links.map((l) => (
            <EvidenceLink key={l.key} href={l.href} onClick={l.open}>
              {l.label}
            </EvidenceLink>
          ))}
          {formulas.length || insight.detail ? (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={[insight.detail ? detailId : null, formulas.length ? panelId : null].filter(Boolean).join(" ")}
              onClick={() => setOpen((v) => !v)}
              className={cn(linkButton, "whitespace-nowrap")}
            >
              {formulas.length ? "How is this calculated?" : open ? "Show less" : "Read more"}
            </button>
          ) : null}
        </div>
        {formulas.length ? (
          <dl id={panelId} hidden={!open} className="mt-2 space-y-1.5 border-t border-line-soft pt-2 text-xs text-fg">
            {formulas.map((f) => (
              <div key={f.key || f.label}>
                <dt className="inline font-medium text-fg">{f.label}: </dt>
                <dd className="inline">
                  <span className={numeric}>{figureText(f)}</span>
                  <span className="text-fg-muted"> = {f.formula}</span>
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    </li>
  );
}

/**
 * The server-built key insights (attempts, subjects, gain) that the page does not already say: the
 * subjects table covers "subjects" and the study list covers "gain", so with both on the page only
 * the attempts insight is left and the same point is never made twice. `summary` is the server's
 * plain summary; when it has its three lines those two points are covered too.
 */
export function shownInsights(
  insights: KeyInsight[],
  summary: string[],
  covered: { subjects?: boolean; gain?: boolean; attempts?: boolean } = {},
): KeyInsight[] {
  const hidden = new Set<string>();
  if (covered.attempts) hidden.add("attempts");
  if (summary.length >= 3 || covered.subjects) hidden.add("subjects");
  if (summary.length >= 3 || covered.gain) hidden.add("gain");
  return insights.filter((i) => !hidden.has(i.id));
}

/** The insights as a takeaway list: a dot, an h3 headline, the detail and its evidence links. */
export function KeyInsights({
  insights,
  counts,
  className,
}: {
  insights: KeyInsight[];
  counts: OutcomeCounts;
  className?: string;
}) {
  if (!insights.length) return null;
  return (
    <ol aria-label={insights.length === 1 ? "Key insight" : "Key insights"} className={cn("min-w-0 space-y-3.5", className)}>
      {insights.map((i) => (
        <Insight key={i.id} insight={i} counts={counts} />
      ))}
    </ol>
  );
}

"use client";

import { BookOpen } from "lucide-react";
import { numOrNull } from "@/lib/coerce";
import { clampPct } from "@/lib/format";
import type { Cohort } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useState } from "react";
import { link, Panel, Tag } from "@/components/ui";
import { MASTERY_TARGET, TONES, formatPct, toneFor, type Tone } from "./format";

const LEGEND_ORDER: Tone[] = ["weak", "ok", "good"];

export function TopicMastery({
  topics,
  className,
}: {
  topics: Cohort["topic_mastery"];
  className?: string;
}) {
  const [all, setAll] = useState(false);
  const rows = (topics ?? [])
    .filter((t) => t && typeof t.topic === "string")
    .map((t) => ({ topic: t.topic, mastery: numOrNull(t.mastery) }))
    .sort((a, b) => (a.mastery ?? 101) - (b.mastery ?? 101) || a.topic.localeCompare(b.topic));
  const weakest = rows.find((r) => r.mastery !== null);

  return (
    <Panel icon={BookOpen} titleId="cohort-topic-title" title="Topic Mastery" description="Average mastery · Weakest first" className={className} action={rows.length > 5 ? <button type="button" aria-expanded={all} onClick={() => setAll((v) => !v)} className={cn(link, "min-h-11 sm:min-h-0")}>{all ? "Show Fewer" : "View All"}</button> : null}>


      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-muted" aria-label="Mastery bands">
        {LEGEND_ORDER.map((key) => (
          <li key={key} className="inline-flex items-center gap-1.5">
            <span className={cn("size-2.5 rounded-[2px]", TONES[key].dot)} aria-hidden />
            <span className="text-fg-muted">{TONES[key].label}</span>
            <span>{TONES[key].range}</span>
          </li>
        ))}
        <li className="inline-flex items-center gap-1.5">
          <span className="h-3 w-px bg-fg-muted" aria-hidden />
          <span>Target {MASTERY_TARGET}%</span>
        </li>
      </ul>

      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-fg-muted">
          Chapter mastery appears once graded sheets cover at least one chapter.
        </p>
      ) : (
        <ol className="mt-3 divide-y divide-line-soft">
          {(all ? rows : rows.slice(0, 5)).map((row, i) => {
            const tone = toneFor(row.mastery);
            return (
              <li
                key={`${i}-${row.topic}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_6.5rem_2.75rem]"
              >
                <span className="min-w-0 text-sm break-words text-heading">{row.topic}</span>
                <div
                  role="img"
                  aria-label={`${row.topic}: ${formatPct(row.mastery)} average mastery, ${tone.label.toLowerCase()}`}
                  className="relative col-span-2 row-start-2 h-1.5 rounded-tag bg-line-soft sm:col-span-1 sm:row-start-auto"
                >
                  <div className={cn("h-full rounded-tag", tone.bar)} style={{ width: `${clampPct(row.mastery)}%` }} />
                  <span
                    className="absolute -top-1 -bottom-1 w-px bg-fg-muted"
                    style={{ left: `${MASTERY_TARGET}%` }}
                    aria-hidden
                  />
                </div>
                <Tag tone={tone.label === "Strong" ? "ok" : tone.label === "Developing" ? "warn" : "bad"} className="hidden sm:inline-flex">{tone.label}</Tag>
                <span className="text-right text-sm font-medium tabular-nums text-heading">
                  {formatPct(row.mastery)}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {weakest && weakest.mastery !== null ? (
        <p className="mt-auto pt-3 text-xs text-fg-muted">
          Weakest: <span className="font-medium text-fg">{weakest.topic}</span> at{" "}
          <span className="tabular-nums">{formatPct(weakest.mastery)}</span>. The chapter tab gives the re-teach order.
        </p>
      ) : null}
    </Panel>
  );
}

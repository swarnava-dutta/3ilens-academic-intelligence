"use client";

import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, ChevronDown } from "lucide-react";
import { link } from "@/components/ui/styles";
import { Tag } from "@/components/ui/tag";
import { numOrNull } from "@/lib/coerce";
import { MINUS } from "@/lib/format";
import type { BatchSummary } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmt } from "./format";
import { focusRing } from "./states";

/** Page-wide "small group" threshold: fewer students than this is never a whole-class figure (backend MIN_TREND_STUDENTS). */
export const SMALL_GROUP = 3;

/** Text colour for links and disclosures: the one accent (6.1:1 on white). Prefer `link` from components/ui. */
export const linkText = "text-primary";

/** Relative ages are for the last week only; older ones are written as the day ("27 Nov"). */
const RELATIVE_DAYS = 7;

/** "27 Nov": the day a number of days ago. */
function dayAgo(days: number): string {
  return new Date(Date.now() - days * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short" }).replace(" ", "\u00a0");
}

/**
 * Normalise middle-dot captions. A wait of a week or
 * more ("Oldest waiting 12 days") becomes the day it started ("Oldest waiting since 27 Nov").
 */
export function plain(text: string | null | undefined): string {
  return (text ?? "")
    .replace(/\s+·\s+/g, " · ")
    .replace(/\bwaiting (\d+) days\b/gi, (m, n: string) => (Number(n) >= RELATIVE_DAYS ? `waiting since ${dayAgo(Number(n))}` : m))
    .replace(/\bRs (?=\d)/g, "Rs\u00a0")
    .replace(/\b(\d{1,2}) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, "$1\u00a0$2");
}

/**
 * "3 days" / "2 d" / "10 h" from a fractional day count (half-up, like the backend). A week or more
 * is written as the day instead: "since 27 Nov" ("from 27 Nov" in the short form).
 */
export function ageText(days: number | null | undefined, short = false): string {
  const d = numOrNull(days);
  if (d === null) return "—";
  if (Math.round(d) >= RELATIVE_DAYS) return `${short ? "from" : "since"} ${dayAgo(d)}`;
  if (d < 1) {
    const h = Math.round(d * 24);
    if (h === 0) return short ? "<1 h" : "under an hour";
    return short ? `${h} h` : `${h} hour${h === 1 ? "" : "s"}`;
  }
  const n = Math.round(d);
  return short ? `${n} d` : `${n} day${n === 1 ? "" : "s"}`;
}

/** Signed change, always 1 dp: "+6.1", "+10.0", "−0.4" (typographic minus), "0.0". */
export function signed1(value: number | null | undefined): string {
  const v = numOrNull(value);
  if (v === null) return "—";
  const text = Math.abs(v).toFixed(1);
  if (text === "0.0") return text;
  return v > 0 ? `+${text}` : `${MINUS}${text}`;
}

/** Always 1 dp: "5.0", "3.3" ("—" when unknown). */
export function fixed1(value: number | null | undefined): string {
  const v = numOrNull(value);
  return v === null ? "—" : v.toFixed(1);
}

/** Signed change in points with an arrow icon when it is 5 or more either way; the sign is in the text. */
export function ChangeText({
  value,
  suffix = " pts",
  className,
  title,
}: {
  value: number | null | undefined;
  suffix?: string;
  className?: string;
  title?: string;
}) {
  const v = numOrNull(value);
  if (v === null) return <span className="text-fg-muted">—</span>;
  // Same rule as Students and Cohort: 5 points either way is a change; less is steady (no colour).
  const up = v >= 5;
  const down = v <= -5;
  const Icon = up ? ArrowUpRight : down ? ArrowDownRight : null;
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center gap-0.5 whitespace-nowrap tabular-nums",
        up ? "text-success" : down ? "text-danger" : "text-fg-muted",
        className,
      )}
    >
      {Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden /> : null}
      {signed1(v)}
      {suffix}
    </span>
  );
}

/** Quiet "Small group" tag for figures from fewer than 3 (or 5) students. */
export function SmallGroupTag({ n, label = "Small group" }: { n?: number; label?: string }) {
  return (
    <Tag
      tone="neutral"
      className="font-normal"
      title={n !== undefined ? `Only ${n} student${n === 1 ? "" : "s"}: read with care` : undefined}
    >
      {label.charAt(0).toUpperCase() + label.slice(1)}
    </Tag>
  );
}

/** "Sample" when the whole batch is sample data and its name does not already say so; "Mixed" when live and sample rows sit together. */
export function BatchDataTag({ summary }: { summary: BatchSummary }) {
  const demo = summary.demo_count ?? (summary.is_demo ? 1 : 0);
  const live = summary.real_count ?? 0;
  if (demo > 0 && live > 0) {
    return (
      <Tag
        tone="neutral"
        title={`${live} live sheet${live === 1 ? "" : "s"} and ${demo} sample sheet${demo === 1 ? "" : "s"} in this batch`}
      >
        Mixed
      </Tag>
    );
  }
  if (summary.is_demo && !/sample|demo/i.test(summary.batch.name)) {
    return (
      <Tag title="Sample batch: synthetic records" tone="neutral">
        Sample
      </Tag>
    );
  }
  return null;
}

/** Text button that shows / hides a region (aria-expanded + aria-controls). */
export function Disclosure({
  open,
  onToggle,
  controls,
  children,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  controls: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={cn(
        "-ml-1 inline-flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-control px-1 text-left text-dense font-semibold text-primary transition-colors duration-150 ease-out hover:bg-primary-soft hover:text-primary-hover sm:min-h-9",
        focusRing,
        className,
      )}
    >
      <ChevronDown
        className={cn("size-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
        strokeWidth={1.75}
        aria-hidden
      />
      <span className="min-w-0 break-words">{children}</span>
    </button>
  );
}

/** Fill class for a subject's inline bar (the chart series colours; the colour follows the subject). */
export function subjectFill(subject: string | null | undefined): string {
  const s = (subject ?? "").toLowerCase();
  if (s.startsWith("phys")) return "bg-series-1";
  if (s.startsWith("chem")) return "bg-series-2";
  if (s.startsWith("zoo")) return "bg-series-4";
  if (s.startsWith("bot") || s.startsWith("bio")) return "bg-series-3";
  return "bg-series-context";
}

/** Inline mastery bar (0-100): a 6 px track, the fill, and the value as text beside it. */
export function MasteryBar({ value, barClass }: { value: number; barClass: string }) {
  const width = Math.min(100, Math.max(0, value));
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="h-[9px] w-16 shrink-0 overflow-hidden rounded-control bg-border sm:w-24" aria-hidden>
        <span className={cn("block h-full rounded-tag", barClass)} style={{ width: `${width}%` }} />
      </span>
      <span className="w-9 text-right text-dense tabular-nums text-fg">{fmt(value, 0)}%</span>
    </span>
  );
}

/** "28 Oct – 27 Nov 2026" from two ISO dates (year once when both share it). */
export function periodText(first: string | null | undefined, last: string | null | undefined): string | null {
  if (!first || !last) return null;
  const a = new Date(`${first.slice(0, 10)}T00:00:00`);
  const b = new Date(`${last.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
  const sameYear = a.getFullYear() === b.getFullYear();
  const left = a.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).replace(" ", "\u00a0");
  const right = b.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }).replace(" ", "\u00a0");
  return first.slice(0, 10) === last.slice(0, 10) ? right : `${left} – ${right}`;
}

/** "06:35" from an ISO datetime. */
export function clockText(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "27 Nov" from an ISO date or datetime. */
export function dayText(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }).replace(" ", "\u00a0");
}

/** "Today", "Yesterday", "3 days ago", then the day ("27 Nov") once a week has passed. */
export function agoText(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return "—";
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(d)) / 86_400_000);
  return days < 1 ? "Today" : days === 1 ? "Yesterday" : days < RELATIVE_DAYS ? `${days} days ago` : dayText(iso);
}

/** Link classes shared by the owner tables (the shared accent link). */
export const linkCls = link;

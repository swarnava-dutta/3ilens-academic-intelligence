"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, BadgeCheck, MessageCircle, Search, SlidersHorizontal, Users } from "lucide-react";
import { UrgencyBadge, URGENCY_LABELS } from "@/components/shared/urgency-badge";
import { btn, EmptyState, field, label as labelCls, link, nameLink, Panel, Tag, td, th, tr } from "@/components/ui";
import { pct1, plural } from "@/lib/format";
import type { Cohort, CohortStudentRow, Urgency } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CHIP, CHIP_OFF, CHIP_ON, FOCUS_RING, formatNumber, lost, reportHref, RETEACH_LINE, changeText, signed1 } from "./format";
import { ReleaseDialog, type ReleaseTarget } from "./release-dialog";
import type { CohortParams, ParamPatch } from "./url";

const EDGE = 5;
const SPLIT_OVER = 15;

type SortKey = "pct" | "name" | "change" | "attempted" | "wrong";

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick} className={cn(CHIP, pressed ? CHIP_ON : CHIP_OFF)}>
      {children}
    </button>
  );
}

function ChangeText({ row, prevName }: { row: CohortStudentRow; prevName: string | null }) {
  if (!prevName) return null;
  if (row.change_pts === null) {
    return <span className="text-fg-muted">{row.prev_pct === null ? "not sat" : "not comparable"}</span>;
  }
  const v = row.change_pts;
  return (
    <span className={cn("tabular-nums", changeText(v))}>{signed1(v)}</span>
  );
}

/**
 * The rows to show when a long list is cut to its top and bottom: each block is extended to every
 * row tied with its edge, so equal ranks are never split. null = show everything.
 */
function topAndBottom<T>(rows: T[], value: (row: T) => number | null): { top: T[]; bottom: T[] } | null {
  if (rows.length <= SPLIT_OVER) return null;
  let end = EDGE;
  while (end < rows.length && value(rows[end]) === value(rows[end - 1])) end += 1;
  let start = rows.length - EDGE;
  while (start > 0 && value(rows[start - 1]) === value(rows[start])) start -= 1;
  if (start - end < 2) return null; // hiding one row saves nothing
  return { top: rows.slice(0, end), bottom: rows.slice(start) };
}

/**
 * Students tab: urgency and release toggles, a chapter filter and a name search on the canvas, then
 * the student table in a panel (sortable; a column every row shares is said once above instead).
 */
export function StudentsTab({
  cohort,
  params,
  update,
  onWhatsApp,
  onReleased,
}: {
  cohort: Cohort;
  params: CohortParams;
  update: (patch: ParamPatch) => void;
  onWhatsApp: (ids: number[], names: Map<number, string>) => void;
  onReleased: (count: number) => void;
}) {
  const staff = useStaffRoutes();
  const rows = useMemo(() => cohort.students_view ?? [], [cohort.students_view]);
  const sitting = cohort.scope?.mode === "sitting";
  const prevName = sitting ? cohort.previous?.short_name ?? null : null;
  const hasPrev = prevName !== null;
  const hasMcq = rows.some((r) => r.mcq_count > 0);
  const counts = cohort.urgency_counts;
  const provisional = cohort.release_counts?.provisional ?? rows.filter((r) => r.release_status !== "RELEASED").length;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "pct", dir: -1 });
  const [showAll, setShowAll] = useState(false);
  const [edgeOnly, setEdgeOnly] = useState(false);
  const [releasing, setReleasing] = useState<ReleaseTarget[] | null>(null);

  const chapterOptions = (cohort.chapters ?? [])
    .filter((c) => !c.subject_level && c.below_60 > 0)
    .sort((a, b) => a.topic.localeCompare(b.topic));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const chapter = params.chapter?.toLowerCase() ?? null;
    return rows.filter((r) => {
      if (params.urgency && r.urgency !== params.urgency) return false;
      if (params.notReleased && r.release_status === "RELEASED") return false;
      if (q && !r.student_name.toLowerCase().includes(q)) return false;
      if (chapter && !r.topics.some((t) => t.topic.toLowerCase() === chapter && t.mastery < RETEACH_LINE)) return false;
      return true;
    });
  }, [rows, query, params.urgency, params.notReleased, params.chapter]);

  const sorted = useMemo(() => {
    const value = (r: CohortStudentRow): number | string => {
      switch (sort.key) {
        case "name":
          return r.student_name.toLowerCase();
        case "change":
          return r.change_pts ?? -Infinity;
        case "attempted":
          return r.attempted;
        case "wrong":
          return r.negative_marks;
        default:
          return r.pct;
      }
    };
    return [...filtered].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return cmp * sort.dir || a.rank - b.rank;
    });
  }, [filtered, sort]);

  const anyFilter = Boolean(params.urgency || params.notReleased || params.chapter || query.trim());
  // Top and bottom only make sense on a ranked order (by % or by change), never A-Z.
  const ranked = sort.key === "pct" || sort.key === "change";
  const cut =
    edgeOnly && !anyFilter && !showAll && ranked ? topAndBottom(sorted, (r) => (sort.key === "change" ? r.change_pts : r.pct)) : null;
  const shown = cut ? [...cut.top, ...cut.bottom] : showAll ? sorted : sorted.slice(0, 5);
  const gapAt = cut ? cut.top.length : -1;
  const hidden = sorted.length - shown.length;
  const toRelease = filtered.filter((r) => r.release_status !== "RELEASED");

  // A column every row shares says nothing per row: drop it and say it once in the description.
  const urgencies = new Set(shown.map((r) => r.urgency));
  const oneUrgency = shown.length > 0 && urgencies.size === 1 ? shown[0].urgency : null;
  const released = shown.filter((r) => r.release_status === "RELEASED").length;
  const sameRelease = shown.length > 0 && (released === 0 || released === shown.length);

  function header(key: SortKey, text: string, align: "left" | "right" = "right") {
    const active = sort.key === key;
    return (
      <th
        scope="col"
        aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
        className={cn(th, align === "right" && "text-right")}
      >
        <button
          type="button"
          onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "name" ? 1 : -1 }))}
          className={cn("inline-flex min-h-11 items-center gap-0.5 rounded-tag hover:text-heading sm:min-h-0", FOCUS_RING, active && "text-heading")}
        >
          {text}
          {active ? (
            sort.dir === 1 ? (
              <ArrowUp className="size-3" strokeWidth={1.75} aria-hidden />
            ) : (
              <ArrowDown className="size-3" strokeWidth={1.75} aria-hidden />
            )
          ) : null}
        </button>
      </th>
    );
  }

  const names = new Map(filtered.map((r) => [r.submission_id, r.student_name]));
  const levels: Urgency[] = ["at_risk", "needs_attention", "on_track"];
  const colSpan =
    2 + (sitting ? 1 : 0) + (hasPrev ? 1 : 0) + (hasMcq ? 2 : 0) + (oneUrgency ? 0 : 1) + (sameRelease ? 0 : 1);
  const gapButton = (
    <button type="button" onClick={() => setShowAll(true)} className={cn(link, "text-xs")}>
      View All ({hidden} More)
    </button>
  );
  const description = [
    sitting ? "One graded sheet each" : "Latest graded paper each · By percentage",
    oneUrgency ? `all ${URGENCY_LABELS[oneUrgency].toLowerCase()}` : "",
    sameRelease ? (released ? "all reports released" : "no report released yet") : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-4">
      <Panel icon={SlidersHorizontal} title="Student Filters" bodyClassName="demo-filters flex min-w-0 flex-col gap-3 min-[1101px]:flex-row min-[1101px]:flex-wrap min-[1101px]:items-end min-[1101px]:justify-between [&_select]:bg-control">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div role="group" aria-label="Filter students" className="flex flex-wrap items-center gap-2">
            <Chip pressed={!params.urgency} onClick={() => update({ urgency: null })}>
              All <span className="font-normal tabular-nums">{rows.length}</span>
            </Chip>
            {levels
              .filter((u) => counts[u] > 0 || params.urgency === u)
              .map((u) => (
                <Chip key={u} pressed={params.urgency === u} onClick={() => update({ urgency: params.urgency === u ? null : u })}>
                  {URGENCY_LABELS[u]} <span className="font-normal tabular-nums">{counts[u]}</span>
                </Chip>
              ))}
            {provisional > 0 || params.notReleased ? (
              <Chip pressed={params.notReleased} onClick={() => update({ release: params.notReleased ? null : "provisional" })}>
                Not released <span className="font-normal tabular-nums">{provisional}</span>
              </Chip>
            ) : null}
          </div>
          {chapterOptions.length ? (
            <label className="flex min-w-0 flex-col gap-1 sm:w-64">
              <span className={labelCls}>Below {RETEACH_LINE}% in</span>
              <select value={params.chapter ?? ""} onChange={(e) => update({ topic: e.target.value || null })} className={field}>
                <option value="">Any chapter</option>
                {chapterOptions.map((c) => (
                  <option key={c.topic} value={c.topic}>
                    {c.topic} ({c.below_60})
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="flex min-w-0 flex-col gap-1 sm:w-56">
            <span className={labelCls}>Search by name</span>
            <span className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted"
                strokeWidth={1.75}
                aria-hidden
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Student name"
                className={cn(field, "pl-9")}
              />
            </span>
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => onWhatsApp(filtered.map((r) => r.submission_id), names)}
            className={cn(btn.secondary, "h-auto min-h-11 whitespace-normal py-1.5 text-left sm:min-h-9")}
          >
            <MessageCircle className="size-4" strokeWidth={1.75} aria-hidden />
            Send {anyFilter ? "these " : filtered.length > 1 ? "all " : ""}
            {plural(filtered.length, "report")} on WhatsApp
            <span className="font-normal text-fg-muted">(simulated)</span>
          </button>
          {params.notReleased && toRelease.length ? (
            <button
              type="button"
              onClick={() =>
                setReleasing(toRelease.map((r) => ({ submission_id: r.submission_id, student_name: r.student_name, pct: r.pct })))
              }
              className={btn.primary}
            >
              <BadgeCheck className="size-4" strokeWidth={1.75} aria-hidden />
              Release {plural(toRelease.length, "report")}
            </button>
          ) : null}
        </div>
      </Panel>

      <Panel icon={Users}
        title="Individual student view · scoped evidence"
        description={`${plural(filtered.length, "student")} of ${rows.length} · ${description}`}
        flush={filtered.length > 0}
        bodyClassName="max-w-full overflow-x-auto"
        action={
          sorted.length > 5 ? (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" aria-expanded={showAll} onClick={() => { setEdgeOnly(false); setShowAll((v) => !v); }} className={cn(link, "min-h-11 sm:min-h-0")}>
                {showAll ? "Show Top 5" : `View All ${sorted.length}`}
              </button>
              {!anyFilter && ranked && sorted.length > SPLIT_OVER ? <button type="button" aria-pressed={edgeOnly} onClick={() => { setShowAll(false); setEdgeOnly((v) => !v); }} className={cn(link, "min-h-11 sm:min-h-0")}>{edgeOnly ? "Show Top 5" : "Top & Bottom"}</button> : null}
            </div>
          ) : null
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            title="No student matches these filters."
            action={
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  update({ urgency: null, release: null, topic: null });
                }}
                className={btn.secondary}
              >
                Clear the filters
              </button>
            }
          />
        ) : (
          <>
            {/* Tablet and desktop */}
            <table className="hidden w-full border-collapse sm:table">
              <caption className="sr-only">Students in this view, one row each</caption>
              <thead>
                <tr>
                  {header("name", "Student", "left")}
                  {sitting ? (
                    <th scope="col" className={cn(th, "text-right")}>
                      Marks
                    </th>
                  ) : null}
                  {header("pct", "Observed score")}
                  {hasPrev ? header("change", `vs ${prevName}`) : null}
                  {hasMcq ? header("attempted", "Attempted") : null}
                  {hasMcq ? header("wrong", "Lost") : null}
                  <th scope="col" className={cn(th, "hidden lg:table-cell")}>
                    Weakest chapter
                  </th>
                  {oneUrgency ? null : (
                    <th scope="col" className={th}>
                      Urgency
                    </th>
                  )}
                  {sameRelease ? null : (
                    <th scope="col" className={th}>
                      Report
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {shown.map((r, i) => (
                  <Fragment key={r.submission_id}>
                    {i === gapAt ? (
                      <tr className="border-b border-line-soft">
                        <td colSpan={colSpan + 1} className="bg-canvas px-3 py-1.5 text-center">
                          {gapButton}
                        </td>
                      </tr>
                    ) : null}
                    <tr className={tr}>
                      <th scope="row" className={cn(td, "text-left font-normal")}>
                        <Link href={reportHref(staff, r.submission_id)} className={cn(nameLink, "block max-w-56 truncate")}>
                          {r.student_name}
                        </Link>
                      </th>
                      {sitting ? (
                        <td className={cn(td, "text-right whitespace-nowrap text-fg-muted")}>
                          {formatNumber(r.score)}/{formatNumber(r.total_marks)}
                        </td>
                      ) : null}
                      <td className={cn(td, "text-right font-medium text-heading")}>{pct1(r.pct)}</td>
                      {hasPrev ? (
                        <td className={cn(td, "text-right")}>
                          <ChangeText row={r} prevName={prevName} />
                        </td>
                      ) : null}
                      {hasMcq ? (
                        <td className={cn(td, "text-right whitespace-nowrap")}>
                          {r.mcq_count ? `${r.attempted}/${r.mcq_count}` : "—"}
                        </td>
                      ) : null}
                      {hasMcq ? (
                        <td
                          className={cn(td, "text-right")}
                          title={r.mcq_count ? `${plural(r.wrong, "wrong answer")}, ${lost(r.negative_marks)} marks` : undefined}
                        >
                          {r.mcq_count ? lost(r.negative_marks) : "—"}
                        </td>
                      ) : null}
                      <td className={cn(td, "hidden text-fg lg:table-cell")} title={r.weakest_topic ?? undefined}>
                        <span className="block max-w-64 truncate">{r.weakest_topic ?? "—"}</span>
                      </td>
                      {oneUrgency ? null : (
                        <td className={td}>
                          <UrgencyBadge urgency={r.urgency} reasons={r.reasons} size="sm" />
                        </td>
                      )}
                      {sameRelease ? null : (
                        <td className={cn(td, "whitespace-nowrap")}>
                          {r.release_status === "RELEASED" ? (
                            <Tag tone="ok">Released</Tag>
                          ) : (
                            <Link href={reportHref(staff, r.submission_id, "#release-gate")} className={link}>
                              Review<span className="sr-only"> and release {r.student_name}&apos;s report</span>
                            </Link>
                          )}
                        </td>
                      )}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>

            {/* Phone: two lines per student */}
            <ul className="divide-y divide-line-soft sm:hidden">
              {shown.map((r, i) => (
                <li key={r.submission_id}>
                  {i === gapAt ? <p className="bg-canvas py-1.5 text-center">{gapButton}</p> : null}
                  <div className="px-4 py-2.5">
                    <div className="flex items-baseline gap-3">
                      <Link href={reportHref(staff, r.submission_id)} className={cn(nameLink, "min-w-0 flex-1 truncate text-sm")}>
                        {r.student_name}
                      </Link>
                      <span className="text-sm font-medium tabular-nums text-heading"><span className="sr-only">Observed score </span>{pct1(r.pct)}</span>
                      {oneUrgency ? null : <UrgencyBadge urgency={r.urgency} reasons={r.reasons} size="sm" />}
                    </div>
                    <p className="mt-0.5 text-xs tabular-nums text-fg-muted">
                      {[
                        hasPrev
                          ? r.change_pts === null
                            ? r.prev_pct === null
                              ? `did not sit ${prevName}`
                              : `not comparable with ${prevName}`
                            : `${signed1(r.change_pts)} pts since ${prevName}`
                          : "",
                        r.mcq_count ? `${r.attempted}/${r.mcq_count} attempted` : "",
                        r.weakest_topic ? `weakest: ${r.weakest_topic}` : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {r.release_status !== "RELEASED" && params.notReleased ? (
                      <Link href={reportHref(staff, r.submission_id, "#release-gate")} className={cn(link, "mt-1 inline-block text-xs")}>
                        Review and release
                      </Link>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Panel>
      <ReleaseDialog
        rows={releasing}
        isDemo={(cohort.scope?.demo_sheets ?? cohort.demo_count ?? 0) > 0}
        onClose={() => setReleasing(null)}
        onReleased={(count) => {
          if (count > 0) setReleasing(null);
          onReleased(count);
        }}
      />
    </div>
  );
}

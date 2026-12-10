"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { ChevronRight, Users } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Sparkline } from "@/components/charts/sparkline";
import { UrgencyBadge } from "@/components/shared/urgency-badge";
import { useSession } from "@/components/shell/session-context";
import { Panel } from "@/components/ui/panel";
import { focusRing, nameLink, tag, th, tr } from "@/components/ui/styles";
import { pct1, plural } from "@/lib/format";
import type { RosterPending, RosterRow, SubmissionStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ActionStatus, DeltaChip, NameTags, type DemoTag } from "./bits";
import {
  fmtDay,
  fmtMarks,
  looksLikeFileName,
  marksWord,
  pct0,
  previousKind,
  reportHref,
  rowKey,
  shortLabel,
  shortOf,
  shortReason,
  SMALL_TEST_QUESTIONS,
  testLabel,
  URGENCY_COLOR,
  WEAK_MASTERY,
  weakestTopic,
  whyFirst,
} from "./format";

const TD = "px-3 py-2.5 align-top text-dense text-fg";
const LINK_TAG = cn("underline-offset-2 hover:underline", focusRing);

export function RosterStudentRow({ student, children, highlighted = false, studentClassName }: {
  student: ReactNode; children: ReactNode; highlighted?: boolean; studentClassName?: string;
}) {
  return <tr className={cn(tr, "print:break-inside-avoid", highlighted && "bg-primary-soft/30")}>
    <th scope="row" className={cn(TD, "text-left font-normal", studentClassName)}>{student}</th>
    {children}
  </tr>;
}

const PENDING_NOTE: Record<SubmissionStatus, string> = {
  HUMAN_REVIEW_REQUIRED: "Needs your check, open the sheet",
  FAILED: "Processing failed, open the sheet to retry",
  PROCESSING: "Being marked now",
  PENDING: "Queued for marking",
  COMPLETED: "Graded result unavailable, open the sheet",
};

const WAITING_WORD: Record<SubmissionStatus, string> = {
  HUMAN_REVIEW_REQUIRED: "Needs your check",
  FAILED: "failed",
  PROCESSING: "being marked",
  PENDING: "queued",
  COMPLETED: "not readable",
};

export type RosterDetail = "technique" | "release" | "waiting" | null;

interface RosterTableProps {
  rows: RosterRow[];
  /** Which group gets the inline tag (the minority of real vs demo records), or none. */
  tag: DemoTag;
  /** Test names with 2+ versions in scope (their version is shown). */
  versioned: Set<string>;
  onOpen: (row: RosterRow, opener: HTMLElement) => void;
  onLog: (row: RosterRow) => void;
  /** Extra line under the latest paper for the active view. */
  detail?: RosterDetail;
  caption: string;
}

/** Exam-technique line in the report's words: "Skipping too many: 47 of 178 blank, −26 marks to
 * wrong answers" (the risky chapters are listed in the student's drawer). */
function techniqueText(row: RosterRow): string | null {
  const nm = row.negative_marking;
  if (!nm) return row.latest ? "No negatively marked MCQs" : null;
  const lead =
    nm.verdict === "guessing" ? "Wrong answers costing marks" : nm.verdict === "skipping" ? "Skipping too many" : "Strategy working";
  return `${lead}: ${nm.blank} of ${nm.items} blank, −${marksWord(nm.marks_lost)} to wrong answers`;
}

function releaseText(row: RosterRow): string | null {
  if (!row.latest) return null;
  return row.latest.release_status === "RELEASED" ? "Released" : "Ready to release";
}

function WaitingLinks({ waiting }: { waiting: RosterPending[] }) {
  const staff = useStaffRoutes();
  if (waiting.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {waiting.slice(0, 3).map((w) => (
        <Link key={w.submission_id} href={reportHref(staff, w.submission_id)} className={cn(tag("warn"), LINK_TAG)}>
          Sheet {WAITING_WORD[w.status]}, uploaded {fmtDay(w.date)}
        </Link>
      ))}
      {waiting.length > 3 ? <span className="text-xs text-fg-muted">and {waiting.length - 3} more</span> : null}
    </span>
  );
}

function DetailLine({ row, detail }: { row: RosterRow; detail: RosterDetail }) {
  if (detail === "waiting") {
    // The newest pending sheet already has its own tag below the paper.
    const rest = row.waiting.filter((w) => w.submission_id !== row.pending?.submission_id);
    return <WaitingLinks waiting={rest} />;
  }
  const text = detail === "technique" ? techniqueText(row) : detail === "release" ? releaseText(row) : null;
  if (!text) return null;
  const warn =
    detail === "technique"
      ? row.negative_marking?.verdict === "guessing" || row.negative_marking?.verdict === "skipping"
      : row.latest?.release_status !== "RELEASED";
  return <p className={cn("mt-0.5 text-xs", warn ? "text-warning" : "text-fg-muted")}>{text}</p>;
}

function weakestLine(row: RosterRow) {
  const w = weakestTopic(row);
  return w ? { weakest: w.topic, more: w.more } : null;
}

/** Tooltip for the change: the paper it is measured against, or why it is not a trend. */
export function trendTitle(row: RosterRow): string | undefined {
  const prev = row.previous;
  if (!prev) return "First paper: the trend appears after the next one";
  const latest = row.latest;
  if (!prev.comparable && latest) {
    return (
      `Not a trend: ${previousKind(prev)} is a different kind of test from ${shortOf(latest)} ` +
      `(${latest.questions} questions, ${fmtMarks(latest.total_marks)} marks). Earlier score ${pct1(prev.pct)}, uploaded ${fmtDay(prev.date)}.`
    );
  }
  return `Against ${shortOf(prev)} (uploaded ${fmtDay(prev.date)}, ${fmtMarks(prev.total_marks)} marks): ${pct1(prev.pct)}`;
}

function trendSentence(row: RosterRow): string {
  if (!row.latest || !row.previous || row.delta_pct === null) return "First paper.";
  if (!row.previous.comparable) return "The earlier paper is a different kind of test, so there is no trend.";
  const dir = row.delta_pct > 0 ? "up" : row.delta_pct < 0 ? "down" : "unchanged,";
  return `Score ${pct1(row.previous.pct)} to ${pct1(row.latest.pct)}, ${dir} ${Math.abs(row.delta_pct).toFixed(1)} points.`;
}

function NewerTags({ row }: { row: RosterRow }) {
  const staff = useStaffRoutes();
  const newer = row.newer;
  const pending = row.pending;
  if (!newer && !pending) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      {newer ? (
        <Link
          href={reportHref(staff, newer.submission_id)}
          className={cn(tag("neutral"), LINK_TAG)}
          title={`${newer.test_name}, uploaded ${fmtDay(newer.date)}, outside the current batch or test filter`}
        >
          Newer: {shortOf(newer)} {pct0(newer.pct)} (outside filter)
        </Link>
      ) : null}
      {pending ? (
        <Link href={reportHref(staff, pending.submission_id)} className={cn(tag("warn"), LINK_TAG)}>
          Newer sheet {WAITING_WORD[pending.status]}
        </Link>
      ) : null}
    </span>
  );
}

function PaperCell({ row, versioned }: { row: RosterRow; versioned: Set<string> }) {
  const latest = row.latest;
  if (!latest) return null;
  return (
    <>
      <p
        className="line-clamp-2 break-words font-medium text-fg"
        title={`${latest.test_name} ${latest.test_version}, uploaded ${fmtDay(latest.date)}`.trim()}
      >
        {shortLabel(latest, versioned)}
      </p>
      <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs tabular-nums text-fg-muted">
        {fmtDay(latest.date)}, {plural(latest.questions, "question")}
        {latest.questions < SMALL_TEST_QUESTIONS ? <span className={tag("warn")}>Small test</span> : null}
      </p>
    </>
  );
}

function WeakestCell({ row }: { row: RosterRow }) {
  const w = weakestLine(row);
  if (!w) return <span className="text-fg-muted">—</span>;
  const whole = w.weakest.subject_level ? ", whole-subject score (the paper had no chapter tags)" : "";
  return (
    <div>
      <p
        className="line-clamp-2 min-w-0 break-words"
        title={`${w.weakest.topic} (${w.weakest.subject}), ${plural(w.weakest.n, "question")}${whole}`}
      >
        {w.weakest.topic}
      </p>
      <p className="mt-0.5 whitespace-nowrap text-xs tabular-nums text-fg-muted">
        {pct0(w.weakest.mastery)}
        {w.more > 0 ? ` · ${w.more} more below ${WEAK_MASTERY}%` : ""}
      </p>
    </div>
  );
}

function NameButton({ row, onOpen }: { row: RosterRow; onOpen: RosterTableProps["onOpen"] }) {
  return (
    <button type="button" onClick={(e) => onOpen(row, e.currentTarget)} className={cn(nameLink, "line-clamp-2 max-w-full break-words text-left text-sm")} title={row.student_name}>
      {row.student_name}
    </button>
  );
}

function PendingNote({ row }: { row: RosterRow }) {
  const staff = useStaffRoutes();
  if (!row.pending) {
    return <span className="text-fg-muted">No graded paper yet (oral check only).</span>;
  }
  return (
    <Link
      href={reportHref(staff, row.pending.submission_id)}
      className={cn("inline-flex items-center gap-1 rounded-tag font-medium text-warning underline-offset-2 hover:underline", focusRing)}
    >
      {PENDING_NOTE[row.pending.status]}
      <span className="font-normal text-fg-muted">, uploaded {fmtDay(row.pending.date)}</span>
      <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden />
    </Link>
  );
}

/** Columns whose value is the same on every row are dropped and said once above the table (and a
 * status reason shared by every row is said there too). */
type Shown = { paper: boolean; status: boolean; reason: boolean };

function uniform(rows: RosterRow[], versioned: Set<string>) {
  const graded = rows.filter((r) => r.latest);
  const all = rows.length > 1 && graded.length === rows.length;
  const first = graded[0]?.latest ?? null;
  const samePaper =
    all && !!first && graded.every((r) => r.latest?.test_name === first.test_name && r.latest?.test_version === first.test_version);
  const sameStatus = all && !!first && graded.every((r) => r.latest?.urgency === first.urgency);
  const reasons = graded.map(shortReason);
  const sameReason = sameStatus && reasons.every((r) => r === reasons[0]) ? reasons[0] : "";
  const notes: string[] = [];
  if (samePaper && first) {
    notes.push(
      `Latest paper for all ${rows.length}: ${testLabel(first.test_name, first.test_version, versioned)}, ${plural(first.questions, "question")}.`,
    );
  }
  return { shown: { paper: !samePaper, status: !sameStatus, reason: !sameReason } as Shown, note: notes.join(" ") };
}

function TableRow({
  row,
  tag: which,
  versioned,
  onOpen,
  onLog,
  detail = null,
  shown,
  track,
}: { row: RosterRow; shown: Shown; track: string } & Omit<RosterTableProps, "rows" | "caption">) {
  const latest = row.latest;
  const w = weakestLine(row);
  const reason = shortReason(row);
  // Columns after the student one, below 1280 px and from 1280 px (change and weakest join there).
  const span = 2 + Number(shown.paper) + Number(shown.status);
  return (
    <RosterStudentRow highlighted={row.priority.tier !== null} student={
        <div className="flex min-w-0 flex-col items-start gap-0.5">
          <div className="flex max-w-full min-w-0 items-center">
            <NameButton row={row} onOpen={onOpen} />
            <NameTags row={row} tag={which} fileName={looksLikeFileName(row.student_name)} />
          </div>
          <p className="max-w-full truncate text-xs text-fg-muted" title={`${row.student_ref} · ${row.batch.name} · ${track}`}>
            <span className="font-mono">{row.student_ref}</span> · {row.batch.name}
            <span className="hidden xl:inline print:hidden"> · {track}</span>
          </p>
          {row.priority.tier !== null ? <p className="max-w-full break-words text-xs text-fg"><span className="font-semibold">Why first: </span>{whyFirst(row)}</p> : null}
          {w ? (
            <p className="line-clamp-2 max-w-full break-words text-xs text-fg-muted xl:hidden print:hidden" title={w.weakest.topic}>
              Weakest: {w.weakest.topic} {pct0(w.weakest.mastery)}
              {w.more > 0 ? `, ${w.more} more` : ""}
            </p>
          ) : null}
          {shown.paper ? null : (
            <>
              <DetailLine row={row} detail={detail} />
              <NewerTags row={row} />
            </>
          )}
        </div>
      }>
      <td className={cn(TD, "hidden lg:table-cell xl:hidden print:table-cell")}>{track}</td>
      {latest ? (
        <>
          {shown.paper ? (
            <td className={TD}>
              <PaperCell row={row} versioned={versioned} />
              <DetailLine row={row} detail={detail} />
              <NewerTags row={row} />
            </td>
          ) : null}
          <td className={cn(TD, "text-right tabular-nums")}>
            <p className="whitespace-nowrap text-sm font-semibold text-heading">
              {fmtMarks(latest.score)}
              <span className="font-normal text-fg-muted">/{fmtMarks(latest.total_marks)}</span>
            </p>
            <p className="text-xs text-fg-muted">{pct0(latest.pct)}</p>
            <DeltaChip delta={row.delta_pct} trend={row.trend} title={trendTitle(row)} className="mt-0.5 xl:hidden print:hidden" />
            {!shown.status && shown.reason && reason ? <p className="mt-0.5 text-xs text-warning">{reason}</p> : null}
          </td>
          <td className={cn(TD, "hidden xl:table-cell print:table-cell")} title={trendTitle(row)}>
            <div className="flex items-center gap-2">
              {row.spark.length >= 3 ? (
                <Sparkline values={row.spark.map((p) => p.pct)} lastColor={URGENCY_COLOR[latest.urgency]} width={52} />
              ) : null}
              <DeltaChip delta={row.delta_pct} trend={row.trend} />
            </div>
            <span className="sr-only">{trendSentence(row)}</span>
          </td>
          {shown.status ? (
            <td className={TD}>
              <UrgencyBadge urgency={latest.urgency} reasons={latest.urgency_reasons} size="sm" />
              {reason ? <p className="mt-1 text-xs text-warning">{reason}</p> : null}
            </td>
          ) : null}
          <td className={cn(TD, "hidden xl:table-cell print:table-cell")}>
            <WeakestCell row={row} />
          </td>
          <td className={TD}>
            <ActionStatus row={row} onLog={() => onLog(row)} />
          </td>
        </>
      ) : (
        <>
          <td colSpan={span} className={cn(TD, "xl:hidden print:hidden")}>
            <PendingNote row={row} />
          </td>
          <td colSpan={span + 2} className={cn(TD, "hidden xl:table-cell print:table-cell")}>
            <PendingNote row={row} />
          </td>
        </>
      )}
    </RosterStudentRow>
  );
}

function MobileCard({
  row,
  tag: which,
  versioned,
  onOpen,
  onLog,
  detail = null,
  shown,
}: { row: RosterRow; shown: Shown } & Omit<RosterTableProps, "rows" | "caption">) {
  const latest = row.latest;
  const w = weakestLine(row);
  const reason = shortReason(row);
  return (
    <li className={cn("border-b border-border-soft last:border-b-0", row.priority.tier !== null && "bg-primary-soft/30")}>
      <button
        type="button"
        onClick={(e) => onOpen(row, e.currentTarget)}
        className="block w-full px-4 py-3 text-left transition-colors duration-150 ease-out hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      >
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="flex min-w-0 items-center">
              <span className="line-clamp-2 min-w-0 break-words text-sm font-medium text-heading" title={row.student_name}>{row.student_name}</span>
              <NameTags row={row} tag={which} fileName={looksLikeFileName(row.student_name)} />
            </span>
            <span className="block truncate text-xs text-fg-muted" title={`${row.student_ref}, ${row.batch.name}`}>
              <span className="font-mono">{row.student_ref}</span>, {row.batch.name}
            </span>
          </span>
          {latest ? (
            <span className="shrink-0 whitespace-nowrap text-right tabular-nums">
              <span className="block text-sm font-semibold text-heading">
                {fmtMarks(latest.score)}
                <span className="font-normal text-fg-muted">/{fmtMarks(latest.total_marks)}</span>
              </span>
              <span className="block text-xs text-fg-muted">{pct0(latest.pct)}</span>
            </span>
          ) : (
            <span className={cn(tag("warn"), "mt-0.5 shrink-0")}>
              {row.pending?.status === "HUMAN_REVIEW_REQUIRED" ? "Held" : row.pending ? "Not graded" : "Oral only"}
            </span>
          )}
        </span>
        {row.priority.tier !== null ? <span className="mt-1 block break-words text-xs text-fg"><span className="font-semibold">Why first: </span>{whyFirst(row)}</span> : null}
        {latest ? (
          <>
            {shown.paper ? (
              <span className="mt-1.5 line-clamp-2 break-words text-dense text-fg-muted" title={`${latest.test_name} ${latest.test_version}, uploaded ${fmtDay(latest.date)}`.trim()}>
                {shortLabel(latest, versioned)}, {fmtDay(latest.date)}, {plural(latest.questions, "question")}
                {latest.questions < SMALL_TEST_QUESTIONS ? ", small test" : ""}
              </span>
            ) : null}
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
              {shown.status ? <UrgencyBadge urgency={latest.urgency} reasons={latest.urgency_reasons} size="sm" /> : null}
              <DeltaChip delta={row.delta_pct} trend={row.trend} />
              {reason && shown.reason ? <span className="text-xs text-warning">{reason}</span> : null}
            </span>
            {detail === "technique" || detail === "release" ? <DetailLine row={row} detail={detail} /> : null}
            {w ? (
              <span className="mt-1 flex min-w-0 items-baseline gap-1.5 text-dense text-fg-muted">
                <span className="line-clamp-2 min-w-0 break-words" title={w.weakest.topic}>Weakest: {w.weakest.topic}</span>
                <span className="shrink-0 whitespace-nowrap tabular-nums">{pct0(w.weakest.mastery)}</span>
              </span>
            ) : null}
            {row.newer ? (
              <span className="mt-1 block text-xs text-fg-muted">
                Newer: {shortOf(row.newer)} {pct0(row.newer.pct)} (outside filter)
              </span>
            ) : null}
            {row.pending ? <span className="mt-1 block text-xs font-medium text-warning">Newer sheet not graded yet</span> : null}
          </>
        ) : (
          <span className="mt-1.5 block text-dense text-warning">
            {row.pending ? `${PENDING_NOTE[row.pending.status].split(", ")[0]}, uploaded ${fmtDay(row.pending.date)}` : "No graded paper yet"}
          </span>
        )}
      </button>
      {/* Outside the card button (no nested buttons), so the phone gets the same Log intervention as the table. */}
      {latest ? (
        <div className="-mt-1 px-4 pb-3">
          <ActionStatus row={row} onLog={() => onLog(row)} compact />
        </div>
      ) : null}
    </li>
  );
}

/** One row per student: a table from 701 px (fewer columns below 1280 px, where the rail leaves under 1000 px), a list on phones. A column
 * with the same value on every row (one paper, one status) is said once above the table instead. */
export function RosterTable({ rows, tag: which, versioned, onOpen, onLog, detail = null, caption }: RosterTableProps) {
  const user = useSession();
  const track = `${user.exam} ${user.examYear}`;
  const { shown, note } = uniform(rows, versioned);
  return (
    <Panel icon={Users} title="Students" description={caption} flush className="overflow-hidden">
      {note ? <p className="border-b border-border-soft px-4 py-2.5 text-dense text-fg-muted">{note}</p> : null}
      <div className="min-w-0 max-w-full overflow-x-auto">
      <table className="hidden w-full min-w-[760px] table-fixed border-collapse min-[701px]:table lg:min-w-[880px] print:table print:min-w-0">
        <caption className="sr-only">
          Students, one row each: {shown.paper ? "latest paper, " : ""}score, change since the previous paper,
          {shown.status ? " status," : ""} weakest chapter and the action logged since the latest paper.
        </caption>
        <thead>
          <tr>
            <th scope="col" className={cn(th, shown.paper ? "w-[30%] xl:w-[18%]" : "w-[38%] xl:w-[18%]")}>
              Student
            </th>
            <th scope="col" className={cn(th, "hidden w-24 lg:table-cell xl:hidden print:table-cell")}>
              Track
            </th>
            {shown.paper ? (
              <th scope="col" className={cn(th, "w-[22%] xl:w-[14%]")}>
                Latest paper
              </th>
            ) : null}
            <th scope="col" className={cn(th, "w-24 text-right")}>
              Observed score
            </th>
            <th scope="col" className={cn(th, "hidden w-24 xl:table-cell print:table-cell")}>
              Change
            </th>
            {shown.status ? (
              <th scope="col" className={cn(th, "w-36 xl:w-32")}>
                Status
              </th>
            ) : null}
            <th scope="col" className={cn(th, "hidden xl:table-cell xl:w-[22%] print:table-cell")}>
              Weakest chapter
            </th>
            <th scope="col" className={cn(th, "w-[30%] xl:w-40")}>
              Action since latest
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <TableRow
              key={rowKey(r)}
              row={r}
              tag={which}
              versioned={versioned}
              onOpen={onOpen}
              onLog={onLog}
              detail={detail}
              shown={shown}
              track={track}
            />
          ))}
        </tbody>
      </table>
      </div>
      <ul className="min-[701px]:hidden print:hidden" aria-label="Students">
        {rows.map((r) => (
          <MobileCard key={rowKey(r)} row={r} tag={which} versioned={versioned} onOpen={onOpen} onLog={onLog} detail={detail} shown={shown} />
        ))}
      </ul>
    </Panel>
  );
}

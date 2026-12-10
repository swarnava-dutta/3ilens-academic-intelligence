"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { ClipboardCheck } from "lucide-react";
import type { ReactNode } from "react";
import { useOcrThreshold } from "@/components/app-shell";
import { ErrorState, focusRing, link, nameLink, Panel, Skeleton, tag, tapTarget, type Tone } from "@/components/ui";
import { needsTeacher, sheetCount, sheetStage } from "@/components/workspace/format";
import { reviewReasonShort, staffReportHref } from "@/components/workspace/review-panel";
import { SheetStateTag } from "@/components/workspace/sheet-state";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { pctWhole, sheetPct } from "./format";

/** Rows listed in all; the rest are one click away at Intake. */
const SHOWN = 3;

type Kind = "held" | "active" | "failed" | "unreleased";

/** In the order faculty act on them, with the Intake queue each one opens. */
const KINDS: { kind: Kind; one: string; many: string; tone: Tone; anchor: string }[] = [
  { kind: "held", one: "needs your check", many: "need your check", tone: "warn", anchor: "#queue-review" },
  { kind: "active", one: "grading", many: "grading", tone: "info", anchor: "#queue-processing" },
  { kind: "failed", one: "failed", many: "failed", tone: "bad", anchor: "#queue-failed" },
  { kind: "unreleased", one: "to release", many: "to release", tone: "neutral", anchor: "#queue-completed" },
];

/** The same rules as before: a graded sheet with answers to confirm is both held and not released. */
const IN: Record<Kind, (s: Submission) => boolean> = {
  held: needsTeacher,
  active: (s) => s.status === "PENDING" || s.status === "PROCESSING",
  failed: (s) => s.status === "FAILED",
  unreleased: (s) => s.status === "COMPLETED" && s.release_status !== "RELEASED" && !needsTeacher(s),
};

function Row({ s, kind, threshold }: { s: Submission; kind: Kind; threshold: number }) {
  const staff = useStaffRoutes();
  let detail: ReactNode;
  let action: ReactNode = null;
  if (kind === "held") {
    detail = (
      <span className="text-warn-700">
        {s.status === "COMPLETED" ? `${s.low_confidence_answers} hard-to-read answers to confirm` : reviewReasonShort(s, threshold)}
      </span>
    );
    action = (
      <Link href={staffReportHref(staff, s.id)} className={cn(link, tapTarget, "text-sm")}>
        Check answers
        <span className="sr-only"> the sheet of {s.student_name}</span>
      </Link>
    );
  } else if (kind === "active") {
    detail = (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <SheetStateTag submission={s} />
        {sheetStage(s).stage ?? null}
      </span>
    );
  } else if (kind === "failed") {
    detail = <span className="line-clamp-2 break-words">{s.error_message || "No score was recorded."}</span>;
  } else {
    detail = (
      <span className="tabular-nums">
        {s.total_score !== null ? `${Number.isInteger(s.total_score) ? s.total_score : s.total_score.toFixed(1)}/${s.total_marks} · ` : ""}
        {pctWhole(sheetPct(s))} · Ready to release
      </span>
    );
    action = (
      <Link href={staffReportHref(staff, s.id)} className={cn(link, tapTarget, "text-sm")}>
        Open
        <span className="sr-only"> the report of {s.student_name}</span>
      </Link>
    );
  }
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <Link href={staffReportHref(staff, s.id)} className={cn(nameLink, tapTarget, "text-sm")}>
          {s.student_name}
        </Link>
        <div className="mt-0.5 text-xs text-fg-muted">{detail}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </li>
  );
}

/**
 * What faculty act on, in order: sheets held for their input, sheets being graded now with their
 * real stage, failed sheets, then graded reports not yet released. The first three rows show; each
 * count opens its queue at Intake, and each row opens the sheet's report in the teacher view.
 */
export function SheetsToCheck({
  submissions,
  error,
  onRetry,
}: {
  submissions: Submission[] | null;
  error: string | null;
  onRetry: () => void;
}) {
  const staff = useStaffRoutes();
  const threshold = useOcrThreshold();
  const intake = staff.intake();

  let body: ReactNode;
  let total = 0;
  if (submissions === null && error) {
    body = <ErrorState what="Could not load the answer sheets." onRetry={onRetry} detail={error} />;
  } else if (submissions === null) {
    body = (
      <div aria-busy="true" className="space-y-2">
        <span role="status" className="sr-only">
          Loading the answer sheets
        </span>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-9 w-full" />
        ))}
      </div>
    );
  } else {
    const groups = KINDS.map((k) => ({ ...k, rows: submissions.filter(IN[k.kind]) }));
    // Each sheet listed once, under the first state it is in.
    const seen = new Set<number>();
    const ordered = groups.flatMap((g) =>
      g.rows.flatMap((s) => {
        if (seen.has(s.id)) return [];
        seen.add(s.id);
        return [{ s, kind: g.kind }];
      }),
    );
    total = ordered.length;
    const shown = ordered.slice(0, SHOWN);

    body =
      total === 0 ? (
        <p className="text-dense text-fg-muted">
          {submissions.length ? "Nothing to check: every graded report is released. " : "No answer sheets uploaded yet. "}
          <Link href={intake} className={link}>
            Open Intake &amp; review
          </Link>
        </p>
      ) : (
        <>
          <ul aria-label="Sheets by state" className="-mt-1 flex flex-wrap gap-x-1.5">
            {groups
              .filter((g) => g.rows.length > 0)
              .map((g) => (
                <li key={g.kind}>
                  <Link
                    href={`${intake}${g.anchor}`}
                    className={cn("group inline-flex min-h-11 items-center rounded-tag sm:min-h-8", focusRing)}
                  >
                    <span className={cn(tag(g.tone), "tabular-nums group-hover:underline")}>
                      {g.rows.length} {g.rows.length === 1 ? g.one : g.many}
                    </span>
                  </Link>
                </li>
              ))}
          </ul>
          <ul className="mt-1 divide-y divide-line-soft border-t border-line-soft">
            {shown.map(({ s, kind }) => (
              <Row key={s.id} s={s} kind={kind} threshold={threshold} />
            ))}
          </ul>
          {total > shown.length ? (
            <p className="mt-1 border-t border-line-soft pt-2 text-xs text-fg-muted">
              {shown.length} of {total} ·{" "}
              <Link href={intake} className={cn(link, tapTarget)}>
                View all at Intake &amp; review
              </Link>
            </p>
          ) : null}
        </>
      );
  }

  return (
    <Panel
      id="sheets-to-check"
      titleId="sheets-to-check-title"
      icon={ClipboardCheck}
      title="Needs your check"
      description={
        submissions
          ? `What needs you first · ${sheetCount(submissions.length)} uploaded`
          : "What needs you first"
      }
      action={total <= SHOWN ? (
        <Link href={intake} className={cn(link, tapTarget, "text-sm")}>
          Open Intake &amp; review
        </Link>
      ) : null}
      className="scroll-mt-4"
    >
      {body}
    </Panel>
  );
}

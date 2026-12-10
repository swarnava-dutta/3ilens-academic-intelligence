"use client";

import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { Button, Notice } from "@/components/ui";
import { useOptionalSession } from "@/components/shell/session-context";
import type { ReleaseInfo, RubricRef, Submission } from "@/lib/types";
import { palette } from "@/theme";
import { fmtISTDate } from "./format";
import { useReportView } from "./report-view-mode";
import { keyIsDraft } from "./use-rubric";

const ReportSubmissionContext = createContext<Submission | null>(null);
const OWN_PRACTICE_TEXT = "Own practice · marks shown at once, without teacher review.";

export function ReportSubmissionProvider({ submission, children }: { submission: Submission; children: ReactNode }) {
  return <ReportSubmissionContext value={submission}>{children}</ReportSubmissionContext>;
}

/**
 * Plain-language release status (raw codes such as AUTHOR_DRAFT stay in the faculty audit fold). The
 * student reads "until your teacher releases it"; staff read what they still have to do.
 */
export function releaseText(release: ReleaseInfo, rubric: RubricRef, teacher = false): string {
  if (release.status === "RELEASED") {
    const who = release.reviewed_by ?? (teacher ? "faculty" : "your teacher");
    return `Released by ${who}${release.reviewed_at ? ` on ${fmtISTDate(release.reviewed_at)}` : ""}.`;
  }
  const draft = keyIsDraft(rubric);
  if (teacher) {
    return draft
      ? "Ready to release. Check the marks and the answer key (drafted from the paper), then release them."
      : "Ready to release. Check the marks, then release them.";
  }
  return draft
    ? "Awaiting teacher release. Your teacher will check the marks and the answer key drafted from the paper; marks may change."
    : "Awaiting teacher release. Your teacher will check the marks; they may change.";
}

/** What "provisional" means for this sheet, in one or two plain sentences. */
function explanation(rubric: RubricRef, hardToRead: number): string {
  const checks = [
    keyIsDraft(rubric) ? "the answer key (it was drafted from the paper)" : null,
    hardToRead > 0 ? `the ${hardToRead} ${hardToRead === 1 ? "tick that was" : "ticks that were"} hard to read` : null,
  ].filter(Boolean);
  const what = checks.length ? `Your teacher will check ${checks.join(" and ")}` : "Your teacher will check these marks";
  return `${what}; marks may move a little. This page updates when the result is released.`;
}

/**
 * One-line release notice under the header (the release state is not repeated as a tag): a warn
 * notice with its stripe while provisional, an ok one once reviewed. In the student view "What this
 * means" opens a short plain explanation in place; the teacher view is status text only. Phones get a
 * short line.
 */
export function ProvisionalNotice({
  release,
  rubric,
  isDemo,
  hardToRead = 0,
  incomplete,
}: {
  release: ReleaseInfo;
  rubric: RubricRef;
  isDemo: boolean;
  /** Answers read below the confidence line (they may change at review). */
  hardToRead?: number;
  /** Attempt scope warning, combined with the release or own-practice status in one notice. */
  incomplete?: ReactNode;
}) {
  const released = release.status === "RELEASED";
  const { teacher } = useReportView();
  const faculty = useOptionalSession()?.role === "faculty";
  const ownPractice = useContext(ReportSubmissionContext)?.origin === "student";
  const [open, setOpen] = useState(false);
  const panelId = useId();
  // Teachers act from the header's "Check & release"; the notice only states where things are.
  const action =
    ownPractice || released || teacher ? null : (
      <Button size="sm" aria-expanded={open} aria-controls={panelId} className="print:hidden" onClick={() => setOpen((v) => !v)}>
        What this means
      </Button>
    );
  return (
    <Notice
      tone={incomplete ? "warn" : released || ownPractice ? "ok" : "warn"}
      action={action}
      className="text-sm [print-color-adjust:exact]"
    >
      <p>
        {incomplete ? <>{incomplete}{" "}</> : null}
        {ownPractice ? OWN_PRACTICE_TEXT : released ? (
          releaseText(release, rubric, teacher)
        ) : (
          <>
            <span className="hidden sm:inline">{teacher && !faculty ? "Awaiting faculty release." : hardToRead > 0 && teacher ? "Needs your check. Confirm the hard-to-read answers, then release these marks." : releaseText(release, rubric, teacher)}</span>
            <span className="sm:hidden">
              <span className="font-semibold">{!teacher ? "Awaiting teacher release" : hardToRead > 0 ? "Needs your check" : "Ready to release"}</span>{" "}
              {teacher && faculty ? "Use Check & release above." : teacher ? "Awaiting faculty release." : "Your teacher will check these marks."}
            </span>
          </>
        )}
        {released && release.note ? <span className="text-fg-muted"> Note: {release.note}</span> : null}
        {isDemo ? <span className="text-fg-muted"> Sample record: generated marks, no scanned sheet.</span> : null}
      </p>
      {!ownPractice && !released && !teacher ? (
        <p id={panelId} hidden={!open} className="mt-1 text-sm text-fg">
          {explanation(rubric, hardToRead)}
        </p>
      ) : null}
    </Notice>
  );
}

/** Quoted CSS string for `content:` (escapes backslashes, quotes and line breaks). */
function cssString(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;
}

/**
 * Print-only running footer with the release line. It is drawn in the bottom page-margin box
 * (`@page { @bottom-center }`), so it repeats on every printed page without covering body text; the
 * page counter sits in @bottom-right (globals.css). A plain footer line closes the report too, for
 * browsers without page-margin boxes.
 */
export function PrintFooter({ text }: { text: string }) {
  const submission = useContext(ReportSubmissionContext);
  if (submission?.origin === "student") text = OWN_PRACTICE_TEXT;
  const line = `3iLens. ${text} Full details are in the PDF.`;
  const rule =
    `@page { @bottom-center { content: ${cssString(line)}; font-family: ui-sans-serif, system-ui, sans-serif; ` +
    `font-size: 7pt; line-height: 1.3; color: ${palette["ink-900"]}; vertical-align: middle; } }`;
  return (
    <>
      <style>{rule}</style>
      <p className="sair-print-only border-t border-line pt-2 text-center text-xs text-fg-muted">
        {line}
      </p>
    </>
  );
}

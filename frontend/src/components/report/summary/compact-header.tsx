"use client";

import { ClipboardCheck, Ellipsis, FileDown, MessageCircle, Pencil, Printer } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { errorMessage, renameSubmission, reportPdfUrl } from "@/lib/api";
import { myReportPdfUrl, setMyShare } from "@/lib/me-api";
import { useOptionalSession } from "@/components/shell/session-context";
import type { Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtISTDate, studentName } from "../format";
import { Checkbox, PageHeader, Tag, btn, field } from "@/components/ui";
import { useReportView, ViewSwitch } from "../report-view-mode";
import { Menu, type MenuItem } from "./menu";
import { linkButton } from "./tokens";
import { FOLD, openFoldAndScroll } from "../report-events";

const primaryButton = btn.primary;
const secondaryButton = btn.secondary;

/** The student's own practice report: a Private / Shared switch with its one-line state. */
function PracticeSharing({ submission }: { submission: Result["submission"] }) {
  const [shared, setShared] = useState(submission.shared_with_institute);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function update(next: boolean) {
    setSaving(true);
    setError(null);
    try {
      const saved = await setMyShare(submission.id, next);
      setShared(saved.shared_with_institute);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="min-w-0 max-w-72">
      <Checkbox role="switch" checked={shared} disabled={saving} onChange={(e) => void update(e.target.checked)}
        label="Share with my institute"
        description={saving ? "Saving…" : shared ? "Shared: your teacher can see this report." : "Private: only you can see this report."} />
      {error ? <p role="alert" className="text-xs text-danger">{error}</p> : null}
    </div>
  );
}

/**
 * Teacher view: "Rename" (or "Set the student's name" while the sheet only has its file name) opens an
 * inline field; Save stores the name (PATCH /api/submissions/{id}, logged) and reloads the report.
 */
function RenameStudent({
  submission,
  named,
  onRenamed,
}: {
  submission: Result["submission"];
  named: boolean;
  onRenamed?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const errorId = `${inputId}-error`;

  function start() {
    setValue(named ? submission.student_name : "");
    setError(null);
    setEditing(true);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const next = value.replace(/\s+/g, " ").trim();
    if (!next) {
      setError("Enter the student's name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await renameSubmission(submission.id, next);
      setEditing(false);
      onRenamed?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <button type="button" onClick={start} className={cn(linkButton, "mt-1 print:hidden")}>
        <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden />
        {named ? "Rename" : "Set the student's name"}
      </button>
    );
  }
  return (
    <form onSubmit={save} className="mt-2 flex flex-wrap items-end gap-2 print:hidden">
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-xs">
        <label htmlFor={inputId} className="text-xs font-medium text-fg-muted">
          Student name
        </label>
        <input
          id={inputId}
          autoFocus
          maxLength={120}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setEditing(false);
          }}
          aria-required
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className={field}
        />
      </div>
      <button type="submit" disabled={saving} className={primaryButton}>
        {saving ? "Saving…" : "Save"}
      </button>
      <button type="button" onClick={() => setEditing(false)} className={secondaryButton}>
        Cancel
      </button>
      {error ? (
        <p id={errorId} role="alert" className="w-full text-xs text-bad-600">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/** The test's name as people say it: the key's name without a trailing version ("… v2"). */
export function testName(result: Result): string {
  return result.rubric.name.replace(/\s+v\d+(?:\.\d+)*$/i, "").trim() || "Test";
}

/**
 * Staff see the batch, test and date; the student caption only needs the date and exam countdown.
 */
function reportSubtitle(result: Result, countdown: boolean): string {
  const meta = result.report_meta;
  const batch = meta.batch;
  const days = result.study_plan.days_to_exam ?? batch.days_to_exam;
  const exam = batch.exam || result.study_plan.exam || "NEET";
  return [
    !countdown ? batch.name : null,
    !countdown ? testName(result) : null,
    fmtISTDate(meta.executed_at),
    countdown && typeof days === "number" && days >= 0 ? `${days} ${days === 1 ? "day" : "days"} to ${exam}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Students see the test title, date and exam countdown. Staff see the student's name, batch and
 * test, with the view switch and rename control. The menu retains print and staff sharing actions;
 * students get Download PDF and Print directly in the header, and on their own practice the
 * Private / Shared switch. "Check & release" is the one release action on the page.
 */
export function CompactHeader({
  result,
  version,
  onWhatsApp,
  onRenamed,
  breadcrumbs,
}: {
  result: Result;
  version?: number;
  onWhatsApp: () => void;
  /** After the teacher renames the student: reload the report. */
  onRenamed?: () => void;
  /** A <Breadcrumbs> above the title. */
  breadcrumbs?: ReactNode;
}) {
  const { submission } = result;
  const { teacher, area } = useReportView();
  const faculty = useOptionalSession()?.role === "faculty";
  const name = studentName(submission);
  const archived = version !== undefined || result.superseded === true;
  const needsRelease = faculty && teacher && !archived && result.release.status !== "RELEASED" && submission.origin !== "student";
  const practiceSharing = area === "student" && submission.origin === "student" && !archived;
  const pdfHref = area === "student" ? myReportPdfUrl(submission.id) : reportPdfUrl(submission.id);
  // Sharing with a parent is a staff step; a student's own report only prints.
  const items: MenuItem[] = [
    ...(archived || area === "student"
      ? []
      : [
          {
            key: "whatsapp",
            label: (
              <span>
                Share on WhatsApp <span className="text-xs text-fg-muted">(simulated)</span>
              </span>
            ),
            Icon: MessageCircle,
            onSelect: onWhatsApp,
          },
        ]),
    { key: "print", label: "Print", Icon: Printer, onSelect: () => window.print() },
  ];
  const tags = [submission.is_demo ? "Sample record" : null, archived ? `Archived version ${version}` : null].filter(
    (t): t is string => Boolean(t),
  );

  return (
    <PageHeader
      breadcrumbs={breadcrumbs}
      title={area === "student" ? testName(result) : name ?? "Student report"}
      description={
        <>
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            {reportSubtitle(result, !teacher).split(" · ").map((part, i) => (
              <span key={`${i}-${part}`} className="inline-flex min-w-0 items-center gap-2 whitespace-nowrap">
                {i > 0 ? <span aria-hidden>·</span> : null}
                <span
                  className={teacher && i === 1 ? "max-w-[48ch] truncate" : "whitespace-nowrap tabular-nums"}
                  title={part}
                >
                  {part}
                </span>
              </span>
            ))}
            {tags.map((t) => (
              <Tag key={t} tone="neutral">
                {t}
              </Tag>
            ))}
          </p>
          {teacher && !name ? (
            <p className="mt-1 text-xs text-fg-muted">
              No student name yet: the sheet was saved under its file name ({submission.original_filename}).
            </p>
          ) : null}
          {teacher && !archived ? (
            <RenameStudent submission={submission} named={name !== null} onRenamed={onRenamed} />
          ) : null}
        </>
      }
      controls={<ViewSwitch className="print:hidden" />}
      primary={
        <div className="flex min-w-0 flex-wrap items-center gap-2 sm:shrink-0 print:hidden">
          {practiceSharing ? <PracticeSharing key={submission.id} submission={submission} /> : null}
          {needsRelease ? (
            <button type="button" className={cn(primaryButton, "min-h-11 sm:min-h-9")} onClick={() => openFoldAndScroll(FOLD.review)}>
              <ClipboardCheck className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
              Check &amp; release
            </button>
          ) : null}
          {archived ? null : (
            <a href={pdfHref} className={cn(needsRelease ? secondaryButton : primaryButton, "min-h-11 sm:min-h-9")}>
              <FileDown className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
              Download PDF
            </a>
          )}
          {area === "student" || items.length === 1 ? (
            <button type="button" className={cn(secondaryButton, "min-h-11 sm:min-h-9")} onClick={() => window.print()}>
              <Printer className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
              Print
            </button>
          ) : <Menu
            label="More actions"
            button={
              <>
                <Ellipsis className="size-4" strokeWidth={1.75} aria-hidden />
                <span className="hidden sm:inline">More</span>
              </>
            }
            items={items}
          />}
        </div>
      }
      className="[&_h1]:max-w-[40ch] [&_h1]:text-balance"
    />
  );
}

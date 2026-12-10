"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, History, Upload, X } from "lucide-react";
import { DocPreview } from "@/components/preview/doc-preview";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { Breadcrumbs, Button, Checkbox, EmptyState, ErrorState, Field, FieldGroup, FileDropzone, IconButton, Input, LinkButton, PageHeader, Panel, PanelSkeleton, Progress, Tag, Textarea, focusRing, link, tapTarget, useToast } from "@/components/ui";
import { DEFAULT_MAX_PDF_PAGES, MAX_UPLOAD_BYTES } from "@/components/workspace/format";
import { useSingleIntake } from "@/components/workspace/intake/use-single-intake";
import { PaperDownload } from "@/components/tests/paper-download";
import { QuestionPaperUpload, needsQuestionPaper } from "@/components/report/question-paper-upload";
import { errorMessage, errorStatus } from "@/lib/api";
import { getMyTest } from "@/lib/attempts-api";
import { routes } from "@/lib/routes";
import { uploadTestSheet } from "@/lib/sheets-api";
import { getMyPracticeTests } from "@/lib/student-api";
import type { SelfReportInput } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import Link from "next/link";
import { LABELS, sheetStage, stageNote, STAGE_LABEL } from "./format";
import { useMe, useSheets } from "./use-student";

const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp";

export interface SelfReportFields {
  started: string;
  finished: string;
  conditions: string;
}

export const EMPTY_SELF_REPORT: SelfReportFields = { started: "", finished: "", conditions: "" };

export function selfReportInput(fields: SelfReportFields): SelfReportInput {
  function instant(value: string): string | null {
    if (!value) return null;
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new Error("Enter a valid start and finish time.");
    if (date.getTime() > Date.now() + 5 * 60_000) throw new Error("Self-reported times cannot be more than five minutes in the future.");
    return date.toISOString();
  }
  const start = instant(fields.started);
  const finish = instant(fields.finished);
  if (start && finish) {
    const elapsed = Date.parse(finish) - Date.parse(start);
    if (elapsed <= 0) throw new Error("Finish must be after start.");
    if (elapsed > 12 * 60 * 60_000) throw new Error("The reported attempt cannot span more than 12 hours.");
  }
  return { self_reported_started_at: start, self_reported_finished_at: finish, test_conditions: fields.conditions.trim() || null };
}

export function SelfReportedTime({ value, onChange, disabled }: {
  value: SelfReportFields;
  onChange: (value: SelfReportFields) => void;
  disabled?: boolean;
}) {
  return (
    <FieldGroup legend="Self-reported time (optional)" helper="Self-reported: shown with your report, never used to judge speed">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Start" optional helper="Your local date and time">
          <Input type="datetime-local" value={value.started} onChange={(event) => onChange({ ...value, started: event.target.value })} disabled={disabled} />
        </Field>
        <Field label="Finish" optional>
          <Input type="datetime-local" value={value.finished} onChange={(event) => onChange({ ...value, finished: event.target.value })} disabled={disabled} />
        </Field>
      </div>
      <Field label="Conditions" optional helper="For example: timed, closed book. These details are not verified.">
        <Textarea rows={2} maxLength={300} value={value.conditions} onChange={(event) => onChange({ ...value, conditions: event.target.value })} disabled={disabled} />
      </Field>
    </FieldGroup>
  );
}

export function PageTips() {
  return <ul className="list-disc space-y-1 pl-5 text-dense text-fg-muted">
    <li>Include every answer-sheet page, in order.</li>
    <li>Keep pages flat, upright and readable.</li>
    <li>For several photos, combine them into one PDF before choosing the file.</li>
  </ul>;
}

export function TestSheetUpload({ testId }: { testId: number }) {
  const user = useSession();
  const me = useMe();
  const { health } = useHealth();
  const { toast } = useToast();
  const sheets = useSheets(me);
  const test = useAsync(useCallback(async () => {
    const [paper, own] = await Promise.all([getMyTest(testId), getMyPracticeTests(me)]);
    return own.some((row) => row.id === testId && row.origin === "student" && row.student_key === me.studentKey) ? paper : null;
  }, [testId, me]));
  const maxMb = health?.max_upload_mb && health.max_upload_mb > 0 ? health.max_upload_mb : MAX_UPLOAD_BYTES / (1024 * 1024);
  const maxPages = health?.max_pdf_pages && health.max_pdf_pages > 0 ? health.max_pdf_pages : DEFAULT_MAX_PDF_PAGES;
  const sheet = useSingleIntake(() => undefined, Math.round(maxMb * 1024 * 1024), false, null, { studentName: me.name, rollNo: me.studentKey && me.studentKey === me.studentKey.toUpperCase() ? me.studentKey : undefined });
  const [time, setTime] = useState(EMPTY_SELF_REPORT);
  const [paperConfirmed, setPaperConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [progress, setProgress] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<number[]>([]);
  const current = (sheets.data ?? []).filter((row) => row.test_id === testId && sent.includes(row.id));
  const duplicate = sheet.hash ? (sheets.data ?? []).find((row) => row.file_sha256 === sheet.hash) : null;
  const seen = useRef(new Map<number, string>());
  useEffect(() => {
    for (const row of sheets.data ?? []) {
      const before = seen.current.get(row.id);
      seen.current.set(row.id, row.status);
      if (!sent.includes(row.id) || before === undefined || before === row.status) continue;
      if (row.status === "COMPLETED") toast({ tone: "success", message: "Your report is ready.", action: { label: "Open report", href: routes.student.report(row.id) } });
      if (row.status === "FAILED") toast({ tone: "error", message: "Your sheet could not be graded. Check the report, then upload a clearer copy.", action: { label: "See why", href: routes.student.report(row.id) } });
    }
  }, [sheets.data, sent, toast]);

  function pick(file: File | undefined) {
    if (!file || sending.current) return;
    setSendError(null);
    setPaperConfirmed(false);
    if (!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) {
      setSendError("Choose a PDF, JPG, PNG or WEBP answer sheet.");
      return;
    }
    void sheet.chooseFile(file);
  }

  async function upload() {
    if (sending.current || !test.data) return;
    setSendError(null);
    if (!sheet.file) { setSendError("Choose your solved answer sheet first."); return; }
    if (sheet.checking || sheet.inspecting) { setSendError("Wait for the file check to finish, then try again."); return; }
    if (!paperConfirmed) { setSendError("Confirm that the sheet matches this paper code and question numbers."); return; }
    if (!sheet.check()) return;
    let selfReport: SelfReportInput;
    try { selfReport = selfReportInput(time); } catch (err) { setSendError(errorMessage(err)); return; }
    sending.current = true;
    setBusy(true);
    setProgress(0);
    try {
      const submission = await uploadTestSheet(testId, { file: sheet.file, origin: "student", selfReport }, setProgress);
      setSent((previous) => [submission.id, ...previous]);
      sheets.setData((previous) => [submission, ...(previous ?? []).filter((row) => row.id !== submission.id)]);
      sheet.clearFile();
      setPaperConfirmed(false);
      setTime(EMPTY_SELF_REPORT);
      toast({ tone: "success", message: "Uploaded. Grading against the stored key has started." });
      void sheets.reload();
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const crumbs = <Breadcrumbs items={[{ label: "Assessments", href: routes.student.tests }, { label: LABELS.upload }]} />;

  if (!test.data && test.loading) return (
    <div className="space-y-4">
      {crumbs}
      <PanelSkeleton rows={5} />
    </div>
  );
  if (test.error && errorStatus(test.error) !== 404) return (
    <div className="space-y-4">
      {crumbs}
      <ErrorState what="Could not load your paper." detail={errorMessage(test.error)} onRetry={() => void test.reload()} retrying={test.loading} />
    </div>
  );
  if (!test.data || test.error) return (
    <div className="space-y-4">
      {crumbs}
      <EmptyState title="Paper not found" body="Open a paper from your own practice tests to upload its answer sheet." action={<LinkButton href={routes.student.tests}>{LABELS.assessments}</LinkButton>} />
    </div>
  );
  const paper = test.data;
  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title={LABELS.upload} description={`${paper.title} · Code ${paper.id}${paper.content_version ? ` · Version ${paper.content_version}` : ""}`} breadcrumbs={crumbs} controls={<PaperDownload testId={paper.id} label="Download paper" />} />
      <Panel icon={FileText} title="Paper details" action={<Tag tone="info">Code {paper.id}</Tag>} description={`${paper.total} questions · ${paper.duration_min} minutes · +4 correct, −1 wrong, 0 unanswered`}>
        <p className="text-dense text-fg">Upload the bubble sheet from this paper. It is graded against the stored key, which appears in your report.</p>
        <details className="mt-2 rounded-control border border-line bg-surface">
          <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>Prepare a clear answer sheet</summary>
          <ul className="list-disc space-y-1 px-3 pb-3 pl-7 text-dense text-fg-muted">
          <li>Fill or tick one bubble per question; cross out a mark clearly to change it.</li>
          <li>Write your name and roll number on every answer-sheet page.</li>
          <li>Keep the paper&apos;s code, version and question numbers visible on the scan.</li>
        </ul>
        </details>
      </Panel>
      <Panel icon={Upload} title="Answer sheet" tone="plan" description={`${user.name} · ${user.batchLabel} · from your account`}>
        <div className="space-y-4">
          {sheet.file ? (
            <div className="flex min-w-0 flex-wrap items-start gap-3">
              <DocPreview label="Answer sheet" source={{ kind: "file", file: sheet.file }} size="md" />
              <IconButton icon={X} label="Remove this file" disabled={busy} onClick={() => { sheet.clearFile(); setPaperConfirmed(false); }} />
            </div>
          ) : (
            <FileDropzone accept={ACCEPT} onFiles={(files) => pick(files[0]?.file)} maxSizeMb={maxMb} disabled={busy} prompt="Drop your answer sheet here" chooseLabel="Choose file" hint={`PDF, JPG, PNG or WEBP, up to ${maxMb} MB and ${maxPages} pages. Combine multiple photos into one PDF.`} />
          )}
          {sheet.fileMessage && !sheet.pageProblem ? <p role={sheet.fileMessage.tone === "error" ? "alert" : "status"} className={sheet.fileMessage.tone === "error" ? "text-dense text-danger" : "text-dense text-fg-muted"}>{sheet.fileMessage.text}</p> : null}
          {sheet.pageProblem ? <p role="alert" className="text-dense text-danger">This file has {sheet.pageProblem}. Remove it and choose a file within the limit.</p> : null}
          {duplicate ? <p role="status" className="text-dense text-warning">This is the same file as your upload #{duplicate.id}. Check it in the preview; remove it and choose a corrected copy if this was accidental.</p> : null}
          {sheet.file ? (
            <>
              <PageTips />
              <Checkbox label={`This answer sheet matches Code ${paper.id}${paper.content_version ? `, version ${paper.content_version}` : ""}, with question numbers 1–${paper.total}`} checked={paperConfirmed} onChange={(event) => setPaperConfirmed(event.target.checked)} disabled={busy} description="If the code, version or question count differs, choose the matching saved paper or replace the scan before uploading." />
            </>
          ) : null}
          <details className="rounded-control border border-line bg-surface">
            <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>Add timing details (optional)</summary>
            <div className="px-3 pb-3">
              <SelfReportedTime value={time} onChange={setTime} disabled={busy} />
            </div>
          </details>
          {sendError ? <p id="upload-error" role="alert" className="text-dense text-danger">{sendError}</p> : null}
          {busy ? <Progress value={progress} tone="blue" label={progress === 100 ? "Upload received; checking the file…" : `Uploading ${progress}%`} /> : null}
          <Button variant="primary" busy={busy} aria-describedby={sendError ? "upload-error" : undefined} onClick={() => void upload()}>Upload and grade</Button>
        </div>
      </Panel>
      {sent.length ? <Panel icon={History} title="Sheets you just sent" description="Status updates automatically." action={<Link href={routes.student.reports} className={`${link} ${tapTarget}`}>Open My Results</Link>}>
        <div className="space-y-3">
          {/* A failed refresh keeps the last received rows and their report links. */}
          {sheets.error ? <ErrorState what={current.length ? "Could not refresh your uploads. The last received rows are shown below." : "Could not refresh your uploads."} detail={errorMessage(sheets.error)} onRetry={() => void sheets.reload()} retrying={sheets.loading} /> : null}
          <ul className="divide-y divide-line-soft">{current.filter((row) => row.status !== "COMPLETED").slice(0, 3).map((row) => <li key={row.id} className="py-2 text-dense"><Link href={routes.student.report(row.id)} className={`${link} ${tapTarget}`}>{row.original_filename}</Link><p className="mt-1 text-fg-muted">{STAGE_LABEL[sheetStage(row)]} · {stageNote(row)}</p>{needsQuestionPaper(row) ? <QuestionPaperUpload submissionId={row.id} student onDone={() => void sheets.reload()} label={`Upload question paper for ${row.original_filename}`} className="mt-2" /> : null}</li>)}</ul>
          {current.filter((row) => row.status !== "COMPLETED").length > 3 ? <p className="text-dense text-fg-muted">View all uploads in progress in My Results.</p> : null}
          {current.length > 0 && current.every((row) => row.status === "COMPLETED") ? <p role="status" className="text-dense text-fg-muted">Grading is complete. Your reports are in My Results.</p> : null}
        </div>
      </Panel> : null}
    </div>
  );
}

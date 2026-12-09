"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, History, Upload, X } from "lucide-react";
import { DocPreview } from "@/components/preview/doc-preview";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { Breadcrumbs, Button, Checkbox, EmptyState, ErrorState, Field, FieldGroup, FileDropzone, IconButton, Input, LinkButton, PageHeader, Panel, PanelSkeleton, Progress, Tag, Textarea, focusRing, useToast } from "@/components/ui";
import { DEFAULT_MAX_PDF_PAGES, MAX_UPLOAD_BYTES } from "@/components/workspace/format";
import { useSingleIntake } from "@/components/workspace/intake/use-single-intake";
import { PaperDownload } from "@/components/tests/paper-download";
import { errorMessage, errorStatus } from "@/lib/api";
import { getMyTest } from "@/lib/attempts-api";
import { routes } from "@/lib/routes";
import { uploadTestSheet } from "@/lib/sheets-api";
import { getMyPracticeTests } from "@/lib/student-api";
import type { SelfReportInput } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { SheetsTable } from "./sheets-table";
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

export function PageChecklist({ checks, onChange, disabled }: {
  checks: readonly boolean[];
  onChange: (checks: boolean[]) => void;
  disabled?: boolean;
}) {
  const labels = ["Every answer-sheet page is included, in order", "Pages are flat, upright and readable", "One file: phone photos are combined into one PDF"];
  return (
    <FieldGroup legend="Before you upload">
      {labels.map((label, index) => (
        <Checkbox key={label} label={label} checked={checks[index] ?? false} disabled={disabled}
          onChange={(event) => onChange(labels.map((_, position) => position === index ? event.target.checked : (checks[position] ?? false)))} />
      ))}
    </FieldGroup>
  );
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
  const [checks, setChecks] = useState([false, false, false]);
  const [paperConfirmed, setPaperConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const [progress, setProgress] = useState(0);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<number[]>([]);
  const current = (sheets.data ?? []).filter((row) => row.test_id === testId);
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
    setChecks([false, false, false]);
    setPaperConfirmed(false);
    if (!/\.(pdf|jpe?g|png|webp)$/i.test(file.name)) {
      setSendError("Choose a PDF, JPG, PNG or WEBP answer sheet.");
      return;
    }
    void sheet.chooseFile(file);
  }

  async function upload() {
    if (sending.current || !test.data || !sheet.file || sheet.checking || sheet.inspecting || !sheet.check()) return;
    setSendError(null);
    if (!checks.every(Boolean) || !paperConfirmed) {
      setSendError("Check every page and confirm the paper code and question numbers before uploading.");
      return;
    }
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
      setChecks([false, false, false]);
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

  const crumbs = <Breadcrumbs items={[{ label: "Assessments", href: routes.student.tests }, { label: "Upload answer sheet" }]} />;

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
      <EmptyState title="Paper not found" body="Open a paper from your own practice tests to upload its answer sheet." action={<LinkButton href={routes.student.tests}>Your tests</LinkButton>} />
    </div>
  );
  const paper = test.data;
  return (
    <div className="min-w-0 space-y-4">
      <PageHeader title="Upload your answer sheet" description={`${paper.title} · Code ${paper.id}${paper.content_version ? ` · Version ${paper.content_version}` : ""}`} breadcrumbs={crumbs} controls={<PaperDownload testId={paper.id} label="Download paper" />} />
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
      <Panel icon={Upload} title="Upload and check your sheet" tone="plan" description={`${user.name} · ${user.batchLabel} · from your account`}>
        <div className="space-y-4">
          {sheet.file ? (
            <div className="flex min-w-0 flex-wrap items-start gap-3">
              <DocPreview label="Answer sheet" source={{ kind: "file", file: sheet.file }} size="md" />
              <IconButton icon={X} label="Remove this file" disabled={busy} onClick={() => { sheet.clearFile(); setChecks([false, false, false]); setPaperConfirmed(false); }} />
            </div>
          ) : (
            <FileDropzone accept={ACCEPT} onFiles={(files) => pick(files[0]?.file)} maxSizeMb={maxMb} disabled={busy} prompt="Drop your answer sheet here" chooseLabel="Choose file" hint={`PDF, JPG, PNG or WEBP, up to ${maxMb} MB and ${maxPages} pages. Combine multiple photos into one PDF.`} />
          )}
          {sheet.fileMessage ? <p role={sheet.fileMessage.tone === "error" ? "alert" : "status"} className={sheet.fileMessage.tone === "error" ? "text-dense text-danger" : "text-dense text-fg-muted"}>{sheet.fileMessage.text}</p> : null}
          {sheet.pageProblem ? <p role="alert" className="text-dense text-danger">This file has {sheet.pageProblem}. Remove it and choose a file within the limit.</p> : null}
          {duplicate ? <p role="status" className="text-dense text-warning">This is the same file as your upload #{duplicate.id}. Check it in the preview; remove it and choose a corrected copy if this was accidental.</p> : null}
          {sheet.file ? (
            <>
              <PageChecklist checks={checks} onChange={setChecks} disabled={busy} />
              <Checkbox label={`This answer sheet matches Code ${paper.id}${paper.content_version ? `, version ${paper.content_version}` : ""}, with question numbers 1–${paper.total}`} checked={paperConfirmed} onChange={(event) => setPaperConfirmed(event.target.checked)} disabled={busy} description="If the code, version or question count differs, choose the matching saved paper or replace the scan before uploading." />
            </>
          ) : null}
          <details className="rounded-control border border-line bg-surface">
            <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>Add timing details (optional)</summary>
            <div className="px-3 pb-3">
              <SelfReportedTime value={time} onChange={setTime} disabled={busy} />
            </div>
          </details>
          {sendError ? <p role="alert" className="text-dense text-danger">{sendError}</p> : null}
          {busy ? <Progress value={progress} tone="blue" label={progress === 100 ? "Upload received; checking the file…" : `Uploading ${progress}%`} /> : null}
          <Button variant="primary" busy={busy} disabled={!sheet.file || sheet.checking || sheet.inspecting || !!sheet.pageProblem || !checks.every(Boolean) || !paperConfirmed} onClick={() => void upload()}>Upload and grade</Button>
        </div>
      </Panel>
      <Panel icon={History} title="Grading and reports" description="Latest sheets first · status updates automatically." flush>
        {sheets.error && current.length ? <ErrorState what="Could not refresh your uploads. The last received rows are shown below." detail={errorMessage(sheets.error)} onRetry={() => void sheets.reload()} retrying={sheets.loading} /> : null}
        <SheetsTable sheets={sheets.data ? current : null} history={[]} loading={!sheets.data && sheets.loading} caption={`Uploads for Code ${paper.id}`} error={sheets.error && !current.length ? <ErrorState what="Could not load your uploads." detail={errorMessage(sheets.error)} onRetry={() => void sheets.reload()} retrying={sheets.loading} /> : undefined} empty={<p className="text-sm text-fg-muted">Upload your answer sheet to see grading progress here.</p>} />
        {current.some((row) => row.status === "COMPLETED" && !row.withheld) ? (
          <details className="border-t border-line-soft px-3 sm:px-4">
            <summary className={`min-h-11 cursor-pointer py-3 text-xs font-semibold text-heading ${focusRing}`}>All report links</summary>
            <div className="flex flex-wrap gap-2 pb-3">
              {current.filter((row) => row.status === "COMPLETED" && !row.withheld).map((row) => (
                <LinkButton key={row.id} href={routes.student.report(row.id)}>Open report #{row.id}</LinkButton>
              ))}
            </div>
          </details>
        ) : null}
        <details className="border-t border-line-soft px-3 sm:px-4">
          <summary className={`min-h-11 cursor-pointer py-3 text-xs font-semibold text-heading ${focusRing}`}>Grading stages</summary>
          <p className="pb-3 text-xs text-fg-muted">Received · Validating · Needs input · Scoring · Report ready. Open a row to see its report or current progress.</p>
        </details>
      </Panel>
    </div>
  );
}

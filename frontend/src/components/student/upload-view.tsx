"use client";

import { BookOpenCheck, FileText, History, Upload, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { DocPreview } from "@/components/preview/doc-preview";
import { RubricDraftWorkbench, RubricSourceControl, RubricSourceToggle } from "@/components/rubrics/rubric-source";
import { useRubricSource } from "@/components/rubrics/use-rubric-source";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { MAX_UPLOAD_BYTES, DEFAULT_MAX_PDF_PAGES } from "@/components/workspace/format";
import { useSingleIntake } from "@/components/workspace/intake/use-single-intake";
import { PaperNotice, RubricMatchNotice } from "@/components/workspace/intake/paper-notice";
import { mismatchHeld } from "@/components/workspace/intake/paper";
import { Breadcrumbs, Button, Checkbox, ErrorState, Field, FileDropzone, IconButton, Input, PageHeader, Panel, Select, Stepper, focusRing, useToast, type Step } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { routes } from "@/lib/routes";
import { saveSelfReport } from "@/lib/sheets-api";
import type { LanguageHint, RubricContent, SelfReportInput, Submission } from "@/lib/types";
import { inFlight } from "./format";
import { SheetsTable } from "./sheets-table";
import { useHistory, useMe, useSheets } from "./use-student";
import { EMPTY_SELF_REPORT, PageChecklist, SelfReportedTime, selfReportInput } from "./test-sheet-upload";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.docx,application/pdf,image/png,image/jpeg,image/webp";
const STUDENT_AUDIENCE = { audience: "student" as const };

function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * /student/upload (journeys S18, S27-S31): grade a paper the student already solved. First the
 * question paper and/or its answer key, drafted into a key on the spot and checked on screen (there
 * is no saved key to pick), then the answer sheet, graded under the signed-in student's name and
 * batch. The sheets below show where each one is: Received, Validating, Needs input, Scoring, Report
 * ready or Failed.
 */
export function StudentUploadView() {
  const user = useSession();
  const me = useMe();
  const { toast } = useToast();
  const { health } = useHealth();
  const sheets = useSheets(me);
  const finished = (sheets.data ?? []).filter((s) => s.status === "COMPLETED").length;
  const history = useHistory(me, finished);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<number[]>([]);
  const [year, setYear] = useState("");
  const [source, setSource] = useState("");
  const [language, setLanguage] = useState<LanguageHint>("en");
  const [paperCode, setPaperCode] = useState("");
  const [time, setTime] = useState(EMPTY_SELF_REPORT);
  const [checks, setChecks] = useState([false, false, false]);
  const [paperConfirmation, setPaperConfirmation] = useState<{ code: string; key: RubricContent | null } | null>(null);
  const [pendingTime, setPendingTime] = useState<number | null>(null);
  const [savingTime, setSavingTime] = useState(false);

  const maxMb = health?.max_upload_mb && health.max_upload_mb > 0 ? health.max_upload_mb : MAX_UPLOAD_BYTES / (1024 * 1024);
  const maxPages = health?.max_pdf_pages && health.max_pdf_pages > 0 ? health.max_pdf_pages : DEFAULT_MAX_PDF_PAGES;
  const { reload } = sheets;

  // No re-grade offers here: those are for staff re-marking a whole intake.
  const rubric = useRubricSource(null);
  const sheet = useSingleIntake(
    (submission: Submission) => {
      setSent((prev) => [submission.id, ...prev]);
      toast({ tone: "success", message: "Uploaded. Grading has started; this page shows each step." });
      void reload();
    },
    Math.round(maxMb * 1024 * 1024),
    false,
    rubric.inspectRubricId,
    { studentName: me.name, rollNo: me.studentKey && me.studentKey === me.studentKey.toUpperCase() ? me.studentKey : undefined },
  );
  const busy = sheet.uploading || sheet.waiting || savingTime;
  const duplicate = sheet.hash ? (sheets.data ?? []).find((row) => row.file_sha256 === sheet.hash) : null;
  const paperConfirmed = paperConfirmation !== null && paperConfirmation.code === paperCode && paperConfirmation.key === rubric.content;

  function setPaperConfirmed(confirmed: boolean) {
    setPaperConfirmation(confirmed ? { code: paperCode, key: rubric.content } : null);
  }

  // A sheet sent from this page that finishes: say so, with the way to its report.
  const seen = useRef(new Map<number, string>());
  useEffect(() => {
    for (const s of sheets.data ?? []) {
      const before = seen.current.get(s.id);
      seen.current.set(s.id, s.status);
      if (!sent.includes(s.id) || before === undefined || before === s.status) continue;
      if (s.status === "COMPLETED") {
        toast({ tone: "success", message: "Your report is ready.", action: { label: "Open report", href: routes.student.report(s.id) } });
      } else if (s.status === "FAILED") {
        toast({ tone: "error", message: "A sheet could not be graded.", action: { label: "See why", href: routes.student.report(s.id) } });
      }
    }
  }, [sheets.data, sent, toast]);

  function pick(file: File | undefined) {
    if (!file) return;
    setSendError(null);
    setChecks([false, false, false]);
    setPaperConfirmed(false);
    void sheet.chooseFile(file);
    // After the pick (which names the sheet after its file): the name always comes from the account.
    sheet.setStudentName(me.name);
  }

  async function upload() {
    if (pendingTime !== null || savingTime) return;
    setSendError(null);
    if (!checks.every(Boolean) || !paperConfirmed) {
      setSendError("Check every page and confirm the paper code and question count before uploading.");
      return;
    }
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1980 || Number(year) > 2100)) {
      setSendError("Enter a paper year from 1980 to 2100, or leave it blank.");
      return;
    }
    let report: SelfReportInput;
    try { report = selfReportInput(time); } catch (err) { setSendError(errorMessage(err)); return; }
    if (!rubric.ready || !sheet.check() || !sheet.hold()) return;
    try {
      const ok = await rubric.upload(async (target) => {
        const rubricJson = target.rubricJson;
        sheet.release();
        const submission = await sheet.submit({
          rubricId: target.rubricId,
          rubricHash: target.rubricHash,
          rubricJson,
          rubricSourceFile: target.rubricSourceFile,
          rubricKeyFile: target.rubricKeyFile,
          rubricSourceRole: target.rubricSourceRole,
          onRubricCreated: target.created,
          onRubricLost: target.lost,
          languages: [language],
          origin: "student",
        });
        if (submission) {
          sheets.setData((previous) => [submission, ...(previous ?? []).filter((row) => row.id !== submission.id)]);
          setChecks([false, false, false]);
          setPaperConfirmed(false);
          if (Object.values(report).some((value) => value !== null && value !== undefined)) {
            setSavingTime(true);
            try {
              const saved = await saveSelfReport(submission.id, report);
              sheets.setData((previous) => (previous ?? []).map((row) => row.id === saved.id ? saved : row));
              setTime(EMPTY_SELF_REPORT);
              void reload();
            } catch (err) {
              setPendingTime(submission.id);
              setSendError(`Your sheet was uploaded, but the self-reported details were not saved: ${errorMessage(err)}. Save them below; grading has already started.`);
            } finally {
              setSavingTime(false);
            }
          }
        }
      }, (content) => ({ ...content,
        exam_meta: { exam: "NEET", year: year ? Number(year) : null, source: source.trim() || null, language },
        paper_code: paperCode.trim() || null,
      }));
      if (!ok) setSendError("The answer key changed and needs checking again before the sheet can go.");
    } catch (err) {
      setSendError(errorMessage(err));
    } finally {
      sheet.release();
    }
  }

  async function retryTime() {
    if (!pendingTime || savingTime) return;
    setSavingTime(true);
    try {
      const saved = await saveSelfReport(pendingTime, selfReportInput(time));
      sheets.setData((previous) => (previous ?? []).map((row) => row.id === saved.id ? saved : row));
      setPendingTime(null);
      setSendError(null);
      setTime(EMPTY_SELF_REPORT);
      toast({ tone: "success", message: "Self-reported details saved with your report." });
      void reload();
    } catch (err) {
      setSendError(`Self-reported details could not be saved: ${errorMessage(err)}`);
    } finally { setSavingTime(false); }
  }

  const mine = (sheets.data ?? []).filter((s) => sent.includes(s.id) || inFlight(s));
  const keyState = rubric.status;
  const steps: Step[] = [
    {
      id: "key",
      label: "Answer key",
      state: rubric.ready ? "done" : keyState === "fix" ? "error" : "current",
    },
    { id: "sheet", label: "Answer sheet", state: rubric.ready ? (sent.length ? "done" : "current") : "upcoming" },
    {
      id: "grading",
      label: "Grading",
      state: mine.some((s) => s.status === "FAILED")
        ? "error"
        : mine.length && mine.every((s) => s.status === "COMPLETED")
          ? "done"
          : mine.length
            ? "current"
            : "upcoming",
    },
  ];
  const blocked = !rubric.ready
    ? keyState === "none"
      ? "Add the question paper or the answer key first: your sheet is graded with it."
      : keyState === "source" || keyState === "drafting"
        ? "The key is being drafted from your file. Check it below, then upload your sheet."
        : keyState === "check"
          ? "Check the drafted key below and choose Use this key."
          : "Fix the entries marked in the key below first."
    : null;

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Assessment intake"
        description="Check the paper and key, then submit a solved answer sheet for grading."
        breadcrumbs={<Breadcrumbs items={[{ label: "Assessments", href: routes.student.tests }, { label: "Assessment intake" }]} />}
      />
      <Stepper steps={steps} label="Assessment intake progress" />

      <Panel icon={FileText} title="Paper details" description="Use the details printed on your paper.">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Field label="Exam">
            <Select defaultValue="NEET" disabled={busy}><option value="NEET">NEET</option><option value="JEE" disabled>JEE — not available</option></Select>
          </Field>
          <Field label="Paper year" optional><Input type="number" min={1980} max={2100} value={year} onChange={(event) => setYear(event.target.value)} disabled={busy} /></Field>
          <Field label="Paper code / set" optional><Input maxLength={60} value={paperCode} onChange={(event) => { setPaperCode(event.target.value); setPaperConfirmed(false); }} disabled={busy} /></Field>
          <Field label="Source" optional helper="For example: NTA 2019, coaching mock"><Input maxLength={120} value={source} onChange={(event) => setSource(event.target.value)} disabled={busy} /></Field>
          <Field label="Answer language"><Select value={language} onChange={(event) => setLanguage(event.target.value as LanguageHint)} disabled={busy}>
            <option value="en">English</option><option value="hi">Hindi</option><option value="ta">Tamil</option><option value="kn">Kannada</option><option value="te">Telugu</option>
          </Select></Field>
        </div>
        {rubric.content ? (
          <details className="mt-3 rounded-control border border-line bg-surface">
            <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>Check the key and marking scheme</summary>
            <p className="px-3 pb-3 text-dense text-fg-muted">
            Key: {rubric.content.questions.length} questions, {rubric.content.questions.reduce((sum, question) => sum + question.max_marks, 0)} marks.
            {" "}Marking scheme: {rubric.content.marking_policy?.scheme_name || "per-question marks from the key"}; {rubric.content.marking_policy?.negative_marks ?? 0} deducted for a wrong MCQ answer.
            {rubric.content.paper_code ? ` Paper code / set in the key: ${rubric.content.paper_code}.` : " Paper code / set is not recorded in the key; confirm it against your paper."}
            </p>
          </details>
        ) : null}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2 xl:grid-rows-[auto_1fr] xl:items-start">
        <Panel
          icon={BookOpenCheck}
          title="Question paper or answer key"
          description="Add one file or both, then check the drafted key."
          action={<RubricSourceToggle state={rubric} disabled={busy} />}
          className="min-w-0 xl:col-start-1 xl:row-start-1"
        >
          <RubricSourceControl {...STUDENT_AUDIENCE} state={rubric} disabled={busy} bare />
        </Panel>

        <Panel
          icon={Upload}
          title="Upload and check your sheet"
          tone="plan"
          className="min-w-0 xl:col-start-2 xl:row-span-2 xl:row-start-1"
          description={
            <>
              <span className="font-medium text-fg">{user.name}</span> · {user.batchLabel} · from your account
            </>
          }
        >
          <div className="space-y-4">
            {sheet.file ? (
              <div className="flex items-center gap-3 rounded-control border border-line bg-surface px-3 py-2">
                <FileText className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-dense font-medium text-heading">{sheet.file.name}</p>
                  <p className="text-xs text-fg-muted">
                    {size(sheet.file.size)}
                    {sheet.checking ? ", checking the file" : sheet.inspection?.pages ? `, ${sheet.inspection.pages} pages` : ""}
                  </p>
                </div>
                <IconButton icon={X} label="Remove this file" onClick={() => { sheet.clearFile(); setChecks([false, false, false]); setPaperConfirmed(false); }} disabled={busy} />
              </div>
            ) : (
              <FileDropzone
                accept={ACCEPT}
                onFiles={(files) => pick(files[0]?.file)}
                maxSizeMb={Math.round(maxMb)}
                prompt="Drop your answer sheet here"
                hint={`PDF, photos (JPG, PNG, WEBP) or Word, up to ${Math.round(maxMb)} MB and ${maxPages} pages. Photograph every page flat and in good light.`}
                disabled={busy}
                chooseLabel="Choose file"
              />
            )}
            {sheet.file ? <DocPreview label="Answer sheet" source={{ kind: "file", file: sheet.file }} size="md" /> : null}
            <PaperNotice {...STUDENT_AUDIENCE} inspection={sheet.inspection} inspecting={sheet.inspecting} dismissed={sheet.paperNoticeDismissed} disabled={busy} onUseForKey={null} onDismiss={sheet.dismissPaperNotice} />
            <RubricMatchNotice {...STUDENT_AUDIENCE} match={sheet.rubricMatch} checking={sheet.matchChecking} held={mismatchHeld(sheet.inspection)} />
            {sheet.rubricMatch && sheet.rubricMatch.verdict !== "match" && sheet.rubricMatch.verdict !== "unknown" ? <p className="text-dense text-fg-muted">Check your paper&apos;s code, version and question count. Replace the paper or key above with the matching version before you confirm.</p> : null}
            {sheet.pageProblem ? <p role="alert" className="text-dense text-danger">This file has {sheet.pageProblem}. Remove it and choose a file within the limit.</p> : null}
            {duplicate ? <p role="status" className="text-dense text-warning">This is the same file as your upload #{duplicate.id}. Check the preview and choose a corrected copy if this was accidental.</p> : null}
            {sheet.file ? (
              <>
                <PageChecklist checks={checks} onChange={setChecks} disabled={busy} />
                <Checkbox label="I checked the paper code or set, question count and marking scheme against this key" checked={paperConfirmed} onChange={(event) => setPaperConfirmed(event.target.checked)} disabled={busy || !rubric.ready} description="If it differs, add the matching paper or key on the left." />
              </>
            ) : null}
            <details className="rounded-control border border-line bg-surface">
              <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>Add timing details (optional)</summary>
              <div className="px-3 pb-3">
                <SelfReportedTime value={time} onChange={setTime} disabled={busy || savingTime} />
              </div>
            </details>
            {sheet.fileMessage ? (
              <p role={sheet.fileMessage.tone === "error" ? "alert" : "status"} className={sheet.fileMessage.tone === "error" ? "text-dense text-danger" : "text-dense text-fg-muted"}>
                {sheet.fileMessage.text}
              </p>
            ) : null}
            {sheet.notice?.kind === "error" ? (
              <p role="alert" className="text-dense text-danger">
                {sheet.notice.message}
              </p>
            ) : null}
            {sendError ? (
              <p role="alert" className="text-dense text-danger">
                {sendError}
              </p>
            ) : null}
            {pendingTime ? <Button variant="secondary" className="max-w-full" busy={savingTime} onClick={() => void retryTime()}>Save self-reported details for report #{pendingTime}</Button> : null}
            <div className="flex flex-wrap items-center gap-3 border-t border-border-soft pt-4">
              <Button
                variant="primary"
                busy={busy}
                disabled={!!blocked || !sheet.file || sheet.checking || sheet.inspecting || !!sheet.pageProblem || !checks.every(Boolean) || !paperConfirmed || !!pendingTime}
                aria-describedby={blocked ? "upload-blocked" : undefined}
                onClick={() => void upload()}
              >
                {sheet.uploading && sheet.progress > 0 && sheet.progress < 100 ? `Uploading ${sheet.progress}%` : "Upload and grade"}
              </Button>
              {blocked ? (
                <p id="upload-blocked" className="text-dense text-fg-muted">
                  {blocked}
                </p>
              ) : !sheet.file ? (
                <p className="text-dense text-fg-muted">Choose your answer sheet.</p>
              ) : null}
            </div>
          </div>
        </Panel>
        <div className="min-w-0 empty:hidden xl:col-span-2 xl:row-start-3">
          <RubricDraftWorkbench state={rubric} disabled={busy} audience="student" />
        </div>

        <Panel
          id="grading"
          icon={History}
          title="Grading and reports"
          description="Latest sheets first · status updates automatically."
          className="min-w-0 xl:col-start-1 xl:row-start-2"
          flush
        >
          <SheetsTable
            sheets={sheets.data ? mine : null}
            history={history.data ?? []}
            loading={!sheets.data && sheets.loading}
            caption="Sheets being graded"
            error={
              !sheets.data && sheets.error ? (
                <ErrorState
                  what="Could not load your sheets."
                  onRetry={() => void sheets.reload()}
                  retrying={sheets.loading}
                  detail={errorMessage(sheets.error)}
                />
              ) : undefined
            }
            empty={<p className="text-sm text-fg-muted">Nothing is being graded. Sheets you upload here show their progress in this list.</p>}
          />
          <details className="border-t border-line-soft px-3 sm:px-4">
            <summary className={`min-h-11 cursor-pointer py-3 text-xs font-semibold text-heading ${focusRing}`}>Grading stages</summary>
            <p className="pb-3 text-xs text-fg-muted">Received · Validating · Needs input · Scoring · Report ready. Open a row to see its report or current progress.</p>
          </details>
        </Panel>
      </div>
    </div>
  );
}

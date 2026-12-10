"use client";

import { BookOpenCheck, FileText, Plus, Upload, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DocPreview } from "@/components/preview/doc-preview";
import { RubricDraftWorkbench, RubricSourceControl, RubricSourceToggle } from "@/components/rubrics/rubric-source";
import { useRubricSource } from "@/components/rubrics/use-rubric-source";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { MAX_UPLOAD_BYTES, DEFAULT_MAX_PDF_PAGES } from "@/components/workspace/format";
import { useSingleIntake } from "@/components/workspace/intake/use-single-intake";
import { PaperNotice, RubricMatchNotice } from "@/components/workspace/intake/paper-notice";
import { mismatchHeld } from "@/components/workspace/intake/paper";
import { Button, Checkbox, Field, FileDropzone, IconButton, Input, PageHeader, Panel, Select, Stepper, focusRing, useToast, type Step } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { routes } from "@/lib/routes";
import { saveSelfReport } from "@/lib/sheets-api";
import type { LanguageHint, RubricContent, SelfReportInput, Submission } from "@/lib/types";
import { LABELS } from "./format";
import { SheetQueue, queueRows, type SheetTab } from "./sheet-queue";
import { useMe, usePaperNames, useSheets } from "./use-student";
import { EMPTY_SELF_REPORT, PageTips, SelfReportedTime, selfReportInput } from "./test-sheet-upload";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.docx,application/pdf,image/png,image/jpeg,image/webp";
const STUDENT_AUDIENCE = { audience: "student" as const };

function size(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Moves focus into the upload form (which scrolls it into view). */
function focusUpload() {
  document.getElementById("upload")?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus();
}

/** One step of the upload form: a titled section under a divider (not a card inside the card). */
function FormSection({ id, icon: Icon, title, description, action, children }: {
  id: string;
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="min-w-0 border-t border-line-soft pt-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h4 id={id} className="flex items-center gap-2 text-sm font-bold text-heading">
            <Icon aria-hidden className="size-[18px] shrink-0 text-kpi-icon" strokeWidth={1.75} />
            {title}
          </h4>
          {description ? <p className="mt-0.5 text-dense text-fg-muted">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/**
 * /student/intake, Intake & review (journeys S18, S27-S31), laid out like the faculty Intake page: the
 * page's "Add answer sheet" opens the upload form (as does #upload; it starts open while nothing is
 * being graded), and the student's sheets that are not reports yet are listed by status. With none,
 * the list is one line under the form. The form grades a paper the student already solved: first the
 * question paper and/or its answer key, drafted into a key on the spot and checked on screen (there is
 * no saved key to pick), then the answer sheet, graded under the signed-in student's name and batch.
 * After an upload the form folds away and the sheet shows in the list.
 */
export function StudentUploadView() {
  const user = useSession();
  const me = useMe();
  const { toast } = useToast();
  const { health } = useHealth();
  const sheets = useSheets(me);
  const names = usePaperNames(me);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<number[]>([]);
  const [year, setYear] = useState("");
  const [source, setSource] = useState("");
  const [language, setLanguage] = useState<LanguageHint>("en");
  const [paperCode, setPaperCode] = useState("");
  const [time, setTime] = useState(EMPTY_SELF_REPORT);
  const [paperConfirmation, setPaperConfirmation] = useState<{ code: string; key: RubricContent | null } | null>(null);
  const [pendingTime, setPendingTime] = useState<number | null>(null);
  const [savingTime, setSavingTime] = useState(false);
  const [tab, setTab] = useState<SheetTab | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  // Decided once, when the list first loads: with nothing being graded the form starts open.
  const [formChecked, setFormChecked] = useState(false);
  const focusForm = useRef(false);
  const waiting = sheets.data ? queueRows(sheets.data).length : null;
  if (!formChecked && waiting !== null) {
    setFormChecked(true);
    if (!waiting) setFormOpen(true);
  }

  function openForm() {
    if (formOpen) return focusUpload();
    focusForm.current = true;
    setFormOpen(true);
  }

  // An "#upload" link (LABELS.upload across the student area) opens the form.
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash !== "#upload") return;
      focusForm.current = true;
      setFormOpen(true);
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!formOpen || !focusForm.current) return;
    focusForm.current = false;
    focusUpload();
  }, [formOpen]);

  const maxMb = health?.max_upload_mb && health.max_upload_mb > 0 ? health.max_upload_mb : MAX_UPLOAD_BYTES / (1024 * 1024);
  const maxPages = health?.max_pdf_pages && health.max_pdf_pages > 0 ? health.max_pdf_pages : DEFAULT_MAX_PDF_PAGES;
  const { reload } = sheets;

  // No re-grade offers here: those are for staff re-marking a whole intake.
  const rubric = useRubricSource(null);
  const sheet = useSingleIntake(
    (submission: Submission) => {
      setSent((prev) => [submission.id, ...prev]);
      setTab("progress");
      toast({ tone: "success", message: "Uploaded. Grading has started; follow it in Your answer sheets." });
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
    setPaperConfirmed(false);
    void sheet.chooseFile(file);
    // After the pick (which names the sheet after its file): the name always comes from the account.
    sheet.setStudentName(me.name);
  }

  async function upload() {
    if (pendingTime !== null || savingTime) return;
    setSendError(null);
    if (!rubric.ready) { setSendError("Check the answer key and choose Use this key first."); return; }
    if (!sheet.file) { setSendError("Choose your solved answer sheet first."); return; }
    if (sheet.checking || sheet.inspecting) { setSendError("Wait for the file check to finish, then try again."); return; }
    if (!paperConfirmed) { setSendError("Confirm that the paper code, question count and marking scheme match this key."); return; }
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
          setPaperConfirmed(false);
          // Folds away once everything is saved; a failed timing save keeps it open with its retry.
          let fold = true;
          if (Object.values(report).some((value) => value !== null && value !== undefined)) {
            setSavingTime(true);
            try {
              const saved = await saveSelfReport(submission.id, report);
              sheets.setData((previous) => (previous ?? []).map((row) => row.id === saved.id ? saved : row));
              setTime(EMPTY_SELF_REPORT);
              void reload();
            } catch (err) {
              fold = false;
              setPendingTime(submission.id);
              setSendError(`Your sheet was uploaded, but the self-reported details were not saved: ${errorMessage(err)}. Save them below; grading has already started.`);
            } finally {
              setSavingTime(false);
            }
          }
          if (fold) setFormOpen(false);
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
      setFormOpen(false);
      toast({ tone: "success", message: "Self-reported details saved with your report." });
      void reload();
    } catch (err) {
      setSendError(`Self-reported details could not be saved: ${errorMessage(err)}`);
    } finally { setSavingTime(false); }
  }

  const mine = (sheets.data ?? []).filter((s) => sent.includes(s.id));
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
        title={LABELS.intake}
        description="Upload your solved answer sheets and follow their grading here."
        primary={
          <Button variant="primary" size="lg" icon={Plus} aria-expanded={formOpen} aria-controls={formOpen ? "upload" : undefined} onClick={openForm}>
            {LABELS.upload}
          </Button>
        }
      />
      <div className="flex min-w-0 flex-col gap-4">
        <SheetQueue sheets={sheets} names={names} tab={tab} onTab={setTab} />
        {formOpen ? (
        <Panel
          id="upload"
          icon={Upload}
          title={LABELS.upload}
          description="Upload a solved answer sheet with its question paper or answer key to grade it."
          className={waiting === 0 ? "order-first" : undefined}
        >
        <div className="grid gap-4">
          <Stepper steps={steps} label="Solved paper upload progress" />
          {/* Key and sheet side by side, as on the faculty Intake page; stacked on phones. */}
          <div className="grid min-w-0 gap-4 min-[701px]:grid-cols-2 min-[701px]:items-start">
          <div className="grid min-w-0 gap-4">
          <FormSection id="upload-key" icon={BookOpenCheck} title="Question paper or answer key" action={<RubricSourceToggle state={rubric} disabled={busy} />}>
            <details className="mb-4 rounded-control border border-line bg-surface">
              <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>Paper details (optional)</summary>
              <div className="px-3 pb-3">
                <div className="grid gap-3 sm:grid-cols-2">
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
              </div>
            </details>
            <RubricSourceControl {...STUDENT_AUDIENCE} state={rubric} disabled={busy} bare />
          </FormSection>

          <div className="min-w-0 empty:hidden"><RubricDraftWorkbench state={rubric} disabled={busy} audience="student" /></div>
          {!rubric.ready && sendError ? <p role="alert" className="text-dense text-danger">{sendError}</p> : null}
          {!rubric.ready && pendingTime ? <Button busy={savingTime} onClick={() => void retryTime()}>Save self-reported details for report #{pendingTime}</Button> : null}
          </div>
          <FormSection
            id="upload-sheet"
            icon={FileText}
            title="Answer sheet"
            description={<><span className="font-medium text-fg">{user.name}</span> · {user.batchLabel} · from your account</>}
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
                  <IconButton icon={X} label="Remove this file" onClick={() => { sheet.clearFile(); setPaperConfirmed(false); }} disabled={busy} />
                </div>
              ) : (
                <FileDropzone
                  accept={ACCEPT}
                  onFiles={(files) => pick(files[0]?.file)}
                  maxSizeMb={Math.round(maxMb)}
                  prompt="Drop your answer sheet here"
                  hint={rubric.ready
                    ? `PDF, photos (JPG, PNG, WEBP) or Word, up to ${Math.round(maxMb)} MB and ${maxPages} pages. Photograph every page flat and in good light.`
                    : "Add the question paper or answer key first, then your answer sheet goes here."}
                  disabled={busy || !rubric.ready}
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
                  <PageTips />
                  <Checkbox label="I checked the paper code or set, question count and marking scheme against this key" checked={paperConfirmed} onChange={(event) => setPaperConfirmed(event.target.checked)} disabled={busy || !rubric.ready} description="If it differs, replace the paper or key above." />
                </>
              ) : null}
              <details className="rounded-control border border-line bg-surface">
                <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>Add timing details (optional)</summary>
                <div className="px-3 pb-3">
                  <SelfReportedTime value={time} onChange={setTime} disabled={busy || savingTime} />
                </div>
              </details>
              {sheet.fileMessage && !sheet.pageProblem ? (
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
                <p id="upload-error" role="alert" className="text-dense text-danger">
                  {sendError}
                </p>
              ) : null}
              {pendingTime ? <Button variant="secondary" className="max-w-full" busy={savingTime} onClick={() => void retryTime()}>Save self-reported details for report #{pendingTime}</Button> : null}
              <div className="flex flex-wrap items-center gap-3 border-t border-border-soft pt-4">
                <Button
                  variant="primary"
                  busy={busy}
                  disabled={pendingTime !== null}
                  aria-describedby={sendError ? "upload-error" : undefined}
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
          </FormSection>
          </div>
        </div>
        </Panel>
        ) : null}
      </div>
    </div>
  );
}

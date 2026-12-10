"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileText, Upload } from "lucide-react";
import { RubricDraftWorkbench, RubricSourceControl } from "@/components/rubrics/rubric-source";
import { useRubricSource, type KeyOrigin, type RubricTarget } from "@/components/rubrics/use-rubric-source";
import { focusRing, Notice, Panel, Segmented, Stepper } from "@/components/ui";
import type { Health, LanguageHint, Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { DEFAULT_MAX_PDF_PAGES, DEFAULT_VOICE, MAX_UPLOAD_BYTES, type VoiceSettings } from "./format";
import { BatchStaging } from "./intake/batch-staging";
import { DropZone } from "./intake/drop-zone";
import type { IntakeGate } from "./intake/gate";
import { BatchSelect, LanguageChips } from "./intake/intake-options";
import { SingleSheetPanel, SingleSubmit } from "./intake/single-sheet";
import {
  isVoiceRow,
  NO_KEY_MESSAGE,
  UPLOAD_CONCURRENCY,
  useBatchIntake,
  type UploadContext,
} from "./intake/use-batch-intake";
import { useSingleIntake, type SheetIdentity } from "./intake/use-single-intake";
import { rubricQuestionOptions } from "./intake/voice-fields";
import { intakeSteps } from "./intake-steps";
import { PaperCodeForm, TestAssignmentSelect, TestKeyNote, useTestKey } from "./test-key";

type Mode = "single" | "batch";

const MOBILE_SECTION = "max-[700px]:rounded-none max-[700px]:border-0 max-[700px]:bg-none max-[700px]:shadow-none max-[700px]:[&>div]:mx-0 max-[700px]:[&>div]:px-0 max-[700px]:[&>div:first-child]:pt-0";

interface UploadCardProps {
  health: Health | null;
  /** SHA-256 -> earlier submission (from the queue) for the "seen before / OCR cache" hint. */
  knownHashes: Map<string, Submission>;
  /** The polled queue: this intake's sheets (for "Re-grade with this key"). */
  submissions: Submission[] | null;
  onUploaded: (submission: Submission) => void;
  /** A batch run started: the queue shows the intake-batch banner for this id. */
  onIntakeStarted?: (intakeBatchId: string) => void;
  /** Sheets were queued for a re-grade: refresh the queue. */
  onQueueChanged?: () => void;
  /** Review actions beside the upload panel above 1100 px. */
  aside?: ReactNode;
  /** A saved test (?test=<id>): printed sheets use its fixed key and sheet endpoint. */
  testId?: number | null;
  /**
   * A student's own upload: one sheet, the name (and roll no) from the session and the batch fixed;
   * no batch mode and no batch picker.
   */
  identity?: (SheetIdentity & { batchId?: number | null }) | null;
  /** Where the "Follow it" link after an upload goes (the staff report by default). */
  reportHref?: (submissionId: number) => string;
}

/**
 * Intake card. Single sheet (one student) or Batch / folder (many files, staged and checked in
 * the browser, uploaded 3 at a time). Saved tests use their fixed answer key; loose sheets bring
 * their own key. Sheets sent while a loose key is drafted wait until it is ready.
 */
export function UploadCard({
  health,
  knownHashes,
  submissions,
  onUploaded,
  onIntakeStarted,
  onQueueChanged,
  aside,
  testId = null,
  identity = null,
  reportHref,
}: UploadCardProps) {
  const ids = useId();
  const [mode, setMode] = useState<Mode>("single");
  const [languages, setLanguages] = useState<LanguageHint[]>(["en"]);
  const [pickedBatch, setBatchId] = useState<number | null>(null);
  const [pickedAssignment, setAssignment] = useState<{ testId: number; id: number } | null>(null);
  /**
   * Sheets queued in the browser until the answer key is ready: the staged file / rows queued (a
   * file removed or replaced, or a cleared batch, is no longer queued) and the key's hand-edit count.
   */
  const [queuedSingle, setQueuedSingle] = useState<{ file: File; edits: number } | null>(null);
  const [queuedBatch, setQueuedBatch] = useState<{ rows: Set<string>; edits: number } | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  /** An upload was clicked with no answer key: the key column is highlighted with the reason. */
  const [keyNudge, setKeyNudge] = useState(false);
  /** A queued send is in flight (the effect below must not start it twice). */
  const flushing = useRef(false);

  const maxMb = health?.max_upload_mb && health.max_upload_mb > 0 ? health.max_upload_mb : MAX_UPLOAD_BYTES / (1024 * 1024);
  const maxBytes = Math.round(maxMb * 1024 * 1024);
  const maxPages = health?.max_pdf_pages && health.max_pdf_pages > 0 ? health.max_pdf_pages : DEFAULT_MAX_PDF_PAGES;
  const rubricRef = useRef<HTMLDivElement>(null);
  const ocrCacheEnabled = health?.ocr_cache_enabled ?? false;
  // Voice answers (FR-2.8): unknown health = assume on (the server enforces voice_disabled).
  const voice: VoiceSettings = health
    ? {
        enabled: health.voice_enabled ?? DEFAULT_VOICE.enabled,
        ready: health.voice_ready ?? DEFAULT_VOICE.ready,
        model: health.transcription_model || DEFAULT_VOICE.model,
      }
    : DEFAULT_VOICE;

  const rubric = useRubricSource(submissions, onQueueChanged);
  const testKey = useTestKey(testId);
  const assignment = testKey?.status === "loaded" && pickedAssignment?.testId === testId
    ? testKey.assignments.find((item) => item.id === pickedAssignment.id) : undefined;
  const assignmentId = assignment?.id ?? null;
  const batchId = identity ? (identity.batchId ?? null) : assignment?.batch_id ?? pickedBatch;
  const keyReady = testId === null ? rubric.ready : testKey?.status === "loaded" && testKey.test.status !== "draft";
  // Printed papers are compared with the key's snapshot on the server (it exists after the first upload).
  const inspectRubricId = testId === null ? rubric.inspectRubricId : null;
  const single = useSingleIntake(onUploaded, maxBytes, voice.enabled, inspectRubricId, identity);
  const batch = useBatchIntake(maxBytes, voice.enabled, inspectRubricId);
  // Sheets waiting for another upload to save the key count as busy: the key and options they go
  // with stay as they are until they are sent.
  const busy =
    single.uploading ||
    single.waiting ||
    batch.running ||
    batch.pendingRun ||
    batch.views.some((v) => v.row.phase === "uploading" || v.waiting);
  const regrading = testId === null && rubric.regrade.running;
  const questions = testId === null ? rubricQuestionOptions(rubric) : [];
  const questionNumbers = questions.map((q) => q.question);
  const voiceStaged = mode === "single" ? single.isVoice : batch.views.some((v) => isVoiceRow(v.row));
  const noKey = testId === null && rubric.status === "none";

  /**
   * This render's intakes and settings. An upload click can wait for another upload to save the key
   * on the server: when it goes, it runs with these (the latest render), not with the render of the
   * click. The intakes read their rows from refs, so a row is never sent twice.
   */
  const latest = useRef({ single, batch, testId, assignmentId, languages, batchId, questionNumbers, onUploaded, onIntakeStarted });
  useEffect(() => {
    latest.current = { single, batch, testId, assignmentId, languages, batchId, questionNumbers, onUploaded, onIntakeStarted };
  });

  // A file dropped just outside the drop zone must not make the browser navigate away from the demo.
  useEffect(() => {
    const preventFileNavigation = (e: globalThis.DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", preventFileNavigation);
    window.addEventListener("drop", preventFileNavigation);
    return () => {
      window.removeEventListener("dragover", preventFileNavigation);
      window.removeEventListener("drop", preventFileNavigation);
    };
  }, []);

  /** What one upload sends: the key (snapshot id or inline) with the settings as they are now. */
  function contextFor(target?: RubricTarget): UploadContext {
    const now = latest.current;
    return {
      testId: now.testId ?? undefined,
      assignmentId: now.assignmentId ?? undefined,
      rubricId: target?.rubricId,
      rubricHash: target?.rubricHash,
      rubricJson: target?.rubricJson,
      rubricSourceFile: target?.rubricSourceFile,
      rubricKeyFile: target?.rubricKeyFile,
      rubricSourceRole: target?.rubricSourceRole,
      onRubricCreated: target?.created,
      onRubricLost: target?.lost,
      languages: now.languages,
      batchId: now.batchId,
      questionNumbers: now.questionNumbers,
      onUploaded: now.onUploaded,
      onIntakeStarted: now.onIntakeStarted,
    };
  }

  async function uploadWithKey(go: (target?: RubricTarget) => Promise<void>): Promise<boolean> {
    if (testId === null) return rubric.upload(go);
    if (!keyReady) return false;
    await go();
    return true;
  }

  /**
   * One upload click. Its sheets show "waiting" at once (their buttons disabled, one click per sheet)
   * until the upload starts - at once, or after another upload saved the key on the server - and it
   * runs with the state of that moment. False when the key is not valid then.
   */
  async function sendHeld(keys: string[], run: boolean, go: (target?: RubricTarget) => Promise<unknown>): Promise<boolean> {
    let started = false;
    try {
      return await uploadWithKey(async (target) => {
        started = true;
        latest.current.batch.release(keys, run);
        await go(target);
      });
    } finally {
      if (!started) latest.current.batch.release(keys, run);
    }
  }

  /**
   * Send with the key as it is now (the queued flag clears once it goes). False when the key is not
   * valid now - e.g. edited while another upload ran: queued sheets keep waiting. True when there was
   * nothing to send (the sheets already wait for an earlier click).
   */
  async function send(which: Mode): Promise<boolean> {
    if (which === "single") {
      if (!single.hold()) return true;
      let started = false;
      try {
        return await uploadWithKey(async (target) => {
          started = true;
          const now = latest.current.single;
          now.release();
          setQueuedSingle(null);
          await now.submit(contextFor(target));
        });
      } finally {
        if (!started) latest.current.single.release();
      }
    }
    const keys = batch.hold("uploadable");
    if (keys.length === 0) return true;
    return sendHeld(keys, true, (target) => {
      setQueuedBatch(null);
      return latest.current.batch.start(contextFor(target));
    });
  }

  /** Upload click with no key yet: point at the key column instead of a disabled button. */
  function nudgeKey() {
    setKeyNudge(true);
    rubricRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    rubricRef.current?.querySelector<HTMLElement>("[data-key-drop] button:not(:disabled)")?.focus({ preventScroll: true });
  }

  /** Upload click: send now when the key is ready, else queue the sheets (and start a draft that is due). */
  function request(which: Mode) {
    setSendError(null);
    if (noKey) return nudgeKey();
    if (regrading) return;
    if (which === "single" ? !single.check() : !batch.check()) return;
    if (keyReady) {
      void send(which).then((sent) => {
        if (!sent) setSendError(NO_KEY_MESSAGE);
      });
      return;
    }
    if (testId !== null) return;
    if (which === "single") {
      if (single.file) setQueuedSingle({ file: single.file, edits: rubric.edits });
    } else {
      setQueuedBatch({ rows: new Set(batch.views.filter((v) => v.uploadable).map((v) => v.row.key)), edits: rubric.edits });
    }
    rubric.ensureDraft();
  }

  /** "Retry" on one rejected row, or "Retry rejected" (key null) for the rejected rows not already waiting. */
  async function retry(key: string | null) {
    setSendError(null);
    if (noKey || regrading) return;
    const keys = batch.hold(key === null ? "rejected" : { key });
    if (keys.length === 0) return;
    const sent = await sendHeld(keys, key === null, (target) =>
      key === null
        ? latest.current.batch.start(contextFor(target), true, keys)
        : latest.current.batch.retryRow(key, contextFor(target)),
    );
    if (!sent) setSendError(NO_KEY_MESSAGE);
  }

  const singleWaiting = testId === null && !!queuedSingle && queuedSingle.file === single.file;
  const batchWaiting = testId === null && !!queuedBatch && batch.views.some((v) => v.uploadable && queuedBatch.rows.has(v.row.key));
  // Queued before a hand edit made the key valid: they wait for a click, not the keystroke that did it.
  const singleHeld = !!queuedSingle && singleWaiting && rubric.ready && queuedSingle.edits !== rubric.edits;
  const batchHeld = !!queuedBatch && batchWaiting && rubric.ready && queuedBatch.edits !== rubric.edits;

  // Queued sheets go the moment the draft is ready (nothing left to fix), one upload per pass: the
  // next pass sees the key as it is then. The first upload sends the key inline; the server keeps it
  // as this intake's snapshot for the rest.
  useEffect(() => {
    if (testId !== null || !rubric.ready || regrading || flushing.current || busy) return;
    const which: Mode | null = singleWaiting && !singleHeld ? "single" : batchWaiting && !batchHeld ? "batch" : null;
    if (!which) return;
    flushing.current = true;
    void send(which).finally(() => {
      flushing.current = false;
    });
  });

  // No key yet is not a block: the button stays on and a click points at the key column.
  const blockedReason = testId !== null && !keyReady
    ? testKey?.status === "loaded" ? "Approve the saved test before uploading printed sheets." : "Uploads are paused until the saved test is ready."
    : regrading
      ? "The re-grade with this key is being queued. Upload when it is done."
      : null;
  const singleGate: IntakeGate = {
    blocked: blockedReason,
    waiting: testId !== null || rubric.ready ? null : rubric.waitingNote,
    queued: singleWaiting && !singleHeld,
    held: singleHeld,
    send: () => request("single"),
    cancel: () => setQueuedSingle(null),
  };
  const batchGate: IntakeGate = {
    blocked: blockedReason,
    waiting: testId !== null || rubric.ready ? null : rubric.waitingNote,
    queued: batchWaiting && !batchHeld,
    held: batchHeld,
    send: () => request("batch"),
    cancel: () => setQueuedBatch(null),
  };

  /** A staged file becomes the answer-key source (a key paper, the printed question paper, or a ticked key copy). */
  function takeFileForKey(file: File, how: KeyOrigin) {
    rubric.draftFromFile(file, { keyFromMarks: how === "ticks", origin: how });
    rubricRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  const waitingSheets =
    (singleWaiting ? 1 : 0) +
    (batchWaiting && queuedBatch ? batch.views.filter((v) => v.uploadable && queuedBatch.rows.has(v.row.key)).length : 0);
  const steps = intakeSteps(testId === null ? rubric : {
    ...rubric,
    status: keyReady ? "ready" : "drafting",
    content: null,
    sheets: (submissions ?? []).filter((sheet) => sheet.test_id === testId),
  }, waitingSheets);
  if (testId !== null) steps[0] = {
    id: "key", label: "Answer key",
    state: keyReady ? "done" : testKey?.status === "error" || testKey?.status === "loaded" ? "error" : "current",
    description: keyReady ? "Saved test's fixed key" : testKey?.status === "loaded" ? "Paper needs approval" : testKey?.status === "error" ? "Saved test unavailable" : "Loading saved test",
  };

  const batchCount = batch.views.length;
  const modes = [
    { value: "single" as const, label: "Single sheet", disabled: busy },
    {
      value: "batch" as const,
      label: (
        <>
          Batch or folder
          {batchCount > 0 ? <span className="ml-1.5 tabular-nums">{batchCount}</span> : null}
        </>
      ),
      disabled: busy,
    },
  ];

  return (
    <div className={cn("grid min-w-0 gap-4", aside ? "min-[1101px]:grid-cols-[minmax(0,5fr)_minmax(205px,1fr)] min-[1101px]:items-start" : null)}>
      <Panel
        id="upload"
        titleId={`${ids}-title`}
        title="Add answer sheets"
        icon={Upload}
        action={identity ? null : <Segmented<Mode> label="Upload mode" value={mode} onChange={setMode} options={modes} />}
        flush
      >

        <div className="border-b border-border-soft px-3 py-3 sm:px-4 min-[1101px]:px-[11px] min-[1101px]:py-2.5">
          <Stepper steps={steps} label="Grading steps for this upload" className="max-[700px]:hidden" />
          <ol aria-label="Grading steps for this upload" className="hidden min-w-0 grid-cols-3 gap-2 max-[700px]:grid">
            {steps.map((step, i) => (
              <li key={step.id} aria-current={step.state === "current" ? "step" : undefined} title={typeof step.description === "string" ? step.description : undefined} className="flex min-w-0 items-start gap-1 text-xs">
                <span aria-hidden className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border font-semibold tabular-nums", step.state === "done" ? "border-success bg-success-soft text-success" : step.state === "error" ? "border-danger bg-danger-soft text-danger" : step.state === "current" ? "border-primary bg-primary-soft text-primary" : "border-border-strong text-fg-muted")}>{i + 1}</span>
                <span className={cn("min-w-0 pt-0.5", step.state === "current" ? "font-semibold text-heading" : "text-fg-muted")}>
                  {step.label}
                  <span className="sr-only">, {step.state === "done" ? "complete" : step.state === "error" ? "needs attention" : step.state === "current" ? "current step" : "not started"}{step.description ? <>. {step.description}</> : null}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div className="grid min-w-0 gap-4 px-3 py-3 sm:px-4 min-[701px]:grid-cols-2 min-[701px]:gap-0 min-[1101px]:px-[11px]">
          {/* ---------------- The answer key (first: every upload is graded with it) ---------------- */}
          <div ref={rubricRef} className={cn("min-w-0 min-[701px]:border-r min-[701px]:border-border-soft min-[701px]:pr-4", keyNudge && noKey && "rounded-panel outline-2 outline-offset-4 outline-danger")}>
            {keyNudge && noKey ? (
              <p role="alert" className="mb-2 text-sm font-medium text-danger">
                Add the answer key or the question paper first: every sheet is graded with it.
              </p>
            ) : null}
            {testKey ? <div className="min-w-0 space-y-3">
              <TestKeyNote state={testKey} />
              {testKey.status === "loaded" ? <TestAssignmentSelect state={testKey} value={assignmentId} disabled={busy}
                onChange={(id) => setAssignment(id === null ? null : { testId: testKey.id, id })} /> : null}
            </div> : <RubricSourceControl state={rubric} disabled={busy} className={MOBILE_SECTION}>
              <PaperCodeForm />
            </RubricSourceControl>}
          </div>

          {/* ---------------- The answer sheets ---------------- */}
          <div className="@container min-w-0 border-t border-border-soft pt-4 min-[701px]:border-t-0 min-[701px]:pt-0 min-[701px]:pl-4">
            <Panel title={mode === "single" ? "Answer Sheet" : "Answer Sheets"} icon={FileText} className={MOBILE_SECTION}>
            {mode === "single" ? (
              <SingleSheetPanel
                intake={single}
                maxMb={Math.round(maxMb)}
                maxPages={maxPages}
                knownHashes={knownHashes}
                ocrCacheEnabled={ocrCacheEnabled}
                voice={voice}
                questions={questions}
                onUseForKey={testId === null ? takeFileForKey : undefined}
                canUseAsPaper={noKey}
              />
            ) : (
              <div className="space-y-3">
                <DropZone
                  mode="batch"
                  disabled={batch.running}
                  maxMb={Math.round(maxMb)}
                  maxPages={maxPages}
                  voiceEnabled={voice.enabled}
                  onFiles={(files) => void batch.addFiles(files)}
                />
                <details className="group min-w-0 rounded-control border border-border bg-surface px-3">
                  <summary className={cn("flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-control text-xs font-semibold text-heading [&::-webkit-details-marker]:hidden", focusRing)}>
                    Batch guidance
                    <ChevronDown className="size-4 shrink-0 text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
                  </summary>
                  <ul className="list-disc space-y-1 break-words pb-3 pl-4 text-xs text-fg-muted">
                  <li>
                    Each file becomes one student. The name comes from the file name
                    (answer_sheet_aarav_sharma.png becomes Aarav Sharma) or its sub-folder; other files are listed as
                    skipped.
                  </li>
                  <li>
                    Sub-folders are read too; a file one level down takes its folder&apos;s name as the student name.
                  </li>
                  <li>
                    Files upload {UPLOAD_CONCURRENCY} at a time, and a rejected file never holds up the rest.
                  </li>
                  <li>
                    A printed paper that carries its own answer key is marked so you can use it as the key. A paper that
                    does not match the key is held for your review.
                  </li>
                  </ul>
                </details>
              </div>
            )}
            {/* Options for the sheets: they apply to the answer sheets only, so they sit with them. */}
            <div className="mt-4 space-y-4 border-t border-border-soft pt-4">
              <LanguageChips value={languages} onChange={setLanguages} disabled={busy} voice={voiceStaged} />
              {identity ? null : (
                <BatchSelect value={batchId} onChange={setBatchId} fallback={health?.batch ?? null} disabled={busy || assignment?.batch_id != null} />
              )}
            </div>
            </Panel>
          </div>
        </div>

        {/* ---------------- The one primary action ---------------- */}
        <div className="space-y-3 border-t border-border-soft px-3 py-3 sm:px-4 min-[1101px]:px-[11px]">
          {mode === "single" ? (
            <SingleSubmit intake={single} gate={singleGate} reportHref={reportHref} />
          ) : (
            <p className="text-dense text-fg-muted">
              The answer key, answer language and batch apply to every staged sheet. Check the staged rows below, then
              upload them.
            </p>
          )}
          {sendError ? (
            <Notice tone="bad">{sendError}</Notice>
          ) : null}
        </div>
      </Panel>

      {/* Review actions move below the upload panel at 1100 px and narrower. */}
      {aside ? <div className="order-last min-w-0 min-[1101px]:order-none">{aside}</div> : null}

      <div className={cn("min-w-0 empty:hidden", aside ? "min-[1101px]:col-span-2" : null)}>
        {testId === null ? <RubricDraftWorkbench state={rubric} disabled={busy} waitingSheets={waitingSheets} /> : null}
      </div>

      {mode === "batch" ? (
        <div className={cn("min-w-0 empty:hidden", aside ? "min-[1101px]:col-span-2" : null)}>
          <BatchStaging
            intake={batch}
            gate={batchGate}
            keyReady={keyReady && !regrading}
            onRetry={(key) => void retry(key)}
            onRetryRejected={() => void retry(null)}
            knownHashes={knownHashes}
            ocrCacheEnabled={ocrCacheEnabled}
            voice={voice}
            questions={questions}
            onUseForKey={testId === null ? takeFileForKey : undefined}
            canUseAsPaper={noKey}
          />
        </div>
      ) : null}
    </div>
  );
}

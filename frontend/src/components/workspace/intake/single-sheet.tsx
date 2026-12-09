"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useId } from "react";
import { AlertTriangle, Clock, Loader2, X } from "lucide-react";
import { btn, field, helper, iconBtn, label, link, Notice, Progress } from "@/components/ui";
import { DocPreview } from "@/components/preview/doc-preview";
import type { KeyOrigin } from "@/components/rubrics/use-rubric-source";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fileKindLabel, formatBytes, shortHash, type VoiceSettings } from "../format";
import { DropZone } from "./drop-zone";
import { KEY_SAVE_WAIT, keySaveNote, queuedNote, type IntakeGate } from "./gate";
import { mismatchHeld } from "./paper";
import { PaperNotice, RubricMatchNotice } from "./paper-notice";
import type { SingleIntake } from "./use-single-intake";
import { VoiceChip, VoiceNotes, VoiceQuestionSelect, type VoiceQuestionOption } from "./voice-fields";

/** Left column of single-sheet mode: drop zone, attached-file chip with custody hash, name + roll no. */
export function SingleSheetPanel({
  intake,
  maxMb,
  maxPages,
  knownHashes,
  ocrCacheEnabled,
  voice,
  questions,
  onUseForKey,
  canUseAsPaper = false,
}: {
  intake: SingleIntake;
  maxMb: number;
  /** Health.max_pdf_pages. */
  maxPages?: number;
  knownHashes: Map<string, Submission>;
  ocrCacheEnabled: boolean;
  voice: VoiceSettings;
  /** Questions of the answer key (for a per-question voice recording). */
  questions: VoiceQuestionOption[];
  /**
   * Make this file the intake's answer-key source: "key" and "ticks" take it off as a sheet; "paper"
   * (the printed question paper) keeps it staged as the student's sheet.
   */
  onUseForKey?: (file: File, how: KeyOrigin) => void;
  /** No answer key yet: a printed paper can be the question paper. */
  canUseAsPaper?: boolean;
}) {
  const ids = useId();
  const { file } = intake;
  const isBlurryDemo = file !== null && /blurry/i.test(file.name);
  const seenBefore = intake.hash ? (knownHashes.get(intake.hash) ?? null) : null;
  // A page thumbnail once the bytes are checked (audio gets its player below instead).
  const showThumb = file !== null && !intake.isVoice && !!intake.signature && !intake.signature.error;
  const nameId = `${ids}-student`;
  const rollId = `${ids}-roll`;

  return (
    <div className="space-y-4">
      <DropZone
        mode="single"
        disabled={intake.locked}
        hasFile={file !== null}
        error={intake.fileMessage?.tone === "error"}
        maxMb={maxMb}
        maxPages={maxPages}
        voiceEnabled={voice.enabled}
        hintId={`${ids}-hint`}
        onFiles={(files, meta) => {
          const first = files[0];
          if (!first) return;
          const note =
            files.length > 1
              ? `Only one answer sheet per student in this mode - using "${first.file.name}". Switch to Batch / folder for several.`
              : meta.hadFolder
                ? `A folder was dropped - using "${first.file.name}". Switch to Batch / folder to stage every file.`
                : undefined;
          void intake.chooseFile(first.file, note);
        }}
      />

      {file ? (
        <div className="flex items-start gap-3 rounded-control border border-border-soft p-3">
          {/* Thumbnail beside the details from 640px, above them on phones. */}
          <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-start">
            {showThumb ? (
              <DocPreview
                label="Answer sheet"
                source={{ kind: "file", file }}
                size="sm"
                className="w-[120px] shrink-0 border-0 p-0"
              />
            ) : null}
            <div className="min-w-0 flex-1">
              <p
                className="flex min-w-0 items-center gap-2 text-sm font-medium text-heading"
                title={intake.hash ? `${file.name}, SHA-256 ${shortHash(intake.hash, 12)}` : file.name}
              >
                <span className="truncate">{file.name}</span>
                {intake.isVoice ? <VoiceChip className="shrink-0" /> : null}
              </p>
              <p className="text-xs text-fg-muted">
                {fileKindLabel(file)}, {formatBytes(file.size)}
                {intake.checking ? ". Checking the file…" : null}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={intake.clearFile}
            disabled={intake.locked}
            className={iconBtn}
            aria-label={`Remove ${file.name}`}
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      ) : null}

      {file && intake.isVoice ? (
        <div className="space-y-3 rounded-control border border-border-soft p-3">
          {intake.previewUrl ? (
            <audio controls preload="metadata" src={intake.previewUrl} className="h-11 w-full" aria-label={`Preview ${file.name}`} />
          ) : null}
          <VoiceQuestionSelect
            id={`${ids}-voice-q`}
            value={intake.voiceQuestion}
            onChange={intake.setVoiceQuestion}
            questions={questions}
            disabled={intake.locked}
          />
          <p className={cn(helper, "-mt-2")}>
            With the whole recording, each answer is matched to its question. Pick a question when the student recorded
            one answer.
          </p>
          <VoiceNotes voice={voice} />
        </div>
      ) : null}

      {file && !intake.isVoice ? (
        <PaperNotice
          inspection={intake.inspection}
          inspecting={intake.inspecting}
          dismissed={intake.paperNoticeDismissed}
          disabled={intake.locked}
          canUseAsPaper={canUseAsPaper}
          onUseForKey={
            onUseForKey
              ? (how: KeyOrigin) => {
                  onUseForKey(file, how);
                  if (how !== "paper") intake.clearFile();
                }
              : null
          }
          onDismiss={intake.dismissPaperNotice}
        />
      ) : null}
      {file && !intake.isVoice && (intake.inspection?.role !== "answer_key_paper" || intake.paperNoticeDismissed) ? (
        <RubricMatchNotice
          match={intake.rubricMatch}
          checking={intake.matchChecking}
          held={mismatchHeld(intake.inspection)}
        />
      ) : null}
      {intake.pageProblem && intake.fileMessage?.tone !== "error" ? (
        <Notice tone="bad">
          {intake.pageProblem}. Split the PDF into smaller files, or ask your administrator to raise the page limit.
        </Notice>
      ) : null}

      {intake.signature?.warning ? (
        <p className="flex items-start gap-1.5 text-xs text-warning">
          <AlertTriangle className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          {intake.signature.warning}
        </p>
      ) : null}
      {seenBefore ? (
        <p className={helper}>
          This file was uploaded before as #{seenBefore.id} ({seenBefore.student_name}).
          {ocrCacheEnabled ? " Its earlier reading is reused, so reading it again costs nothing." : ""}
        </p>
      ) : null}

      {intake.fileMessage?.tone === "error" ? (
        <Notice tone="bad">
          {intake.fileMessage.text}
        </Notice>
      ) : intake.fileMessage?.tone === "info" ? (
        <Notice tone="info">
          {intake.fileMessage.text}
        </Notice>
      ) : null}

      {intake.identityFixed ? (
        <p className="text-sm text-heading">
          <span className={cn(label, "block")}>Student</span>
          <span className="font-medium">{intake.studentName}</span>
          {intake.rollNo ? <span className="text-fg-muted">, roll no {intake.rollNo}</span> : null}
        </p>
      ) : (
        <>
      <div className="grid gap-3 @xs:grid-cols-[minmax(0,1fr)_8rem]">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={nameId} className={label}>
            Student name <span className="text-danger" aria-hidden>*</span>
          </label>
          <input
            id={nameId}
            type="text"
            required
            maxLength={120}
            autoComplete="off"
            placeholder="e.g. Aisha Verma"
            value={intake.studentName}
            disabled={intake.locked}
            aria-invalid={intake.nameError ? true : undefined}
            aria-describedby={intake.nameError ? `${nameId}-error` : `${rollId}-help`}
            onChange={(e) => intake.setStudentName(e.target.value)}
            className={field}
          />
          {intake.nameError ? (
            <p id={`${nameId}-error`} className="text-xs text-danger">
              {intake.nameError}
            </p>
          ) : null}
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={rollId} className={label}>
            Roll no (optional)
          </label>
          <input
            id={rollId}
            type="text"
            maxLength={40}
            autoComplete="off"
            placeholder="e.g. NA-0412"
            value={intake.rollNo}
            disabled={intake.locked}
            aria-describedby={`${rollId}-help`}
            onChange={(e) => intake.setRollNo(e.target.value)}
            className={field}
          />
        </div>
      </div>
      <p id={`${rollId}-help`} className={cn(helper, "-mt-2")}>
        The roll no links this student&apos;s tests over time; without it the name is used.
      </p>
        </>
      )}

      {isBlurryDemo ? (
        <Notice tone="warn">
          <span>Sample low-quality scan: this sheet will wait for your review before it is graded.</span>
        </Notice>
      ) : null}
    </div>
  );
}

/**
 * Right-column submit button, progress and result notice for single-sheet mode. Disabled until the
 * intake has an answer-key source; while the key is drafted a click queues the sheet, and it is
 * sent the moment the key is ready.
 */
export function SingleSubmit({
  intake,
  gate,
  reportHref,
}: {
  intake: SingleIntake;
  gate: IntakeGate;
  /** Where "Follow it" goes: the staff report by default; a student's upload passes its own report route. */
  reportHref?: (submissionId: number) => string;
}) {
  const staff = useStaffRoutes();
  const reportRoute = reportHref ?? staff.report;
  const ids = useId();
  const { uploading, waiting, progress, notice } = intake;
  const queued = gate.queued && !!intake.file;
  const blocked = !!gate.blocked;
  const disabled = uploading || waiting || intake.checking || !!intake.pageProblem || blocked || queued;
  const status = waiting ? (
    <p className={helper} role="status" aria-live="polite">
      {keySaveNote("this sheet goes")}
    </p>
  ) : blocked ? (
    <p id={`${ids}-why`} className="text-xs text-warning">
      {gate.blocked}
    </p>
  ) : queued ? (
    <p id={`${ids}-why`} className={helper} role="status" aria-live="polite">
      {queuedNote("This sheet is", gate.waiting)}{" "}
      <button type="button" onClick={gate.cancel} className={cn(link, "underline")}>
        Cancel
      </button>
    </p>
  ) : gate.waiting ? (
    <p id={`${ids}-why`} className={helper}>
      {gate.waiting} A click queues the sheet; it is sent the moment the key is ready.
    </p>
  ) : gate.held && !uploading ? (
    <p className={helper} role="status">
      The key was edited after this sheet was queued. Check it, then send it.
    </p>
  ) : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-end">
        {status ? <div className="min-w-0 sm:mr-auto sm:max-w-md">{status}</div> : null}
        <button
          type="button"
          onClick={gate.send}
          disabled={disabled}
          aria-describedby={blocked || gate.waiting ? `${ids}-why` : undefined}
          className={cn(
            // While the key is not ready the next step is elsewhere (drafting, the key check): not the primary.
            gate.waiting && !queued ? btn.secondary : btn.primary,
            "relative w-full overflow-hidden sm:w-auto sm:min-w-44",
            (uploading || waiting) && "disabled:cursor-wait",
          )}
        >
          {uploading ? (
            <span className="absolute inset-y-0 left-0 bg-primary/15" style={{ width: `${progress}%` }} aria-hidden />
          ) : null}
          <span className="relative flex items-center gap-2">
            {uploading ? (
              <>
                <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
                {progress < 100 ? `Uploading… ${progress}%` : "Checking and queuing…"}
              </>
            ) : waiting ? (
              <>
                <Clock className="size-4" strokeWidth={1.75} aria-hidden />
                {KEY_SAVE_WAIT}
              </>
            ) : intake.checking ? (
              <>
                <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden />
                Checking the file…
              </>
            ) : queued ? (
              <>
                <Clock className="size-4" strokeWidth={1.75} aria-hidden />
                Queued until the key is ready
              </>
            ) : gate.held ? (
              "Send the waiting sheet"
            ) : gate.waiting ? (
              "Upload when the key is ready"
            ) : (
              "Upload and grade"
            )}
          </span>
        </button>
      </div>
      {uploading ? (
        <Progress value={progress} label="Upload Progress" />
      ) : null}

      <div aria-live="polite">
        {notice?.kind === "success" ? (
          <Notice tone="ok">
            {notice.message}
            {notice.submission ? (
              <Link href={reportRoute(notice.submission.id)} className={cn(link, "ml-2 underline")}>
                Follow it
              </Link>
            ) : null}
          </Notice>
        ) : notice?.kind === "error" ? (
          <Notice tone="bad">
            {notice.message}
          </Notice>
        ) : null}
      </div>
    </div>
  );
}

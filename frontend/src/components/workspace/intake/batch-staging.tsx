"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Info,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Replace,
  Trash2,
  XCircle,
} from "lucide-react";
import type { KeyOrigin } from "@/components/rubrics/use-rubric-source";
import type { Submission } from "@/lib/types";
import { btn, field, Menu, Panel, Tag } from "@/components/ui";
import { cn } from "@/lib/utils";
import { ACCEPT_ATTR, formatBytes, shortHash, type VoiceSettings } from "../format";
import { codeLabel } from "./codes";
import { KEY_SAVE_WAIT, keySaveNote, queuedNote, type IntakeGate } from "./gate";
import { matchTag, mismatchHeld, paperTag } from "./paper";
import { SheetThumb } from "./sheet-thumb";
import {
  isVoiceRow,
  summarize,
  UPLOAD_CONCURRENCY,
  type BatchIntake,
  type RowView,
} from "./use-batch-intake";
import { VoiceChip, VoiceNotes, VoiceQuestionSelect, type VoiceQuestionOption } from "./voice-fields";

/** The shared field (components/ui): 44 px with 16 px text on phones. */
const cellInput = field;

/** #, student, sheet thumbnail, file, duplicate check, status, actions (stacked below lg). */
const GRID =
  "lg:grid lg:grid-cols-[2rem_minmax(0,1.35fr)_7.5rem_minmax(0,1.25fr)_8.5rem_minmax(0,1fr)_7.5rem] lg:items-start lg:gap-3";

function StatusChip({ view }: { view: RowView }) {
  const { row, blocked, skippedAsDuplicate } = view;
  let tone: "neutral" | "info" | "ok" | "warn" | "bad" = "neutral";
  let text: string;
  let Icon = Info;
  let spin = false;
  let title = row.errorDetail ?? blocked?.message ?? undefined;
  if (view.waiting) {
    tone = "info";
    text = "Waiting to upload";
    Icon = Clock;
    title = keySaveNote("this sheet goes");
  } else if (row.phase === "checking") {
    tone = "info";
    text = "Checking…";
    Icon = Loader2;
    spin = true;
  } else if (row.phase === "uploading") {
    tone = "info";
    text = row.percent >= 100 ? "Checking…" : `Uploading ${row.percent}%`;
    Icon = Loader2;
    spin = true;
  } else if (row.phase === "queued") {
    tone = "ok";
    text = `Queued as #${row.submission?.id ?? "?"}`;
    Icon = CheckCircle2;
  } else if (row.phase === "rejected") {
    tone = "bad";
    text = `Rejected: ${codeLabel(row.errorCode)}`;
    Icon = XCircle;
  } else if (blocked) {
    tone = "bad";
    text = `Rejected: ${codeLabel(blocked.code)}`;
    Icon = XCircle;
  } else if (skippedAsDuplicate) {
    tone = "warn";
    text = "Duplicate, skipped";
    Icon = Copy;
  } else {
    tone = "ok";
    text = "Ready";
    Icon = CheckCircle2;
  }
  return (
    <Tag
      tone={tone}
      className="max-w-full"
      title={title}
    >
      <Icon className={cn("h-3.5 w-3.5 shrink-0", spin && "motion-safe:animate-spin")} aria-hidden />
      <span className="min-w-0 break-words">{text}</span>
    </Tag>
  );
}

interface BatchStagingProps {
  intake: BatchIntake;
  /** Upload now / queue until the answer key is ready / why nothing can be sent yet. */
  gate: IntakeGate;
  /** Re-upload one rejected row (needs a ready answer key). */
  onRetry: (key: string) => void;
  /** Re-upload every rejected row in one run. */
  onRetryRejected: () => void;
  /** The answer key is ready (a retry can be sent now). */
  keyReady: boolean;
  /** SHA-256 -> earlier submission (from the queue) for the "seen before" hint. */
  knownHashes: Map<string, Submission>;
  ocrCacheEnabled: boolean;
  voice: VoiceSettings;
  /** Questions of the answer key (for per-question voice recordings). */
  questions: VoiceQuestionOption[];
  /**
   * Make a staged file the intake's answer-key source: "key" (an answer-key paper - the row is
   * removed) or "paper" (a printed question paper - the row stays as a student's sheet).
   */
  onUseForKey?: (file: File, how: KeyOrigin) => void;
  /** No answer key yet: printed papers offer "Use as question paper". */
  canUseAsPaper?: boolean;
}

export function BatchStaging({
  intake,
  gate,
  onRetry,
  onRetryRejected,
  keyReady,
  knownHashes,
  ocrCacheEnabled,
  voice,
  questions,
  onUseForKey,
  canUseAsPaper = false,
}: BatchStagingProps) {
  const ids = useId();
  const [showAll, setShowAll] = useState(false);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const replaceKeyRef = useRef<string | null>(null);
  const { views, skipped, running, pendingRun, waitingCount } = intake;

  if (views.length === 0 && skipped.length === 0) return null;

  const uploadable = views.filter((v) => v.uploadable).length;
  const attempted = views.filter((v) => v.row.phase === "queued" || v.row.phase === "rejected" || v.row.phase === "uploading");
  const queued = views.filter((v) => v.row.phase === "queued").length;
  const rejected = views.filter((v) => v.row.phase === "rejected").length;
  const retryable = views.filter((v) => v.row.phase === "rejected" && !v.blocked && !v.waiting).length;
  // During a run the not-yet-started rows are still "ready" (waiting for a free upload slot).
  const runTotal = attempted.length + (running ? uploadable : 0);
  const groups = summarize(views, skipped);
  const checking = views.some((v) => v.row.phase === "checking");
  const shortId = intake.intakeBatchId ? intake.intakeBatchId.slice(0, 4) : null;
  const voiceRows = views.filter((v) => isVoiceRow(v.row)).length;
  const otherPapers = views.filter(
    (v) => v.row.phase === "ready" && (v.rubricMatch?.verdict === "mismatch" || v.rubricMatch?.verdict === "reordered"),
  );
  const differentPapers = otherPapers.filter((v) => v.rubricMatch?.verdict === "mismatch").length;
  const otherCodes = otherPapers.length - differentPapers;
  const otherRows = otherPapers.map((v) => v.index + 1);
  const waitingForKey = gate.queued && uploadable > 0;
  const blocked = !!gate.blocked;

  function pickReplacement(key: string) {
    replaceKeyRef.current = key;
    replaceInputRef.current?.click();
  }

  return (
    <Panel
      titleId={`${ids}-title`}
      title={<>Staged Answer Sheets <Tag tone="info">{views.length}</Tag></>}
      icon={FileText}
      bodyClassName="space-y-4"
      action={<button type="button" onClick={intake.clear} disabled={running || pendingRun || waitingCount > 0} className={btn.secondary}><Trash2 className="size-4" aria-hidden />Clear and Start Again</button>}
    >
      <input
        ref={replaceInputRef}
        type="file"
        accept={ACCEPT_ATTR}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          const key = replaceKeyRef.current;
          e.target.value = "";
          if (file && key) void intake.replaceFile(key, file);
        }}
      />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mt-0.5 text-dense text-fg-muted">
            One row per student. Names come from the file or sub-folder name; edit them before uploading. The answer
            key, language and batch apply to every row.
            {shortId ? (
              <>
                {" "}
                Intake batch <span className="font-mono font-medium text-fg-muted">{shortId}</span>.
              </>
            ) : null}
          </p>
        </div>
      </div>


      {voiceRows > 0 ? (
        <div className="flex items-start gap-2">
          <div className="min-w-0 text-xs">
            <p className="font-medium text-fg-muted">
              {voiceRows} voice {voiceRows === 1 ? "answer" : "answers"} staged. Pick every language spoken in the
              answer-language chips above.
            </p>
            <VoiceNotes voice={voice} className="mt-0.5" />
          </div>
        </div>
      ) : null}

      {otherPapers.length > 0 ? (
        <p className="flex items-start gap-2 text-dense text-heading" role="status">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
          <span>
          <span className="font-medium">
            {otherPapers.length} {otherPapers.length === 1 ? "sheet does" : "sheets do"} not match the answer key in
            use
          </span>{" "}
          (
          {[
            differentPapers ? `${differentPapers} different ${differentPapers === 1 ? "paper" : "papers"}` : null,
            otherCodes ? `${otherCodes} another code or set` : null,
          ]
            .filter(Boolean)
            .join(", ")}
          ; {otherRows.length === 1 ? "row" : "rows"} {otherRows.slice(0, 12).join(", ")}
          {otherRows.length > 12 ? ` and ${otherRows.length - 12} more` : ""}). They upload, but wait for your review
          unless their answers map to the key. Remove them and grade them in their own upload with their own key.
          </span>
        </p>
      ) : null}

      {attempted.length > 0 ? (
        <div className="space-y-1.5" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-medium text-fg-muted">
              {queued} of {runTotal} uploaded{rejected > 0 ? `, ${rejected} rejected` : ""}
              {running ? `, ${UPLOAD_CONCURRENCY} at a time` : ""}
            </span>
            {running ? <Loader2 className="h-3.5 w-3.5 motion-safe:animate-spin text-primary" aria-hidden /> : null}
          </div>
          <div
            className="flex h-1.5 w-full overflow-hidden rounded-tag bg-line-soft"
            role="progressbar"
            aria-label="Batch upload progress"
            aria-valuemin={0}
            aria-valuemax={runTotal}
            aria-valuenow={queued}
          >
            <span className="h-full bg-ok-600" style={{ width: `${(queued / Math.max(1, runTotal)) * 100}%` }} />
            <span className="h-full bg-bad-600" style={{ width: `${(rejected / Math.max(1, runTotal)) * 100}%` }} />
          </div>
        </div>
      ) : null}

      {views.length > 0 ? (
        <div className="space-y-2">
          <div
            className={cn(GRID, "hidden rounded-t-control bg-table-head px-3 py-2 text-xs font-bold text-table-head-foreground")}
            aria-hidden
          >
            <span>#</span>
            <span>Student and roll no</span>
            <span>Sheet</span>
            <span>File</span>
            <span>Duplicate check</span>
            <span>Status</span>
            <span className="text-right">Actions</span>
          </div>
          <ol className="divide-y divide-border-soft border-y border-border-soft">
            {(showAll ? views : views.slice(0, 5)).map((view) => (
              <StagedRowItem
                key={view.row.key}
                view={view}
                views={views}
                intake={intake}
                keyReady={keyReady}
                onRetry={() => onRetry(view.row.key)}
                seenBefore={view.row.hash ? (knownHashes.get(view.row.hash) ?? null) : null}
                ocrCacheEnabled={ocrCacheEnabled}
                questions={questions}
                voiceReady={voice.ready}
                canUseAsPaper={canUseAsPaper}
                onReplace={() => pickReplacement(view.row.key)}
                onUseForKey={
                  onUseForKey
                    ? (how: KeyOrigin) => {
                        onUseForKey(view.row.file, how);
                        if (how !== "paper") intake.removeRow(view.row.key);
                      }
                    : undefined
                }
              />
            ))}
          </ol>
          {views.length > 5 ? <div className="flex flex-wrap items-center justify-between gap-2 pt-3 text-xs text-fg-muted"><span>{showAll ? `All ${views.length} sheets` : `Showing 5 of ${views.length} sheets`}</span><button type="button" className={btn.secondary} onClick={() => setShowAll((value) => !value)} aria-expanded={showAll}>{showAll ? "Show Fewer" : "View All"}</button></div> : null}
        </div>
      ) : null}

      {skipped.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-fg-muted">
            {skipped.length} {skipped.length === 1 ? "file" : "files"} skipped (not answer sheets)
          </summary>
          <ul className="mt-2 space-y-0.5 text-xs text-fg-muted">
            {skipped.map((s, i) => (
              <li key={`${i}-${s.path}`} className="break-all">
                <span className="font-medium text-fg-muted">{s.path}</span> - {s.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-fg-muted" aria-live="polite">
          {groups.length ? (
            groups.map((g, i) => (
              <span key={g.label}>
                {i > 0 ? <span className="text-fg-muted">, </span> : null}
                <span
                  className={cn(
                    "font-medium",
                    g.tone === "good" ? "text-success" : g.tone === "bad" ? "text-danger" : "text-fg-muted",
                  )}
                >
                  {g.count} {g.label}
                </span>
              </span>
            ))
          ) : (
            <span className="text-fg-muted">No answer sheets staged.</span>
          )}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {retryable > 0 && !running ? (
            <button
              type="button"
              onClick={onRetryRejected}
              disabled={!keyReady || pendingRun}
              title={keyReady ? undefined : "The answer key is not ready yet"}
              className={btn.secondary}
            >
              <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden />
              Retry {retryable} rejected
            </button>
          ) : null}
          <button
            type="button"
            onClick={gate.send}
            disabled={running || pendingRun || checking || uploadable === 0 || blocked || waitingForKey}
            aria-describedby={uploadable > 0 && (blocked || gate.waiting) ? `${ids}-why` : undefined}
            className={btn.primary}
          >
            {running ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
            {(waitingForKey || pendingRun) && !running ? <Clock className="h-4 w-4" aria-hidden /> : null}
            {running
              ? "Uploading…"
              : pendingRun
                ? KEY_SAVE_WAIT
                : checking
                  ? "Checking files…"
                  : uploadable === 0
                    ? "Nothing left to upload"
                    : waitingForKey
                      ? "Queued until the key is ready"
                      : gate.held
                        ? `Send the ${uploadable} waiting ${uploadable === 1 ? "sheet" : "sheets"}`
                        : gate.waiting
                          ? `Upload ${uploadable} ${uploadable === 1 ? "sheet" : "sheets"} when the key is ready`
                          : `Upload and grade ${uploadable} ${uploadable === 1 ? "sheet" : "sheets"}`}
          </button>
        </div>
      </div>

      {waitingCount > 0 ? (
        <p className="text-xs text-fg-muted" role="status" aria-live="polite">
          {keySaveNote(`${waitingCount} waiting ${waitingCount === 1 ? "sheet goes" : "sheets go"}`)}
        </p>
      ) : null}

      {uploadable > 0 && !running && !pendingRun ? (
        blocked ? (
          <p id={`${ids}-why`} className="text-xs text-warning">
            {gate.blocked}
          </p>
        ) : waitingForKey ? (
          <p id={`${ids}-why`} className="text-xs text-fg-muted" role="status" aria-live="polite">
            {queuedNote(`${uploadable} ${uploadable === 1 ? "sheet" : "sheets"}`, gate.waiting)}{" "}
            <button
              type="button"
              onClick={gate.cancel}
              className="font-medium text-primary underline underline-offset-2 hover:text-accent-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Cancel
            </button>
          </p>
        ) : gate.waiting ? (
          <p id={`${ids}-why`} className="text-xs text-fg-muted">
            {gate.waiting} A click queues the sheets; they upload the moment the key is ready.
          </p>
        ) : gate.held ? (
          <p className="text-xs text-fg-muted" role="status">
            The key was edited after these sheets were queued - check it, then send them.
          </p>
        ) : null
      ) : null}

      {intake.message ? (
        <p className="flex items-start gap-2 text-sm text-danger" role="alert">
          <XCircle className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden />
          {intake.message}
        </p>
      ) : null}
    </Panel>
  );
}

function StagedRowItem({
  view,
  views,
  intake,
  keyReady,
  onRetry,
  seenBefore,
  ocrCacheEnabled,
  questions,
  voiceReady,
  canUseAsPaper,
  onReplace,
  onUseForKey,
}: {
  view: RowView;
  views: RowView[];
  intake: BatchIntake;
  /** The answer key is ready for a retry. */
  keyReady: boolean;
  onRetry: () => void;
  seenBefore: Submission | null;
  ocrCacheEnabled: boolean;
  questions: VoiceQuestionOption[];
  voiceReady: boolean;
  canUseAsPaper: boolean;
  onReplace: () => void;
  onUseForKey?: (how: KeyOrigin) => void;
}) {
  const staff = useStaffRoutes();
  const ids = useId();
  const { row, index, duplicateOf, blocked } = view;
  const tag = paperTag(row.paper);
  const match = matchTag(view.rubricMatch, mismatchHeld(row.paper));
  const answerKeyRow = row.paper?.role === "answer_key_paper";
  const printedRow = row.paper?.role === "question_paper";
  const locked = row.phase === "uploading" || row.phase === "queued" || intake.running || view.waiting;
  const canRetry = row.phase === "rejected" && !blocked;
  const canReplace = row.phase !== "uploading" && row.phase !== "queued";
  const original = duplicateOf !== null ? views[duplicateOf] : null;
  const isVoice = isVoiceRow(row);
  // A page thumbnail once the bytes are checked (not for audio, nor a file refused before upload).
  const showThumb = !isVoice && !!row.signature && !row.signature.error && !blocked;

  return (
    <li
      className={cn("py-3 lg:px-3", GRID)}
    >
      <span className="hidden pt-1.5 text-xs tabular-nums text-fg-muted lg:block">{index + 1}</span>

      {/* Student + roll no */}
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
        <div className="min-w-0">
          <label htmlFor={`${ids}-name`} className="sr-only">
            Student name for row {index + 1}
          </label>
          <input
            id={`${ids}-name`}
            className={cn(cellInput, view.nameProblem && "border-bad-600")}
            value={row.studentName}
            maxLength={120}
            disabled={locked}
            placeholder="Student name"
            aria-invalid={view.nameProblem ? true : undefined}
            onChange={(e) => intake.updateRow(row.key, { studentName: e.target.value })}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${ids}-roll`} className="sr-only">
            Roll number for row {index + 1}
          </label>
          <input
            id={`${ids}-roll`}
            className={cn(cellInput, view.rollProblem && "border-bad-600")}
            value={row.rollNo}
            maxLength={40}
            disabled={locked}
            placeholder="Roll no"
            aria-invalid={view.rollProblem ? true : undefined}
            onChange={(e) => intake.updateRow(row.key, { rollNo: e.target.value })}
          />
        </div>
        {view.nameProblem || view.rollProblem ? (
          <p className="col-span-2 text-xs text-danger">{view.nameProblem ?? view.rollProblem}</p>
        ) : null}
      </div>

      {/* Sheet thumbnail + file: side by side from 640px, stacked on phones, own grid columns at lg. */}
      <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3 lg:contents">
        {showThumb ? <SheetThumb file={row.file} /> : <div className="hidden lg:block" aria-hidden />}

        {/* File */}
        <div className="min-w-0 text-sm sm:flex-1">
          <p className="flex items-center gap-1.5 text-heading" title={row.path}>
            <span className="truncate">{row.file.name}</span>
          </p>
          {isVoice ? <VoiceChip className="mt-1" /> : null}
          {tag ? (
            <p className="mt-1 flex flex-wrap items-start gap-1.5 text-xs">
              <span
                className={cn(
                  "inline-flex shrink-0 items-center rounded-tag px-1.5 py-0.5 font-medium",
                  tag.tone === "amber" ? "bg-warning-soft text-warning" : "bg-neutral-soft text-fg-muted",
                )}
                title={row.paper?.message || undefined}
              >
                {tag.label}
              </span>
              {tag.tone === "amber" ? <span className="min-w-0 text-warning">{tag.hint}</span> : null}
            </p>
          ) : row.paperChecking ? (
            <p className="mt-1 text-xs text-fg-muted">Reading printed text…</p>
          ) : null}
          {match ? (
            <p className="mt-1 flex flex-wrap items-start gap-1.5 text-xs">
              <span
                className={cn(
                  "inline-flex shrink-0 items-center rounded-tag px-1.5 py-0.5 font-medium",
                  match.tone === "rose" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning",
                )}
                title={match.detail}
              >
                {match.label}
              </span>
              <span className={cn("min-w-0 break-words", match.tone === "rose" ? "text-danger" : "text-warning")}>
                {match.hint}
              </span>
            </p>
          ) : view.matchChecking ? (
            <p className="mt-1 text-xs text-fg-muted">Comparing with the answer key in use…</p>
          ) : null}
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-fg-muted">
            <span>{formatBytes(row.file.size)}</span>
            {row.path !== row.file.name ? <span className="truncate">in {row.path.split("/").slice(0, -1).join("/")}</span> : null}
          </p>
          {isVoice ? (
            <div className="mt-2 max-w-[16rem]">
              <VoiceQuestionSelect
                id={`${ids}-voice-q`}
                value={row.voiceQuestion}
                onChange={(q) => intake.updateRow(row.key, { voiceQuestion: q })}
                questions={questions}
                disabled={locked}
                compact
              />
              {!voiceReady ? (
                <p className="mt-1 flex items-start gap-1 text-xs font-medium text-warning">
                  <AlertTriangle className="mt-px h-3 w-3 shrink-0 text-warning" aria-hidden />
                  Voice transcription is not set up on this server, so this recording cannot be read.
                </p>
              ) : null}
            </div>
          ) : null}
          {/blurry/i.test(row.file.name) ? (
            <p className="mt-1 text-xs text-warning">Sample low-quality scan: it will wait for your review.</p>
          ) : null}
          {row.signature?.warning ? (
            <p className="mt-1 flex items-start gap-1 text-xs text-warning">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-warn-500" aria-hidden />
              {row.signature.warning}
            </p>
          ) : null}
        </div>
      </div>

      {/* Duplicate check (the SHA-256 custody hash stays in the tooltip) */}
      <div className="mt-2 min-w-0 text-xs lg:mt-0 lg:pt-1.5" title={row.hash ? `SHA-256 ${shortHash(row.hash, 12)}` : undefined}>
        {original ? (
          <p className="min-w-0 text-warning">
            Same file as row {original.index + 1}
            {/* A long file name would run into the Status column: one truncated line, full name on hover. */}
            <span className="hidden truncate lg:block" title={original.row.file.name}>({original.row.file.name})</span>
          </p>
        ) : seenBefore && seenBefore.id !== row.submission?.id ? (
          <p className="text-fg-muted">
            Uploaded before as #{seenBefore.id}
            {ocrCacheEnabled ? "; its earlier reading is reused" : ""}
          </p>
        ) : row.hash ? (
          <span className="text-fg-muted">New file</span>
        ) : row.phase === "checking" ? (
          <span className="text-fg-muted">Checking…</span>
        ) : blocked ? (
          <span className="text-fg-muted">–</span>
        ) : (
          <span className="text-fg-muted">Checked on upload</span>
        )}
      </div>

      {/* Status */}
      <div className="mt-2 min-w-0 space-y-1 lg:mt-0 lg:pt-1">
        <StatusChip view={view} />
        {row.phase === "uploading" ? (
          <div className="h-1 w-full max-w-40 overflow-hidden rounded-tag bg-line-soft" aria-hidden>
            <div className="h-full bg-primary" style={{ width: `${row.percent}%` }} />
          </div>
        ) : null}
        {row.phase === "rejected" && row.errorDetail ? (
          <p className="text-xs text-danger">{row.errorDetail}</p>
        ) : blocked && row.phase === "ready" ? (
          <p className="text-xs text-danger">{blocked.message}</p>
        ) : null}
        {duplicateOf !== null && row.phase === "ready" ? (
          <label className="flex items-center gap-1.5 text-xs text-fg-muted">
            <input
              type="checkbox"
              checked={row.includeDuplicate}
              disabled={locked}
              onChange={(e) => intake.updateRow(row.key, { includeDuplicate: e.target.checked })}
              className="h-3.5 w-3.5 rounded-tag border-border-strong text-primary focus:ring-accent-600"
            />
            Upload anyway
          </label>
        ) : null}
      </div>

      {/* Actions */}
      <div className="mt-2 flex flex-wrap items-center gap-1 lg:mt-0 lg:justify-end">
        {row.phase === "queued" && row.submission ? (
          <Link
            href={staff.report(row.submission.id)}
            className="inline-flex h-11 items-center sm:h-8 gap-1 rounded-control px-2 text-xs font-medium text-primary underline underline-offset-2 transition-colors duration-150 hover:text-accent-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            Open
          </Link>
        ) : null}
        {answerKeyRow && onUseForKey && row.phase === "ready" ? (
          <button
            type="button"
            onClick={() => onUseForKey("key")}
            disabled={intake.running || intake.pendingRun || view.waiting}
            className="inline-flex h-11 items-center sm:h-8 gap-1 rounded-control border border-border-strong bg-surface px-2 text-xs font-medium text-heading transition-colors duration-150 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
            title="Draft the answer key from this paper and remove it from the batch"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden />
            Use as key
          </button>
        ) : null}
        {printedRow && canUseAsPaper && onUseForKey && row.phase === "ready" ? (
          <button
            type="button"
            onClick={() => onUseForKey("paper")}
            disabled={intake.running || intake.pendingRun || view.waiting}
            className="inline-flex h-11 items-center sm:h-8 gap-1 rounded-control border border-border-strong bg-surface px-2 text-xs font-medium text-heading transition-colors duration-150 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
            title="Use as the question paper: draft the answer key from this printed paper - the row stays staged as a student's sheet; drop its answer key into the Answer key box too"
          >
            <FileText className="h-3.5 w-3.5" aria-hidden />
            Use as paper
          </button>
        ) : null}
        {canRetry ? (
          <button
            type="button"
            onClick={onRetry}
            disabled={!keyReady || intake.running || view.waiting}
            title={view.waiting ? "Waiting to upload" : keyReady ? undefined : "The answer key is not ready yet"}
            className="inline-flex h-11 items-center sm:h-8 gap-1 rounded-control border border-border-strong bg-surface px-2 text-xs font-medium text-heading transition-colors duration-150 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
            Retry
          </button>
        ) : null}
        {canReplace || (row.phase !== "uploading" && row.phase !== "queued") ? (
          <Menu label={null} icon={MoreHorizontal} chevron={false} srLabel={`More actions for ${row.file.name}`} align="end" size="sm" items={[
            ...(canReplace ? [{ label: "Replace File", icon: Replace, onSelect: onReplace, disabled: intake.running || view.waiting }] : []),
            ...(row.phase !== "uploading" && row.phase !== "queued" ? [{ label: "Remove File", icon: Trash2, onSelect: () => intake.removeRow(row.key), disabled: intake.running || view.waiting, tone: "danger" as const }] : []),
          ]} />
        ) : null}
      </div>
    </li>
  );
}

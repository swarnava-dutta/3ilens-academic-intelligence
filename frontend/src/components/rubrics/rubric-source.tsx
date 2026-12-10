"use client";

import { useId, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, Download, KeyRound, Loader2, RefreshCw, XCircle } from "lucide-react";
import { btn, field, link, Notice, Panel, Segmented, Tag } from "@/components/ui";
import { Dialog } from "@/components/cohort/dialog";
import { DocPreview } from "@/components/preview/doc-preview";
import { errorMessage } from "@/lib/api";
import { inr } from "@/lib/format";
import { cn } from "@/lib/utils";
import { KeyCheck } from "./key-check";
import { KeyFilesDrop, sourceFileLabel } from "./key-files-drop";
import { RubricDraftEditor } from "./rubric-draft-editor";
import { downloadJson, normalizeContent, RUBRIC_TEMPLATE, sourceLabel } from "./rubric-utils";
import {
  isPdfFile,
  type RegradeEstimate,
  type RubricMode,
  type RubricSourceState,
} from "./use-rubric-source";

const MODES: { value: RubricMode; label: string }[] = [
  { value: "file", label: "Upload files" },
  { value: "paste", label: "Paste text" },
];

const inputClass = cn(field, "h-auto py-2 sm:h-auto");
const primaryBtn = btn.primary;
const secondaryBtn = btn.secondary;

/** Use in the containing panel's action when the source control is rendered bare. */
export function RubricSourceToggle({ state, disabled, className }: {
  state: Pick<RubricSourceState, "mode" | "setMode">;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Segmented<RubricMode>
      label="How to add the answer key"
      value={state.mode}
      onChange={state.setMode}
      options={MODES.map((m) => ({ ...m, disabled }))}
      className={cn("whitespace-nowrap [&>button]:whitespace-nowrap", className)}
    />
  );
}

/** 75 -> "1:15". */
function formatElapsed(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** What the draft used a dropped file as (known once the draft is back). */
function fileRoleLabel(state: RubricSourceState, file: File): string {
  // A key file added next to the draft's paper: read on its own, then applied to the draft.
  if (state.keyStep?.file === file) {
    return { reading: "Reading…", waiting: "Answer key", held: "Waiting…" }[state.keyStep.step];
  }
  if (state.parsing) return "Reading…";
  if (!state.draft) return "Not drafted yet";
  return sourceFileLabel(state.sources, file);
}

/**
 * The intake's answer key, taken on the fly: one or two dropped files (the key, the question paper,
 * or both - drafted as soon as they are added; a JSON or text key is read without AI) or pasted
 * text. Nothing is picked from a library: every intake brings its own key.
 */
export function RubricSourceControl({ state, disabled, audience = "staff", bare = false, className, children }: {
  state: RubricSourceState;
  disabled?: boolean;
  audience?: "student" | "staff";
  /** Content only; render RubricSourceToggle in the containing Panel's action. */
  bare?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const ids = useId();
  const { mode } = state;

  const content = (
    <>
      {children}
      {mode === "file" ? (
        <div className="space-y-3">
          <KeyFilesDrop
            id={`${ids}-files`}
            files={state.files}
            note={state.filesNote}
            disabled={disabled}
            hint={audience === "student"
              ? "One or both: PDF, Word, image or text. The question paper lets your report show strong and weak chapters. Your own answers go in the sheet upload."
              : "One or both: PDF, Word, image, text or JSON. The question paper lets reports show strong and weak chapters; drafting starts at once."}
            label={(file) => fileRoleLabel(state, file)}
            onAdd={state.addFiles}
            onRemove={state.removeFile}
          />
          {state.origin === "paper" && state.files.length === 1 ? (
            <Notice tone="warn">
                {audience === "student"
                  ? "If this is your ticked copy, add the paper's answer key too. Your chosen options must not be used as the correct answers."
                  : "Is this a student's ticked copy? Add the answer key too, or the ticked options may be read as the key."}
            </Notice>
          ) : null}
          {state.sources.key && (!state.sources.paper || state.sources.role === "answer_key") ? (
            <Notice tone="info">
              This answer key has no questions. Add the question paper too, unless the answers are ticked on the printed
              question paper itself. Without questions the sheet waits for the question paper before it is graded.
            </Notice>
          ) : null}
          {/* Not when the file was read as the answer key itself (a key alone has no ticks to read). */}
          {audience !== "student" && state.files.length === 1 && isPdfFile(state.files[0]) && state.sources.key !== state.files[0] && state.sources.role !== "answer_key" ? (
            <details className="rounded-control border border-border bg-surface px-3">
              <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-heading">Marked Copy Options</summary>
              <div className="pb-3"><MarkedKeyOption state={state} disabled={disabled} file={state.files[0]} /></div>
            </details>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2">
          <label htmlFor={`${ids}-paste`} className="block text-xs font-medium text-fg-muted">
            Questions with marks and the answer key
          </label>
          <textarea
            id={`${ids}-paste`}
            rows={6}
            value={state.pasteText}
            disabled={disabled || state.parsing}
            onChange={(e) => state.setPasteText(e.target.value)}
            placeholder={"Q1. Explain incomplete dominance with an example. (5 marks)\nMarking: definition 2, example 2, ratio 1\n\nQ2. … (4 marks) Ans: B"}
            className={cn(inputClass, "resize-y font-mono text-xs")}
          />
        </div>
      )}

      <DraftControls state={state} disabled={disabled} ids={ids} />
      <DraftStatus state={state} student={audience === "student"} />

      {/* A student sees the key line only once there is a key. */}
      {audience !== "student" || state.status !== "none" ? <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-border-soft pt-3 text-xs text-fg-muted">
        <p className="min-w-0">
          {state.status === "ready" || state.status === "none" ? "Key in use" : "Key"}:{" "}
          <span className="font-medium text-heading">{state.usesLabel}</span>
        </p>
        {audience !== "student" ? <button
          type="button"
          onClick={() => downloadJson(RUBRIC_TEMPLATE, "answer-key-template.json")}
          className={cn(link, "inline-flex min-h-11 items-center gap-1 whitespace-nowrap sm:min-h-0")}
        >
          <Download className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
          JSON key template
        </button> : null}
      </div> : null}
    </>
  );

  return bare ? (
    <div className={cn("min-w-0 space-y-3", className)}>{content}</div>
  ) : (
    <Panel
      title="Answer Key"
      titleId={`${ids}-label`}
      icon={KeyRound}
      className={className}
      bodyClassName="space-y-3"
      action={<RubricSourceToggle state={state} disabled={disabled} />}
    >
      {content}
    </Panel>
  );
}

/** "Ticks mark the key" - only for a PDF: the server reads ticks from page images, not from Word text. */
function MarkedKeyOption({ state, disabled, file }: { state: RubricSourceState; disabled?: boolean; file: File }) {
  const pdf = isPdfFile(file);
  if (!pdf) return null;
  return (
    <label className="flex min-h-11 items-start gap-2 text-xs text-fg-muted sm:min-h-0">
      <input
        type="checkbox"
        checked={state.keyFromMarks}
        onChange={(e) => state.setKeyFromMarks(e.target.checked)}
        disabled={disabled || state.parsing}
        className="mt-0.5 size-4 shrink-0 accent-accent-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      />
      <span>The ticks or circles on this paper mark the correct options (a teacher&apos;s marked copy, no printed key) - then draft it again.</span>
    </label>
  );
}

/** Subject hint and the Draft / Draft again button. */
function DraftControls({ state, disabled, ids }: { state: RubricSourceState; disabled?: boolean; ids: string }) {
  const fileMode = state.mode === "file";
  // A file is drafted the moment it is added: the button is only for drafting it again.
  if (fileMode && !state.files.length) return null;
  const label = state.parsing
    ? "Drafting…"
    : state.content || state.parseError || fileMode
      ? "Draft again"
      : "Draft the answer key";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label htmlFor={`${ids}-subject-hint`} className="sr-only">
        Subject (optional, helps the draft)
      </label>
      <input
        id={`${ids}-subject-hint`}
        value={state.subjectHint}
        onChange={(e) => state.setSubjectHint(e.target.value)}
        disabled={disabled || state.parsing}
        maxLength={100}
        placeholder="Subject (optional)"
        className={cn(inputClass, "w-36 flex-1 py-2")}
      />
      <button
        type="button"
        onClick={() => void state.runParse()}
        disabled={disabled || state.parsing}
        className={cn(fileMode ? secondaryBtn : primaryBtn, "flex-1")}
      >
        {state.parsing ? (
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
        ) : fileMode ? (
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        ) : null}
        {label}
      </button>
    </div>
  );
}

/** Drafting progress, the draft's state (ready / needs fixes) and errors. */
function DraftStatus({ state, student = false }: { state: RubricSourceState; student?: boolean }) {
  return (
    <div aria-live="polite" className="space-y-1.5">
      {state.keyStep ? (
        <p className="flex items-start gap-1.5 text-xs text-fg-muted" role="status">
          <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 motion-safe:animate-spin text-primary" aria-hidden />
          <span className="min-w-0 break-words">
            {state.keyStep.step === "reading"
              ? `Reading the answer key from "${state.keyStep.file.name}" - it is applied to the draft (the paper is not read again).`
              : state.keyStep.step === "held"
                ? `"${state.keyStep.file.name}" is taken when the first file's draft is back - it tells which file is the answer key.`
                : `Answer key from "${state.keyStep.file.name}" read - it is applied as soon as the paper's draft is ready.`}
          </span>
        </p>
      ) : null}
      {state.parsing ? (
        <p className="flex items-start gap-1.5 text-xs text-fg-muted" role="status">
          <Loader2 className="mt-px h-3.5 w-3.5 shrink-0 motion-safe:animate-spin text-primary" aria-hidden />
          <span>
            {/* A one-page key PDF is back within seconds: the long-paper note only once it takes longer. */}
            {state.parsingPdf && state.parseElapsed >= 5
              ? "Reading the paper page by page; a full paper takes a few minutes."
              : "Drafting the answer key…"}
            {state.mode === "file" && state.files.length > 1 && !state.keyStep ? " Both files are read together." : ""}{" "}
            <span className="tabular-nums text-fg-muted">{formatElapsed(state.parseElapsed)} elapsed</span>. Keep this
            page open; sheets can be staged meanwhile.
          </span>
        </p>
      ) : state.status === "ready" ? (
        <p className="flex items-start gap-1.5 text-xs text-fg-muted" role="status">
          <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
          <span>In use. Sheets are graded with this key as soon as they are uploaded; you can still edit it below.</span>
        </p>
      ) : state.status === "check" ? (
        <p className="flex items-start gap-1.5 text-xs text-fg-muted" role="status">
          <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-success" aria-hidden />
          <span>
            Drafted. Check it below and choose <span className="font-medium">Use this key</span>; sheets wait until
            then.{" "}
            <a href="#key-check-title" className={cn(link, "underline")}>
              Go to the check
            </a>
          </span>
        </p>
      ) : state.status === "fix" ? (
        <p className="flex items-start gap-1.5 text-xs text-warning" role="status">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0 text-warn-500" aria-hidden />
          <span className="min-w-0 break-words">
            Set {state.fixCount === 1 ? "this" : `these ${state.fixCount}`} in the draft below before grading:{" "}
            {state.fixList}.
          </span>
        </p>
      ) : state.mode === "file" && !state.files.length && !student ? (
        <p className="text-xs text-fg-muted">
          An editable key is drafted from the files, and the sheets are graded with it straight away. Answers the
          draft had to work out are marked{" "}
          <span className="font-medium text-heading">Draft, needs teacher check</span>.
        </p>
      ) : null}
      {state.parseError ? <Notice tone="bad">{state.parseError}</Notice> : null}
      {state.notice?.kind === "error" ? (
        <Notice tone="bad">{state.notice.message}</Notice>
      ) : state.notice ? (
        <p className="text-xs text-fg-muted" role="status">
          {state.notice.message}
        </p>
      ) : null}
    </div>
  );
}

function sheetsWord(count: number): string {
  return `${count} ${count === 1 ? "sheet" : "sheets"}`;
}

/**
 * "Re-grade with this key" for sheets graded before an edit (or that finished with an earlier edit),
 * confirmed first with the number of sheets and the estimated cost (bulk re-evaluation rule).
 * disabled: uploads are running (each would make its own server copy of the key).
 */
function RegradeBar({
  state,
  compact = false,
  disabled = false,
}: {
  state: RubricSourceState;
  compact?: boolean;
  disabled?: boolean;
}) {
  const { regrade } = state;
  const [confirm, setConfirm] = useState<{ estimate: RegradeEstimate | null; error: string | null } | null>(null);

  function ask() {
    setConfirm({ estimate: null, error: null });
    if (regrade.rubricId === null) return;
    regrade
      .estimate()
      .then((estimate) => setConfirm((open) => (open ? { estimate, error: null } : open)))
      .catch((err: unknown) => setConfirm((open) => (open ? { estimate: null, error: errorMessage(err) } : open)));
  }

  // Covers the snapshot's sheets and those that finished with an earlier edit of the key.
  const est = confirm?.estimate ?? null;
  const button = regrade.offered ? (
    <>
      <button
        type="button"
        onClick={ask}
        disabled={regrade.running || disabled}
        title={disabled ? "Wait for the uploads to finish" : undefined}
        className={secondaryBtn}
      >
        {regrade.running ? (
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
        ) : (
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        )}
        {regrade.completed > 0 ? `Re-grade ${sheetsWord(regrade.completed)} with this key` : "Re-grade with this key"}
      </button>
      <Dialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        eyebrow="Confirm bulk re-evaluation"
        title={regrade.completed > 0 ? `Re-grade ${sheetsWord(regrade.completed)} with this key?` : "Use this key from now on?"}
        description="Each sheet is graded again against this key. The stored reading of each sheet is reused and the earlier result is archived."
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setConfirm(null)} className={secondaryBtn}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirm(null);
                void regrade.run();
              }}
              disabled={!est && !confirm?.error}
              className={primaryBtn}
            >
              {regrade.completed > 0 ? `Re-grade ${sheetsWord(regrade.completed)}` : "Use this key"}
            </button>
          </div>
        }
      >
        {est ? (
          <div className="space-y-2 text-sm">
            <dl className="grid grid-cols-2 divide-x divide-border-soft overflow-hidden rounded-control border border-border">
              {[
                ["Students", String(regrade.completed), "No sheet is read again"],
                est.cost === null || est.perSheet === null
                  ? ["Estimated cost", "Not known yet", "Cost shown after the first sheet is graded"]
                  : [
                      "Estimated cost",
                      inr(est.cost),
                      est.demoOnly ? "Demo sheets - no grading call" : `${inr(est.perSheet)} per student`,
                    ],
              ].map(([label, value, hint]) => (
                <div key={label} className="px-3 py-2">
                  <dt className="text-xs text-fg-muted">{label}</dt>
                  <dd className="text-base font-semibold tabular-nums text-heading">{value}</dd>
                  <dd className="text-xs text-fg-muted">{hint}</dd>
                </div>
              ))}
            </dl>
            {est.basis ? <p className="text-xs text-fg-muted">Basis: {est.basis}</p> : null}
          </div>
        ) : (
          <p className="text-sm text-fg-muted">
            {confirm?.error
              ? `The cost estimate could not be loaded (${confirm.error}). ${sheetsWord(regrade.completed)} would be re-graded; no sheet is read again.`
              : "Loading the number of students and the estimated cost…"}
          </p>
        )}
      </Dialog>
    </>
  ) : null;
  if (compact) return button;
  if (!regrade.offered && !regrade.notice) return null;

  const headline = regrade.edited
    ? `You edited the key after ${sheetsWord(regrade.sheets)} of this intake ${regrade.sheets === 1 ? "was" : "were"} uploaded with it.`
    : `${sheetsWord(regrade.completed)} finished with the earlier key.`;
  const notes = [
    "A re-grade reuses the stored reading (no new scan) and archives the earlier result.",
    regrade.busy ? `${sheetsWord(regrade.busy)} still being graded finish with the key they started with.` : null,
    regrade.heldMoving
      ? `${sheetsWord(regrade.heldMoving)} held for review or failed ${regrade.heldMoving === 1 ? "moves" : "move"} to the edited key with the re-grade - approve or re-run ${regrade.heldMoving === 1 ? "it from its" : "them from their"} report.`
      : null,
    regrade.held
      ? `${sheetsWord(regrade.held)} held for review or failed under an earlier edit ${regrade.held === 1 ? "keeps" : "keep"} that key - re-run ${regrade.held === 1 ? "it from its" : "them from their"} report.`
      : null,
  ].filter(Boolean);

  return (
    <div className="mb-4 space-y-2" aria-live="polite">
      {regrade.offered ? (
        <div className="flex flex-col gap-2 border-y border-border-soft py-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex min-w-0 items-start gap-2 text-sm text-heading">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
            <span>
              <span className="font-medium">{headline}</span> <span className="text-dense text-fg-muted">{notes.join(" ")}</span>
            </span>
          </p>
          <div className="shrink-0">{button}</div>
        </div>
      ) : null}
      {regrade.notice ? (
        <p
          className={cn(
            "flex items-start gap-1.5 text-sm",
            regrade.notice.kind === "error" ? "text-danger" : "text-fg-muted",
          )}
          role={regrade.notice.kind === "error" ? "alert" : "status"}
        >
          {regrade.notice.kind === "error" ? (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
          ) : (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden />
          )}
          <span className="min-w-0">{regrade.notice.message}</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Thumbnails of the files the key was drafted from (question paper / key file / marked copy and the
 * answer key), so faculty can check at a glance that the staged sheets are this paper.
 * They go with the intake's first upload (and again after the key or a file changes) and the report
 * previews them again.
 */
function KeySourcePreviews({ state, student = false }: { state: RubricSourceState; student?: boolean }) {
  const { paper, role } = state.sources;
  // A key file dropped in the drop zone already shows there: one preview of it is enough.
  const key = state.sources.key && !(state.mode === "file" && state.files.includes(state.sources.key)) ? state.sources.key : null;
  if (!paper && !key) return null;
  return (
    <div role="group" aria-label="Files the answer key was drafted from" className="min-w-0 lg:shrink-0">
      {/* Fixed card widths: the group sits in a shrink-to-fit column at lg. */}
      <div className="flex flex-wrap items-start gap-3">
        {paper ? (
          <div className="w-[138px]">
            <DocPreview label={sourceLabel("paper", role)} source={{ kind: "file", file: paper }} size="sm" />
          </div>
        ) : null}
        {key ? (
          <div className="w-[138px]">
            <DocPreview label={sourceLabel("key")} source={{ kind: "file", file: key }} size="sm" />
          </div>
        ) : null}
      </div>
      <p className="mt-1.5 w-[288px] max-w-full text-xs text-fg-muted">
        {student
          ? "Check that this is the paper you answered. These files stay with your sheet so your report can show them."
          : "Check that the staged sheets are this paper. These files stay with the uploaded sheets so each report can show them."}
      </p>
    </div>
  );
}

/**
 * Full-width view of the answer key in use: the editable draft with its warnings (multi-answer,
 * bonus or missing keys stay flagged). Sheets are graded with it as they are uploaded; editing it
 * afterwards offers "Re-grade with this key" for the sheets already graded.
 */
export function RubricDraftWorkbench({
  state,
  disabled,
  waitingSheets = 0,
  audience = "staff",
}: {
  state: RubricSourceState;
  disabled?: boolean;
  /** Sheets queued in the browser until the key is ready (the check step says so). */
  waitingSheets?: number;
  /** student: only the answers are reviewed (RubricDraftEditor's student view). */
  audience?: "staff" | "student";
}) {
  const ids = useId();
  const student = audience === "student";
  const { content, draft } = state;
  const [jump, setJump] = useState<{ question: number; serial: number } | null>(null);
  // While a paper is drafted (minutes for a full paper) its preview already shows here.
  if (!content) {
    if (!state.parsing || (!state.sources.paper && !state.sources.key)) return null;
    return (
      <Panel titleId={`${ids}-title`} title="Drafting Answer Key" icon={KeyRound}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <p className="flex items-start gap-1.5 text-sm text-fg-muted">
              <Loader2 className="mt-0.5 h-4 w-4 shrink-0 motion-safe:animate-spin text-primary" aria-hidden />
              <span className="min-w-0">
                From <span className="break-all font-medium text-fg-muted">{state.draftFrom}</span>. The editable key
                appears here when it is ready.
              </span>
            </p>
          </div>
          <KeySourcePreviews state={state} student={audience === "student"} />
        </div>
      </Panel>
    );
  }

  return (
    <Panel
      titleId={`${ids}-title`}
      title={state.status === "ready" ? "Answer Key In Use" : "Drafted Answer Key"}
      icon={ClipboardCheck}
      action={student ? null : (
        <button type="button" onClick={() => downloadJson(normalizeContent(content), "answer-key.json")} className={cn(secondaryBtn, "text-sm")}>
          <Download className="size-4" aria-hidden />Download Key (JSON)
        </button>
      )}
    >
      <div className="mb-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 flex-1">
          <Tag tone={state.status === "ready" ? "ok" : state.status === "fix" ? "warn" : "info"} className="mb-2">
            {state.status === "ready" ? "Checked and In Use" : state.status === "fix" ? "Needs Fixes" : "Ready To Check"}
          </Tag>
          <p className="mt-0.5 text-dense text-fg-muted">
            {state.draftFrom ? (
              <>
                Drafted from <span className="break-all font-medium text-fg-muted">{state.draftFrom}</span>
                {/* A key file applied in the editor below (dropped files are named in draftFrom). */}
                {state.sources.key && !state.files.includes(state.sources.key) ? (
                  <>
                    {" "}
                    with the answer key <span className="break-all font-medium text-fg-muted">{state.sources.key.name}</span>
                  </>
                ) : null}
                .{" "}
              </>
            ) : null}
            {student
              ? "Check each answer against your paper's key and change any that were read wrong. Your sheet is marked against these answers."
              : "Marks, criteria, expected answers and MCQ keys are what the grader applies to every sheet of this intake. Edit any row; sheets already graded can then be re-graded with the edited key."}
          </p>
          <div className="mt-4 empty:hidden">
            <KeyCheck
              state={state}
              waitingSheets={waitingSheets}
              disabled={disabled || state.regrade.running}
              onJump={(question) => setJump((prev) => ({ question, serial: (prev?.serial ?? 0) + 1 }))}
            />
          </div>
        </div>
        <KeySourcePreviews state={state} student={audience === "student"} />
      </div>

      <RegradeBar state={state} disabled={disabled} />

      <RubricDraftEditor
        jump={jump}
        key={state.draftSerial}
        value={content}
        onChange={state.setContent}
        aiDrafted={draft?.ai_drafted_questions ?? []}
        warnings={draft?.warnings ?? []}
        disabled={disabled || state.regrade.running}
        keyFile={state.sources.key}
        onKeyFile={state.setSourceKeyFile}
        audience={audience}
      />

      <div className="mt-5 flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={state.discardDraft}
          disabled={disabled || state.regrade.running}
          className={cn(secondaryBtn, "text-fg-muted")}
        >
          Discard this key
        </button>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          {state.regrade.sheets > 0 ? (
            <p className="text-xs text-fg-muted">
              {sheetsWord(state.regrade.sheets)} of this intake uploaded with this key.
            </p>
          ) : null}
          <RegradeBar state={state} compact disabled={disabled} />
        </div>
      </div>
    </Panel>
  );
}

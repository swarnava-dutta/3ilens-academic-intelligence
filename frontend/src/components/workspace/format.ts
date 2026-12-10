import type { Batch, ReleaseGate, Submission, SubmissionStatus } from "@/lib/types";

/** Shown when GET /api/health is unavailable (matches the seeded mock data). */
export const FALLBACK_INSTITUTION = "Instit-42";
export const FALLBACK_BATCH = "NEET-A";

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
/** Health.max_pdf_pages when the API has not answered yet (backend MAX_PDF_PAGES default). */
export const DEFAULT_MAX_PDF_PAGES = 100;
/** Files above this are fine in the PoC (one streamed POST); production would use S3 presigned multipart. */
export const MULTIPART_THRESHOLD_BYTES = 10 * 1024 * 1024;
const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const ACCEPTED_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".webp", ".docx"] as const;
const ACCEPTED_MIME_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp", DOCX_MIME] as const;
/** Voice answers (FR-2.8): accepted when the server has VOICE_ANSWERS on (Health.voice_enabled). */
const AUDIO_EXTENSIONS = [".mp3", ".wav", ".m4a", ".ogg"] as const;
export const ACCEPT_ATTR = [...ACCEPTED_EXTENSIONS, ...ACCEPTED_MIME_TYPES, ...AUDIO_EXTENSIONS, "audio/*"].join(",");
/** Human list used in copy ("PDF, image or Word"). */
const ACCEPTED_LABEL = "PDF, image (JPG, PNG, WEBP), Word (.docx) or a voice answer (MP3, WAV, M4A, OGG)";
export const VOICE_DISABLED_TEXT = "Voice answers are switched off on this server";

/** Voice-answer settings from /api/health (null health = assume on; the server decides). */
export interface VoiceSettings {
  enabled: boolean;
  /** enabled AND an OpenAI key is configured. */
  ready: boolean;
  /** e.g. "gpt-transcribe". */
  model: string;
}

export const DEFAULT_VOICE: VoiceSettings = { enabled: true, ready: true, model: "gpt-transcribe" };

/** True for an audio file by extension or browser-reported MIME type. */
export function isAudio(file: File): boolean {
  return (AUDIO_EXTENSIONS as readonly string[]).includes(extensionOf(file.name)) || file.type.startsWith("audio/");
}

/** 75 -> "1:15" (m:ss); null/invalid -> null. */
export function formatClock(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** A batch's name ("NEET-A"). Never batch.exam_type: a legacy label ("Mock-07") that matches no test. */
export function batchLabel(batch: Batch | null | undefined): string | null {
  return batch?.name?.trim() || null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot).toLowerCase() : "";
}

function isPdf(file: File): boolean {
  return file.type === "application/pdf" || extensionOf(file.name) === ".pdf";
}

function isDocx(file: File): boolean {
  return file.type === DOCX_MIME || extensionOf(file.name) === ".docx";
}

/** True when the extension or the browser-reported MIME type is one the API accepts (documents or audio). */
export function hasAcceptedType(file: File): boolean {
  return (
    (ACCEPTED_EXTENSIONS as readonly string[]).includes(extensionOf(file.name)) ||
    (ACCEPTED_MIME_TYPES as readonly string[]).includes(file.type) ||
    isAudio(file)
  );
}

/** "PDF document" / "Word document" / "Image" for a file chip. */
export function fileKindLabel(file: File): string {
  if (isPdf(file)) return "PDF document";
  if (isDocx(file)) return "Word document";
  if (isAudio(file)) return "Voice recording";
  return "Image";
}

/**
 * Client-side guard mirroring the API rules (type + size). Returns an error message or null.
 * The server still decides by the file's bytes (magic-number sniffing), not by its name.
 */
export function validateAnswerSheet(file: File, maxBytes: number = MAX_UPLOAD_BYTES, voiceEnabled = true): string | null {
  if (!hasAcceptedType(file)) {
    return `"${file.name}" is not supported. Upload a ${ACCEPTED_LABEL} answer sheet.`;
  }
  if (isAudio(file) && !voiceEnabled) return `"${file.name}" was not attached: ${VOICE_DISABLED_TEXT}.`;
  if (file.size === 0) return `"${file.name}" is empty.`;
  if (file.size > maxBytes) {
    return `"${file.name}" is ${formatBytes(file.size)} - the limit is ${formatBytes(maxBytes)}.`;
  }
  return null;
}

/** Relative time ("just now", "4 min ago") using a caller-supplied clock (never Date.now() in render). */
export function formatRelative(iso: string, now: number | null): string | null {
  if (now === null) return null;
  const t = new Date(toUtcIso(iso)).getTime();
  if (Number.isNaN(t)) return null;
  const seconds = Math.max(0, Math.round((now - t) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? "yesterday" : `${days} days ago`;
}

/** "26 Nov 2026" for an ISO timestamp (null when it does not parse). */
export function formatDay(iso: string): string | null {
  const d = new Date(toUtcIso(iso));
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Relative time under 7 days ("4 min ago", "yesterday"), the date after that ("26 Nov 2026"). */
export function formatUploaded(iso: string, now: number | null): string {
  const t = new Date(toUtcIso(iso)).getTime();
  if (now !== null && Number.isFinite(t) && now - t < 7 * 24 * 3600 * 1000) {
    const relative = formatRelative(iso, now);
    if (relative) return relative;
  }
  return formatDay(iso) ?? iso;
}

/** Backend timestamps are ISO UTC; tolerate a missing zone designator. */
export function toUtcIso(iso: string): string {
  return /(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`;
}

export type QueueFilter = "ALL" | "PROCESSING" | "COMPLETED" | "HUMAN_REVIEW_REQUIRED" | "FAILED";

export function matchesFilter(status: SubmissionStatus, filter: QueueFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "PROCESSING") return status === "PENDING" || status === "PROCESSING";
  return status === filter;
}

/** Each sheet belongs to one status tab; graded sheets with unconfirmed answers need review. */
export function countByFilter(submissions: Submission[]): Record<QueueFilter, number> {
  const counts: Record<QueueFilter, number> = {
    ALL: submissions.length,
    PROCESSING: 0,
    COMPLETED: 0,
    HUMAN_REVIEW_REQUIRED: 0,
    FAILED: 0,
  };
  for (const s of submissions) {
    if (needsTeacher(s)) counts.HUMAN_REVIEW_REQUIRED += 1;
    if (s.status === "PENDING" || s.status === "PROCESSING") counts.PROCESSING += 1;
    else if (isReadyToRelease(s)) counts.COMPLETED += 1;
    else if (s.status === "FAILED") counts.FAILED += 1;
  }
  return counts;
}

/**
 * The processing states faculty and students see (the journey's names): every sheet is in one.
 * Received: uploaded and waiting for a worker. Validating: pages prepared, read and checked
 * against the paper. Needs input: held for a teacher before grading. Scoring: marked against the
 * key and the report written. Report ready, or Failed.
 */
export type SheetState = "received" | "validating" | "needs_input" | "scoring" | "report_ready" | "failed";

export const SHEET_STATE_LABEL: Record<SheetState, string> = {
  received: "Received",
  validating: "Validating",
  needs_input: "Needs your check",
  scoring: "Scoring",
  report_ready: "Ready to release",
  failed: "Failed",
};

/**
 * The pipeline's own step names (pipeline.py current_step: "Queued", "Pre-processing", "OCR &
 * answer structuring", "Transcription", "Rubric evaluation", "Re-grading", "Insights & ROI",
 * "Retrying (2/3)"...) mapped to a plain stage label and the state it belongs to. The step names
 * stay as they are on the server; this is the one place that turns them into words.
 */
const STAGES: [RegExp, string, SheetState][] = [
  [/re-?grad/i, "Marking again with the edited key", "scoring"],
  [/retrying/i, "Trying again after a short failure", "received"],
  [/queue|pending|wait/i, "Waiting to start", "received"],
  [/ingest|upload|receiv/i, "Waiting to start", "received"],
  [/transcri/i, "Transcribing the recording", "validating"],
  [/paper|match/i, "Checking it is the same paper", "validating"],
  [/pre-?process|custody|deskew|contrast|dpi|render|prepar/i, "Preparing the pages", "validating"],
  [/ocr|vision|extract|structur|parse/i, "Reading the pages", "validating"],
  [/evaluat|grad(e|ing)|rubric|score|marking/i, "Marking against the key", "scoring"],
  [/insight|roi|priorit|mastery|persist|saving|storing|database/i, "Writing the report", "scoring"],
];

/**
 * The state a sheet is in, and for a sheet still being processed the plain label of its real
 * stage ("Reading the pages"). An unknown step name keeps the state and gives no label.
 */
export function sheetStage(s: Pick<Submission, "status" | "current_step">): { state: SheetState; stage: string | null } {
  if (s.status === "COMPLETED") return { state: "report_ready", stage: null };
  if (s.status === "FAILED") return { state: "failed", stage: null };
  if (s.status === "HUMAN_REVIEW_REQUIRED") return { state: "needs_input", stage: null };
  const step = s.current_step ?? "";
  for (const [pattern, stage, state] of STAGES) {
    if (pattern.test(step)) return { state, stage };
  }
  return { state: s.status === "PENDING" ? "received" : "validating", stage: null };
}

/** A graded sheet not yet released that still has hard-to-read answers to confirm before release. */
export function hasAnswersToConfirm(s: Pick<Submission, "status" | "release_status" | "low_confidence_answers">): boolean {
  return s.status === "COMPLETED" && s.release_status !== "RELEASED" && (s.low_confidence_answers ?? 0) > 0;
}

/** Needs the teacher: held before grading, or graded with hard-to-read answers to confirm. */
export function needsTeacher(s: Pick<Submission, "status" | "release_status" | "low_confidence_answers">): boolean {
  return s.status === "HUMAN_REVIEW_REQUIRED" || hasAnswersToConfirm(s);
}

export function isReadyToRelease(s: Pick<Submission, "status" | "release_status" | "low_confidence_answers">): boolean {
  return s.status === "COMPLETED" && s.release_status !== "RELEASED" && !hasAnswersToConfirm(s);
}

export function canReleaseWithoutChecks(gate: ReleaseGate | null | undefined): boolean {
  return gate?.can_release === true && !gate.checks.some((check) => check.required && !check.satisfied);
}

/** Names of the status tabs and counts, used the same way on every page. */
export const FILTER_LABEL: Record<QueueFilter, string> = {
  ALL: "All",
  PROCESSING: "In progress",
  COMPLETED: "Ready to release",
  HUMAN_REVIEW_REQUIRED: "Needs your check",
  FAILED: "Failed",
};

/** "1 sheet" / "4 sheets". */
export function sheetCount(n: number): string {
  return n === 1 ? "1 sheet" : `${n} sheets`;
}

/**
 * The seven processing stages of the per-row progress meter (Ingest .. Persist). The pipeline
 * strip adds an eighth, post-processing stage ("Report & delivery").
 */
export const PIPELINE_STEP_COUNT = 7;

const STEP_KEYWORDS: [number, RegExp][] = [
  [6, /persist|saving|storing|database/i],
  [5, /insight|roi|priorit|mastery/i],
  [4, /evaluat|grad(e|ing)|rubric|score/i],
  [3, /ocr|vision|extract|structur|transcri/i],
  [2, /pre-?process|deskew|contrast|dpi|render|prepar/i],
  [1, /queue|pending|wait/i],
  [0, /ingest|upload|receiv/i],
];

/** Best-effort mapping of the backend's free-text current_step to a 0-based stage index (-1 if unknown). */
export function pipelineStepIndex(step: string | null | undefined): number {
  if (!step) return -1;
  for (const [index, pattern] of STEP_KEYWORDS) {
    if (pattern.test(step)) return index;
  }
  return -1;
}

/** 95 -> "1 min 35 s"; 3700 -> "1 h 2 min". */
export function formatDuration(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return "—";
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) {
    const rest = s % 60;
    return rest && minutes < 10 ? `${minutes} min ${rest} s` : `${minutes} min`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** First characters of a SHA-256, as shown in the custody column ("3f9a1c2b…"). */
export function shortHash(hash: string | null | undefined, length = 8): string | null {
  return hash ? `${hash.slice(0, length)}…` : null;
}

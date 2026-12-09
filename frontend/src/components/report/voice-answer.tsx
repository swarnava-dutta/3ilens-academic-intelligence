"use client";

import { DetailTag } from "./analytics/shared";
import { ChevronDown, RotateCcw } from "lucide-react";
import { useState } from "react";
import { IllustrativePill } from "@/components/shared/illustrative-pill";
import { audioUrl, errorCode, errorMessage, getTranscript } from "@/lib/api";
import type { Submission, VoiceInfo, VoiceTranscript } from "@/lib/types";
import { cn } from "@/lib/utils";
import { btnSecondary } from "./dialog";
import { DetailPanel as FoldSection } from "./analytics/shared";
import { UncertainText } from "./uncertain-text";

const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  ta: "Tamil",
  kn: "Kannada",
  te: "Telugu",
};

function languageName(code: string): string {
  const key = code.trim().toLowerCase().split(/[-_]/)[0];
  return LANGUAGE_NAMES[key] ?? code;
}

/** 75 -> "1:15". */
function clock(seconds: number | null | undefined): string | null {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return null;
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** VoiceInfo for a voice submission that has no Result yet (review / pending pages). */
export function voiceInfoFromSubmission(s: Submission): VoiceInfo {
  return {
    audio_url: s.is_demo ? null : `/api/submissions/${s.id}/audio`,
    audio_seconds: s.audio_seconds,
    detected_languages: s.detected_languages ?? [],
    transcription_model: null,
    voice_question: s.voice_question,
    transcript_chars: 0,
    synthetic: s.is_demo,
  };
}

type TranscriptState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; data: VoiceTranscript }
  | { kind: "missing" }
  | { kind: "error"; message: string };

/**
 * The voice answer (FR-2.8): the recording (when stored), duration, detected languages, the
 * transcription model and the transcript, loaded when expanded.
 */
export function VoiceAnswerPanel({
  submissionId,
  voice,
  mappedQuestions,
  isDemo,
}: {
  submissionId: number;
  voice: VoiceInfo;
  /** Questions the transcript was mapped to (whole-recording answers). */
  mappedQuestions?: number[];
  isDemo: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptState>({ kind: "idle" });
  const duration = clock(voice.audio_seconds);
  const languages = voice.detected_languages ?? [];
  const mapped = (mappedQuestions ?? []).filter((q) => Number.isFinite(q));

  async function load() {
    setTranscript({ kind: "loading" });
    try {
      setTranscript({ kind: "ready", data: await getTranscript(submissionId) });
    } catch (err) {
      setTranscript(errorCode(err) === "no_transcript" ? { kind: "missing" } : { kind: "error", message: errorMessage(err) });
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && (transcript.kind === "idle" || transcript.kind === "error")) void load();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm tabular-nums text-fg">
        <span className="font-medium text-heading">Voice answer{duration ? `, ${duration}` : ""}</span>
        {voice.voice_question ? (
          <span>Mapped to Q{voice.voice_question}</span>
        ) : mapped.length ? (
          <span>Model-mapped to Q{mapped.join(", Q")}</span>
        ) : (
          <span>Whole recording, model-mapped</span>
        )}
        {isDemo || voice.synthetic ? <IllustrativePill label="Sample data" title="Synthetic sample voice answer - no audio file, no AI call." /> : null}
      </div>

      {voice.audio_url ? (
        <audio
          controls
          preload="none"
          src={audioUrl(submissionId)}
          className="h-11 w-full"
          aria-label="Play the student's voice answer"
        />
      ) : (
        <p className="text-sm text-fg-muted">
          Audio not stored for sample rows
        </p>
      )}

      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium text-fg-muted">Languages detected</dt>
          <dd className="mt-1 flex flex-wrap gap-1">
            {languages.length ? (
              languages.map((code) => (
                <DetailTag tone="info"
                  key={code}
                  className="max-w-full"
                >
                  <span className="font-mono text-xs text-fg-muted">{code}</span>
                  {languageName(code)}
                </DetailTag>
              ))
            ) : (
              <span className="text-fg-muted">Not reported</span>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-xs font-medium text-fg-muted">Transcription</dt>
          <dd className="mt-1 text-fg">
            {voice.synthetic
              ? "Synthetic transcript - no transcription call"
              : `OpenAI ${voice.transcription_model || "gpt-transcribe"}`}
            <span className="block text-xs text-fg-muted">
              PoC stand-in for Whisper large-v3 / Sarvam - not residency-approved. Cost: unknown.
            </span>
          </dd>
        </div>
      </dl>

      <div className="rounded-control border border-line">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-3 py-2 text-left text-sm font-medium text-heading transition-colors duration-150 hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <span>
            Transcript{voice.transcript_chars > 0 ? <span className="font-normal tabular-nums text-fg-muted">, {voice.transcript_chars} characters</span> : null}
          </span>
          <ChevronDown className={cn("size-4 shrink-0", open && "rotate-180")} aria-hidden strokeWidth={1.75} />
        </button>
        {open ? (
          <div className="border-t border-line px-3 py-2.5" aria-live="polite">
            {transcript.kind === "loading" || transcript.kind === "idle" ? (
              <div className="space-y-2" aria-label="Loading the transcript">
                <div className="h-3 w-full rounded-tag bg-sunken" />
                <div className="h-3 w-5/6 rounded-tag bg-sunken" />
                <div className="h-3 w-2/3 rounded-tag bg-sunken" />
              </div>
            ) : transcript.kind === "missing" ? (
              <p className="text-sm text-fg-muted">No transcript stored for this submission yet.</p>
            ) : transcript.kind === "error" ? (
              <div className="flex flex-wrap items-center gap-2 text-sm text-bad-600" role="alert">
                {transcript.message}
                <button type="button" className={btnSecondary} onClick={() => void load()}>
                  <RotateCcw className="size-3.5" aria-hidden strokeWidth={1.75} />
                  Retry
                </button>
              </div>
            ) : (
              <>
                <blockquote className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-tag bg-sunken px-3 py-2 text-sm leading-normal text-fg">
                  {transcript.data.text.trim() ? <UncertainText text={transcript.data.text} words={[]} /> : "(empty transcript)"}
                </blockquote>
                <p className="mt-1 text-xs text-fg-muted">
                  {transcript.data.synthetic ? "Synthetic sample transcript" : `Model ${transcript.data.model ?? "unknown"}`}
                  {transcript.data.detected_languages.length
                    ? `, ${transcript.data.detected_languages.map(languageName).join(", ")}`
                    : ""}
                </p>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Report card wrapper for the voice answer (the "Original pages" section for voice submissions). */
export function VoiceAnswerCard({
  submissionId,
  voice,
  mappedQuestions,
  isDemo,
}: {
  submissionId: number;
  voice: VoiceInfo;
  mappedQuestions?: number[];
  isDemo: boolean;
}) {
  return (
    <FoldSection
      id="voice-answer"
      title="Voice Answer"
      description="The recording, the languages heard and the transcript the grader read."
    >
      <VoiceAnswerPanel submissionId={submissionId} voice={voice} mappedQuestions={mappedQuestions} isDemo={isDemo} />
    </FoldSection>
  );
}

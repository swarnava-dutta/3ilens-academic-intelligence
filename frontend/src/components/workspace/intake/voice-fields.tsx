"use client";

import { Mic } from "lucide-react";
import { Notice, Tag } from "@/components/ui";
import type { RubricSourceState } from "@/components/rubrics/use-rubric-source";
import { cn } from "@/lib/utils";
import type { VoiceSettings } from "../format";

/** A rubric question a per-question voice recording can answer. */
export interface VoiceQuestionOption {
  question: number;
  topic: string;
}

/** Questions of the intake's answer key (the drafted key; none before it is drafted). */
export function rubricQuestionOptions(state: RubricSourceState): VoiceQuestionOption[] {
  const questions = state.content?.questions ?? [];
  return questions
    .filter((q) => Number.isInteger(q.question))
    .map((q) => ({ question: q.question, topic: q.topic }));
}

/** The voice_question to send: only a question that exists in the chosen rubric (else whole recording). */
export function voiceQuestionFor(value: number | null, questions: number[] | undefined): number | undefined {
  if (value === null) return undefined;
  return !questions || questions.includes(value) ? value : undefined;
}

/** "Answers question" select: whole recording (AI maps it) or one rubric question. */
export function VoiceQuestionSelect({
  id,
  value,
  onChange,
  questions,
  disabled,
  compact,
}: {
  id: string;
  value: number | null;
  onChange: (question: number | null) => void;
  questions: VoiceQuestionOption[];
  disabled?: boolean;
  compact?: boolean;
}) {
  const valid = value !== null && questions.some((q) => q.question === value) ? value : null;
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className={cn("font-medium text-fg-muted", compact ? "text-xs" : "text-sm")}>
        Answers question
      </label>
      <select
        id={id}
        value={valid ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className={cn(
          "block min-h-11 w-full min-w-0 appearance-auto rounded-control border border-border-strong bg-surface pr-8 text-heading focus:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:bg-sunken sm:min-h-9",
          compact ? "px-2 py-1.5 text-xs" : "px-3 py-2 text-sm",
        )}
      >
        <option value="">Whole recording (answers matched to questions)</option>
        {questions.map((q) => (
          <option key={q.question} value={q.question}>
            Q{q.question}
            {q.topic ? ` - ${q.topic}` : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

/** "Voice answer" chip with the mic icon. */
export function VoiceChip({ className }: { className?: string }) {
  return (
    <Tag icon={Mic} tone="info" className={className}>
      Voice answer
    </Tag>
  );
}

/** Transcription provenance, plus the amber warning when the server has no OpenAI key. */
export function VoiceNotes({ voice, className }: { voice: VoiceSettings; className?: string }) {
  return (
    <div className={cn("space-y-1 text-xs", className)}>
      <p className="text-fg-muted">
        Recordings are transcribed by an external service that is not yet approved for student data; use sample
        recordings only.
      </p>
      {!voice.ready ? (
        <Notice tone="warn">
          Voice transcription is not set up on this server, so this recording cannot be read.
        </Notice>
      ) : null}
    </div>
  );
}

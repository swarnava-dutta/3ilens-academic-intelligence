"use client";

import { useId } from "react";
import { useHealth } from "@/components/app-shell";
import type { Batch, LanguageHint } from "@/lib/types";
import { helper, label as labelCls, Select } from "@/components/ui";
import { cn } from "@/lib/utils";
import { batchLabel } from "../format";

const LANGUAGES: { code: LanguageHint; label: string; native: string }[] = [
  { code: "en", label: "English", native: "English" },
  { code: "hi", label: "Hindi", native: "हिन्दी" },
  { code: "ta", label: "Tamil", native: "தமிழ்" },
  { code: "kn", label: "Kannada", native: "ಕನ್ನಡ" },
  { code: "te", label: "Telugu", native: "తెలుగు" },
];

/** "Answer language" multi-select chips (en default; at least one stays selected). */
export function LanguageChips({
  value,
  onChange,
  disabled,
  voice = false,
}: {
  value: LanguageHint[];
  onChange: (next: LanguageHint[]) => void;
  disabled?: boolean;
  /** A voice answer is attached/staged: the chips become the transcription languages. */
  voice?: boolean;
}) {
  const ids = useId();
  function toggle(code: LanguageHint) {
    const on = value.includes(code);
    if (on && value.length === 1) return; // keep at least one language
    const next = on ? value.filter((c) => c !== code) : [...value, code];
    onChange(LANGUAGES.map((l) => l.code).filter((c) => next.includes(c)));
  }

  return (
    <div className="min-w-0 space-y-1.5">
      <span id={`${ids}-label`} className={cn(labelCls, "block")}>
        {voice ? "Languages spoken" : "Answer language"}
      </span>
      <div role="group" aria-labelledby={`${ids}-label`} className="flex flex-wrap gap-2">
        {LANGUAGES.map(({ code, label, native }) => {
          const on = value.includes(code);
          return (
            <button
              key={code}
              type="button"
              aria-pressed={on}
              disabled={disabled}
              onClick={() => toggle(code)}
              title={label}
              className={cn(
                "inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-control border px-2.5 text-sm transition-colors duration-150 ease-out min-[701px]:h-8",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-60",
                on
                  ? "border-primary bg-primary-soft font-medium text-primary-soft-foreground"
                  : "border-border-strong bg-surface text-fg-muted hover:bg-canvas",
              )}
            >
              <span lang={code}>{native}</span>
              {code !== "en" ? <span className="sr-only"> ({label})</span> : null}
            </button>
          );
        })}
      </div>
      <p className={helper}>
        {voice
          ? "Pick every language spoken; mixed Hindi and English is common."
          : "Pick every script the answers are written in."}
      </p>
    </div>
  );
}

/** Optional batch selector (the shell's GET /api/filters batches); hidden when only one batch exists. */
export function BatchSelect({
  value,
  onChange,
  fallback,
  disabled,
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  /** Default batch from /api/health, shown when /api/filters is unavailable. */
  fallback: Batch | null;
  disabled?: boolean;
}) {
  const ids = useId();
  const { batches } = useHealth();

  if (!batches || batches.length < 2) {
    const label = batchLabel(batches?.[0] ?? fallback);
    return label ? (
      <div className="space-y-1.5">
        <span className={cn(labelCls, "block")}>Batch</span>
        <p className="flex h-8 items-center text-sm font-medium text-heading">{label}</p>
      </div>
    ) : null;
  }

  return (
    <div className="min-w-0 space-y-1.5 sm:min-w-48">
      <label htmlFor={`${ids}-batch`} className={cn(labelCls, "block")}>
        Batch (optional)
      </label>
      <Select
        id={`${ids}-batch`}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        className="max-[700px]:[&_select]:h-11 min-[701px]:[&_select]:h-8"
      >
        <option value="">Default ({batchLabel(fallback ?? batches[0]) ?? "first batch"})</option>
        {batches.map((b) => (
          <option key={b.id} value={b.id}>
            {batchLabel(b)}
          </option>
        ))}
      </Select>
    </div>
  );
}

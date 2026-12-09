"use client";

import { TriangleAlert, X } from "lucide-react";
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useFieldControl } from "@/components/ui/field";
import { field, focusRing, tag, type Tone } from "@/components/ui/styles";
import { MAX_RECIPIENTS, splitEmails, type StudentLookup } from "@/lib/recipients";
import { cn } from "@/lib/utils";

export type RecipientNote = { tone: "bad" | "info"; text: string };
export type EmailInputState = { text: string; error: string | null };

export function EmailChips({ emails, onChange, lookups = {}, notes = {}, disabled, max = MAX_RECIPIENTS, onInputStateChange }: {
  emails: string[];
  onChange: (emails: string[]) => void;
  lookups?: Record<string, StudentLookup>;
  notes?: Record<string, RecipientNote>;
  disabled?: boolean;
  max?: number;
  onInputStateChange?: (state: EmailInputState) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const autoId = useId();
  const errorId = `${autoId}-error`;
  const countId = `${autoId}-count`;
  const control = useFieldControl({
    invalid: Boolean(error) || undefined,
    "aria-describedby": `${countId}${error ? ` ${errorId}` : ""}`,
  });

  function updateText(value: string, problem: string | null = null) {
    setText(value);
    setError(problem);
    onInputStateChange?.({ text: value, error: problem });
  }

  function commit(value: string) {
    if (disabled || !value.trim()) return;
    const parsed = splitEmails(value);
    const next = [...emails];
    const overflow: string[] = [];
    let duplicates = 0;
    for (const email of parsed.emails) {
      if (next.includes(email)) duplicates += 1;
      else if (next.length >= max) overflow.push(email);
      else next.push(email);
    }
    const added = next.length - emails.length;
    const problem = parsed.invalid.length ? `"${parsed.invalid[0]}" is not an email address.` : overflow.length
      ? `Up to ${max} students per assignment. Use a batch for a whole class.` : null;
    updateText([...parsed.invalid, ...overflow].join(" "), problem);
    if (added) onChange(next);
    setAnnouncement(`${added ? `Added ${added} ${added === 1 ? "student" : "students"}.` : "No students added."}${duplicates ? ` ${duplicates} ${duplicates === 1 ? "duplicate" : "duplicates"} skipped.` : ""}${problem ? ` ${problem}` : ""}`);
  }

  function remove(email: string) {
    if (disabled) return;
    onChange(emails.filter((item) => item !== email));
    setAnnouncement(`Removed ${email}.`);
    input.current?.focus();
  }

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Backspace" && !text && emails.length) {
      event.preventDefault();
      remove(emails[emails.length - 1]);
    } else if (["Enter", ",", ";", " ", "Tab"].includes(event.key)) {
      if (event.key === "Tab" && !text.trim()) return;
      if (event.key !== "Tab") event.preventDefault();
      commit(text);
    }
  }

  const unknown = emails.filter((email) => lookups[email]?.known === false).length;
  return (
    <div className="min-w-0 space-y-1.5">
      <div className={cn(field, "flex h-auto min-h-11 flex-wrap items-center gap-1 p-1.5 sm:h-auto focus-within:border-primary focus-within:outline-3 focus-within:outline-offset-2 focus-within:outline-focus", disabled && "bg-sunken", control["aria-invalid"] && "border-danger")}>
        <ul role="list" aria-label="Student emails added" className="contents">
          {emails.map((email) => {
            const lookup = lookups[email];
            const note = notes[email];
            const staff = lookup?.known && lookup.role !== "student";
            const tone: Tone = staff || note?.tone === "bad" ? "bad" : note?.tone === "info" ? "info" : lookup?.known ? "ok" : lookup ? "warn" : "neutral";
            return (
              <li key={email} className={cn(tag(tone), "max-w-full shrink px-1.5 whitespace-normal")}>
                {tone === "warn" || tone === "bad" ? <TriangleAlert className="size-3.5 shrink-0" aria-hidden /> : null}
                <span className="min-w-0 py-1 [overflow-wrap:anywhere]">
                  {lookup?.role === "student" && lookup.name ? <span className="block font-semibold">{lookup.name}</span> : null}
                  <span className="block">{email}</span>
                  {staff ? <span className="block font-semibold">staff account</span> : lookup?.known === false ? <span className="block">not signed up yet</span> : lookup?.batch_label ? <span className="block">{lookup.batch_label}</span> : null}
                  {note ? <span className="block font-semibold">{note.text}</span> : null}
                </span>
                <button type="button" aria-label={`Remove ${email}`} disabled={disabled} onClick={() => remove(email)}
                  className={cn("inline-grid size-11 shrink-0 place-items-center rounded-tag hover:bg-surface/60 disabled:cursor-not-allowed disabled:opacity-50 sm:size-7", focusRing)}>
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <input {...control} ref={input} type="text" inputMode="email" autoComplete="off" spellCheck={false} disabled={disabled}
          value={text} placeholder={emails.length ? "Add another email" : "student@example.com"}
          onChange={(event) => updateText(event.target.value)} onKeyDown={keyDown} onBlur={() => commit(text)}
          onPaste={(event) => {
            event.preventDefault();
            const element = event.currentTarget;
            const start = element.selectionStart ?? text.length;
            const end = element.selectionEnd ?? start;
            commit(text.slice(0, start) + event.clipboardData.getData("text") + text.slice(end));
          }}
          className="min-h-9 min-w-0 flex-[1_1_12rem] border-0 bg-transparent px-1.5 text-base text-fg outline-none placeholder:text-fg-placeholder disabled:cursor-not-allowed sm:text-sm" />
      </div>
      {error ? <p id={errorId} role="alert" className="text-xs font-semibold text-danger [overflow-wrap:anywhere]">{error}</p> : null}
      <p id={countId} className="text-xs text-fg-muted tabular-nums">{emails.length} students · {unknown} not signed up yet</p>
      <p aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</p>
    </div>
  );
}

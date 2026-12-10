"use client";

import { useCallback, useState } from "react";
import { ErrorState, Field, Textarea } from "@/components/ui";
import { errorMessage, getBatchStudents, saveBatchStudents } from "@/lib/api";
import { EMAIL_MAX, EMAIL_PATTERN, normalizeEmail } from "@/lib/recipients";
import type { BatchStudent, BatchStudentInput } from "@/lib/types";
import { useAsync } from "@/lib/use-async";

const MAX_ROSTER = 500;

/** One "Name, email" per line (email optional; a tab pasted from a spreadsheet works too), duplicates dropped. */
export function parseRoster(text: string): { students: BatchStudentInput[]; error: string | null } {
  const students: BatchStudentInput[] = [];
  const seen = new Set<string>();
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const [first, ...rest] = line.split(/[,\t]/);
    const name = first.split(/\s+/).filter(Boolean).join(" ");
    const email = normalizeEmail(rest.join(","));
    const where = `Line ${index + 1}:`;
    if (!name) return { students, error: `${where} add the student's name before the email.` };
    if (name.length > 120) return { students, error: `${where} the name is longer than 120 characters.` };
    if (email && (email.length > EMAIL_MAX || !EMAIL_PATTERN.test(email))) return { students, error: `${where} "${email}" is not an email address.` };
    const key = email || name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    students.push(email ? { name, email } : { name });
  }
  return { students, error: students.length > MAX_ROSTER ? `Up to ${MAX_ROSTER} students per batch.` : null };
}

const rosterText = (rows: BatchStudent[]) => rows.map((s) => (s.email ? `${s.name}, ${s.email}` : s.name)).join("\n");

/** A batch's saved roster and the edited text (saved with the batch through `save`). */
export function useRosterDraft(batchId: number) {
  const saved = useAsync(useCallback(() => getBatchStudents(batchId), [batchId]));
  const [draft, setDraft] = useState<string | null>(null);
  const [checked, setChecked] = useState(false); // show a problem after the field is left or the form submitted
  const savedText = saved.data ? rosterText(saved.data) : "";
  const parsed = parseRoster(draft ?? savedText);
  const changed = saved.data !== null && draft !== null &&
    JSON.stringify(parsed.students) !== JSON.stringify(parseRoster(savedText).students);
  return {
    saved,
    text: draft ?? savedText,
    setDraft,
    count: parsed.students.length,
    invalid: draft !== null && parsed.error !== null,
    error: draft !== null && checked ? parsed.error : null,
    check: () => setChecked(true),
    changed,
    save: () => saveBatchStudents(batchId, parsed.students),
  };
}

export type RosterDraft = ReturnType<typeof useRosterDraft>;

/** The "Students" textarea of a batch editor, with the count. */
export function RosterField({ roster, id, disabled }: { roster: RosterDraft; id?: string; disabled?: boolean }) {
  const { saved } = roster;
  if (saved.error && !saved.data) {
    return <ErrorState what="Could not load this batch's students." hint="Other changes can still be saved." onRetry={() => void saved.reload()} retrying={saved.loading} detail={errorMessage(saved.error)} />;
  }
  return (
    <Field
      label="Students"
      id={id}
      error={roster.error}
      helper={saved.data === null ? "Loading the students…" : `${roster.count} ${roster.count === 1 ? "student" : "students"} · one per line: Name, email (email optional). Empty: students are counted from their sheets.`}
    >
      <Textarea
        rows={6}
        value={roster.text}
        disabled={disabled || saved.data === null}
        onChange={(e) => roster.setDraft(e.target.value)}
        onBlur={roster.check}
        placeholder={"Aarav Sharma, aarav@example.com\nDiya Patel"}
        spellCheck={false}
        autoComplete="off"
      />
    </Field>
  );
}

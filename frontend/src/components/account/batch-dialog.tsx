"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { Button, Dialog, ErrorState, Field, Input, Notice, Tag } from "@/components/ui";
import { errorMessage, updateBatch } from "@/lib/api";
import type { Batch, BatchPatchInput } from "@/lib/types";
import { formatDay, STRATEGY_LABEL, STRATEGY_TONE } from "./format";
import { RosterField, useRosterDraft } from "./roster-field";

/** Today as YYYY-MM-DD on this device (the API refuses a date in the past, in IST). */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Faculty edit one batch's exam date (or set it back to the usual NEET date) through PATCH
 * /api/batches/{id}, and its students through PUT /api/batches/{id}/students; owners edit batches on
 * Branches. Mount it only while open (a fresh form each time).
 */
export function BatchDialog({
  batch,
  onClose,
  onSaved,
}: {
  batch: Batch;
  onClose: () => void;
  onSaved: (batch: Batch) => void | Promise<void>;
}) {
  const id = useId();
  const [examDate, setExamDate] = useState(batch.exam_date_assumed ? "" : (batch.exam_date ?? ""));
  const [dateError, setDateError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const roster = useRosterDraft(batch.id);
  const min = today();

  // After Dialog's own effect opens it (which focuses the close button), start in the first field.
  useEffect(() => {
    document.getElementById(`${id}-date`)?.focus();
  }, [id]);

  async function save(input: BatchPatchInput) {
    setSaving(true);
    setFailed(null);
    try {
      const saved = await updateBatch(batch.id, input);
      if (roster.changed) await roster.save();
      await onSaved(saved);
    } catch (err) {
      setFailed(err);
      setSaving(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (examDate && examDate < min) {
      setDateError("Choose today or a later date.");
      document.getElementById(`${id}-date`)?.focus();
      return;
    }
    if (roster.invalid) {
      roster.check();
      document.getElementById(`${id}-students`)?.focus();
      return;
    }
    void save({ exam_date: examDate || null });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!saving}
      title={<span className="block max-w-[28ch] text-balance [overflow-wrap:anywhere]">Edit {batch.name}</span>}
      description={`Exam: ${batch.exam || "NEET"}. Students' study plans follow the time left to the exam date.`}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form={`${id}-form`} variant="primary" busy={saving}>
            Save batch
          </Button>
        </div>
      }
    >
      <form id={`${id}-form`} onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field
          label="Exam date"
          id={`${id}-date`}
          helper={
            examDate
              ? "Clear the date to use the usual NEET date again."
              : `Empty: the usual NEET date is used${batch.exam_date_assumed && batch.exam_date ? ` (${formatDay(batch.exam_date)})` : ""}.`
          }
          error={dateError}
        >
          <Input
            type="date"
            min={min}
            value={examDate}
            disabled={saving}
            onChange={(e) => {
              setExamDate(e.target.value);
              setDateError(null);
            }}
            className="sm:w-48"
          />
        </Field>
        <RosterField roster={roster} id={`${id}-students`} disabled={saving} />
        {batch.strategy_mode ? (
          <Notice tone="info">
            Study plans now: <Tag tone={STRATEGY_TONE[batch.strategy_mode]}>{STRATEGY_LABEL[batch.strategy_mode]}</Tag>. A new date
            can move the batch to another mode.
          </Notice>
        ) : null}
        <p className="text-dense text-fg-muted [overflow-wrap:anywhere]">
          Faculty lead: {batch.faculty_lead || "none"}. The institute owner changes it.
        </p>
        {failed ? (
          <ErrorState what={`Could not save ${batch.name}.`} hint="Check the date and the students, then try again." detail={errorMessage(failed)} />
        ) : null}
      </form>
    </Dialog>
  );
}

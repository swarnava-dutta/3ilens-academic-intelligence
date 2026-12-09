"use client";

import { useState } from "react";
import { CalendarDays, Check, CircleX, LoaderCircle, RotateCcw } from "lucide-react";
import { useHealth } from "@/components/app-shell";
import { Popover } from "@/components/shared/popover";
import { errorCode, errorMessage, errorStatus, updateBatch } from "@/lib/api";
import type { Batch, StrategyMode } from "@/lib/types";
import { cn } from "@/lib/utils";
import { btn, field } from "@/components/ui";
import { POPOVER_PANEL } from "./format";

const STRATEGY_LOOK: Record<StrategyMode, { label: string; range: string; text: string }> = {
  broad: {
    label: "Broad",
    range: "90+ days",
    text: "Time to learn weak chapters from scratch: cover high-weightage gaps broadly.",
  },
  focused: {
    label: "Focused",
    range: "30-89 days",
    text: "Concentrate on the top chapters; drill rather than re-learn.",
  },
  revision: {
    label: "Revision",
    range: "7-29 days",
    text: "Revise and fix recurring errors; no new chapters.",
  },
  consolidation: {
    label: "Consolidation",
    range: "0-6 days",
    text: "Consolidate strengths, light review, rest.",
  },
};

function formatDate(iso: string | null): string {
  if (!iso) return "not set";
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function ExamDateForm({ batch, onSaved, close }: { batch: Batch; onSaved: () => Promise<void> | void; close: () => void }) {
  const { refresh: refreshHealth } = useHealth();
  const [draft, setDraft] = useState(batch.exam_date ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const strategy = batch.strategy_mode ? STRATEGY_LOOK[batch.strategy_mode] : null;

  async function save(examDate: string | null) {
    setSaving(true);
    setError(null);
    try {
      await updateBatch(batch.id, { exam_date: examDate });
      await Promise.all([onSaved(), refreshHealth()]);
      close();
    } catch (err) {
      const status = errorStatus(err);
      setError(
        !errorCode(err) && (status === 404 || status === 405)
          ? "Editing the exam date is not available on this API build yet."
          : errorMessage(err),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <p className="font-semibold text-heading">
          {batch.exam || "NEET"} exam date for {batch.name}
        </p>
        {batch.exam_date_assumed ? (
          <p className="mt-0.5 text-xs text-fg-muted">Assumed: the default exam date, not one entered for this batch.</p>
        ) : null}
      </div>
      {strategy ? (
        <p className="text-xs text-fg-muted">
          <span className="font-medium text-heading">
            {strategy.label} mode ({strategy.range}):
          </span>{" "}
          {strategy.text} Students&apos; study plans follow this mode.
        </p>
      ) : null}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft) void save(draft);
        }}
      >
        <label htmlFor={`exam-date-${batch.id}`} className="sr-only">
          Exam date
        </label>
        <input
          id={`exam-date-${batch.id}`}
          type="date"
          value={draft}
          required
          disabled={saving}
          onChange={(e) => setDraft(e.target.value)}
          className={cn(field, "w-auto")}
        />
        <button type="submit" disabled={saving || !draft} className={btn.primary}>
          {saving ? (
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden />
          ) : (
            <Check className="size-4" strokeWidth={1.75} aria-hidden />
          )}
          Save
        </button>
        {!batch.exam_date_assumed ? (
          <button type="button" onClick={() => void save(null)} disabled={saving} className={btn.secondary}>
            <RotateCcw className="size-4" strokeWidth={1.75} aria-hidden />
            Use default
          </button>
        ) : null}
      </form>
      {error ? (
        <p role="alert" className="flex items-start gap-2 text-sm text-heading">
          <CircleX className="mt-0.5 size-4 shrink-0 text-bad-600" strokeWidth={1.75} aria-hidden />
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The batch's exam date as a secondary button ("2 May 2027", "(assumed)" when it is the default);
 * opens the exam-date form. The days left are in the rail, so they are not repeated here.
 */
export function ExamChip({ batch, onSaved }: { batch: Batch; onSaved: () => Promise<void> | void }) {
  const exam = batch.exam || "NEET";
  const date = batch.exam_date ? formatDate(batch.exam_date) : "Not set";
  const passed = batch.exam_date !== null && batch.exam_date !== undefined && typeof batch.days_to_exam !== "number";
  return (
    <Popover
      align="left"
      chevron={false}
      panelClassName={POPOVER_PANEL}
      srLabel={`${exam} date: ${date}${batch.exam_date_assumed ? " (assumed)" : ""}${passed ? " (passed)" : ""}. Change it`}
      buttonClassName={cn(btn.secondary, "w-full justify-start font-normal sm:w-auto")}
      icon={<CalendarDays className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />}
      label={
        <span className="min-w-0 truncate tabular-nums">
          {date}
          {batch.exam_date_assumed ? <span className="text-fg-muted"> (assumed)</span> : null}
          {passed ? <span className="text-fg-muted"> (passed)</span> : null}
        </span>
      }
    >
      {(close) => <ExamDateForm batch={batch} onSaved={onSaved} close={close} />}
    </Popover>
  );
}

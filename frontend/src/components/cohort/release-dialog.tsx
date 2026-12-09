"use client";

import { useState } from "react";
import { BadgeCheck, CircleX, LoaderCircle } from "lucide-react";
import { Checkbox } from "@/components/ui";
import { useOptionalSession } from "@/components/shell/session-context";
import { errorMessage } from "@/lib/api";
import { releaseAsStaff } from "@/lib/gated-api";
import type { ReleaseCheckId } from "@/lib/types";
import { pct1, plural } from "@/lib/format";
import { btnPrimary, btnSecondary, Dialog } from "./dialog";

export interface ReleaseTarget {
  submission_id: number;
  student_name: string;
  pct: number;
}

function ReleaseForm({
  rows,
  isDemo,
  onClose,
  onReleased,
}: {
  rows: ReleaseTarget[];
  isDemo: boolean;
  onClose: () => void;
  onReleased: (count: number) => void;
}) {
  const reviewer = useOptionalSession()?.name ?? "";
  const [checked, setChecked] = useState(false);
  const [incomplete, setIncomplete] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(() => new Set(rows.map((row) => row.submission_id)));
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Set<number>>(() => new Set());
  const [failures, setFailures] = useState<{ name: string; message: string }[]>([]);
  const pending = rows.filter((r) => selected.has(r.submission_id) && !done.has(r.submission_id));

  async function submit() {
    const name = reviewer.trim();
    if (!name || !checked || !pending.length) return;
    setSaving(true);
    setFailures([]);
    const ok = new Set(done);
    const failed: { name: string; message: string }[] = [];
    const confirmations: ReleaseCheckId[] = ["key_checked", "hard_to_read_checked"];
    if (incomplete) confirmations.push("incomplete_attempt_ok");
    for (const row of pending) {
      try {
        await releaseAsStaff(row.submission_id, { note: null, confirmations });
        ok.add(row.submission_id);
      } catch (err) {
        failed.push({ name: row.student_name, message: errorMessage(err) });
      }
    }
    const released = ok.size - done.size;
    setDone(ok);
    setFailures(failed);
    setSaving(false);
    if (released > 0) onReleased(failed.length ? -released : ok.size);
  }

  const formId = "release-reports";
  return (
    <Dialog
      open
      onClose={onClose}
      eyebrow="Academic release"
      title={`Release ${plural(rows.length, "report")}`}
      description="Released reports are no longer marked provisional. Each can be revoked from its report page."
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} className={btnSecondary}>
            {done.size ? "Close" : "Cancel"}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving || !pending.length || !checked || !reviewer.trim()}
            className={btnPrimary}
          >
            {saving ? (
              <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden />
            ) : (
              <BadgeCheck className="size-4" strokeWidth={1.75} aria-hidden />
            )}
            {failures.length && done.size ? "Retry the rest" : `Release ${plural(pending.length, "report")}`}
          </button>
        </div>
      }
    >
      <form
        id={formId}
        className="space-y-4 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <ul className="max-h-56 divide-y divide-line-soft overflow-y-auto rounded-control border border-line">
          {rows.map((r) => (
            <li key={r.submission_id} className="flex items-center justify-between gap-3 px-3 py-1.5">
              <Checkbox label={r.student_name} checked={selected.has(r.submission_id)} disabled={saving || done.has(r.submission_id)}
                onChange={(e) => {
                  const ticked = e.target.checked;
                  setSelected((previous) => {
                    const next = new Set(previous);
                    if (ticked) next.add(r.submission_id); else next.delete(r.submission_id);
                    return next;
                  });
                }} />
              <span className="text-xs tabular-nums text-fg-muted">
                {done.has(r.submission_id) ? "released" : !selected.has(r.submission_id) ? "Held back" : pct1(r.pct)}
              </span>
            </li>
          ))}
        </ul>
        {isDemo ? (
          <p className="text-xs text-fg-muted">Synthetic demo sheets: releasing them only demonstrates the gate.</p>
        ) : null}
        <p className="text-sm text-heading">Reviewer: {reviewer || "Sign in as institute staff"}</p>
        <p className="text-xs text-fg-muted">Clear a student&apos;s checkbox to hold their report back.</p>
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            className="mt-0.5 size-4 accent-accent-600"
          />
          <span className="text-fg">I have checked these marks and the answer key; release them to students.</span>
        </label>
        <Checkbox label="Also release incomplete attempts" checked={incomplete} disabled={saving}
          onChange={(e) => setIncomplete(e.target.checked)} />
        {failures.length ? (
          <div role="alert" className="flex items-start gap-2 text-heading">
            <CircleX className="mt-0.5 size-4 shrink-0 text-bad-600" strokeWidth={1.75} aria-hidden />
            <div>
            <p className="font-medium">
              {done.size ? `Released ${plural(done.size, "report")}; ` : ""}
              {plural(failures.length, "report")} could not be released:
            </p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {failures.map((f) => (
                <li key={f.name}>
                  {f.name}: {f.message}
                </li>
              ))}
            </ul>
            </div>
          </div>
        ) : null}
      </form>
    </Dialog>
  );
}

/** Bulk academic release of the provisional reports in view: a named reviewer and a confirm. */
export function ReleaseDialog({
  rows,
  isDemo,
  onClose,
  onReleased,
}: {
  rows: ReleaseTarget[] | null;
  isDemo: boolean;
  onClose: () => void;
  /** count > 0: all released (the dialog closes); count < 0: some released, some failed. */
  onReleased: (count: number) => void;
}) {
  if (!rows || rows.length === 0) return null;
  return <ReleaseForm rows={rows} isDemo={isDemo} onClose={onClose} onReleased={onReleased} />;
}

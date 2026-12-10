"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CircleX, LoaderCircle } from "lucide-react";
import { Checkbox, Notice, Tag } from "@/components/ui";
import { useOptionalSession } from "@/components/shell/session-context";
import { useStaffRoutes } from "@/components/shell/staff-area";
import { canReleaseWithoutChecks } from "@/components/workspace/format";
import { errorMessage } from "@/lib/api";
import { getReleaseGate, releaseAsStaff } from "@/lib/gated-api";
import type { ReleaseGate } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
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
  const staff = useStaffRoutes();
  const [checked, setChecked] = useState(false);
  const [excluded, setExcluded] = useState<Set<number>>(() => new Set());
  const [expanded, setExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<Set<number>>(() => new Set());
  const [failures, setFailures] = useState<{ id: number; name: string; message: string }[]>([]);
  const gates = useAsync(useCallback(async () => {
    const loaded = new Map<number, { gate: ReleaseGate | null; error: string | null }>();
    for (const row of rows) {
      try {
        const gate = await getReleaseGate(row.submission_id);
        if (gate.submission_id !== row.submission_id) throw new Error("This report's checks could not be verified. Retry checks.");
        loaded.set(row.submission_id, { gate, error: null });
      } catch (err) {
        loaded.set(row.submission_id, { gate: null, error: errorMessage(err) });
      }
    }
    return loaded;
  }, [rows]));
  const ready = (id: number) => !gates.loading && !gates.error && canReleaseWithoutChecks(gates.data?.get(id)?.gate);
  const pending = rows.filter((r) => ready(r.submission_id) && !excluded.has(r.submission_id) && !done.has(r.submission_id));
  const close = () => { if (!saving) onClose(); };

  async function submit() {
    const name = reviewer.trim();
    if (!name || !checked || !pending.length) return;
    setSaving(true);
    setFailures([]);
    const ok = new Set(done);
    const failed: { id: number; name: string; message: string }[] = [];
    for (const row of pending) {
      try {
        const latest = await getReleaseGate(row.submission_id);
        if (latest.submission_id !== row.submission_id || !canReleaseWithoutChecks(latest)) {
          throw new Error("This report now needs your check. Open Check answers before release.");
        }
        const released = await releaseAsStaff(row.submission_id, { note: null, confirmations: [] });
        if (released.status !== "RELEASED") throw new Error("Release was not confirmed. Check the report before retrying.");
        ok.add(row.submission_id);
      } catch (err) {
        failed.push({ id: row.submission_id, name: row.student_name, message: errorMessage(err) });
      }
    }
    const released = ok.size - done.size;
    setDone(ok);
    setFailures(failed);
    setSaving(false);
    if (failed.length) void gates.reload();
    if (released > 0) onReleased(failed.length ? -released : ok.size);
  }

  const formId = "release-reports";
  return (
    <Dialog
      open
      onClose={close}
      eyebrow="Academic release"
      title={`Release ${plural(rows.length, "report")}`}
      description="Reports with unresolved checks stay unticked. Check them from their report page before release."
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={close} disabled={saving} className={btnSecondary}>
            {done.size ? "Close" : "Cancel"}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={saving || gates.loading || !pending.length || !checked || !reviewer.trim()}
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
        {gates.loading ? <p role="status" className="text-sm text-fg-muted">Loading release checks for {plural(rows.length, "report")}…</p> : null}
        <ul className="max-h-80 divide-y divide-line-soft overflow-y-auto rounded-control border border-line">
          {(expanded ? rows : rows.slice(0, 5)).map((r) => {
            const entry = gates.data?.get(r.submission_id);
            const resolved = ready(r.submission_id);
            const released = done.has(r.submission_id);
            const missing = entry?.gate?.checks.filter((check) => check.required && !check.satisfied) ?? [];
            return (
            <li key={r.submission_id} className="space-y-1 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <Checkbox label={r.student_name} checked={released || (resolved && !excluded.has(r.submission_id))} disabled={saving || released || !resolved}
                onChange={(e) => {
                  const ticked = e.target.checked;
                  setExcluded((previous) => {
                    const next = new Set(previous);
                    if (ticked) next.delete(r.submission_id); else next.add(r.submission_id);
                    return next;
                  });
                }} />
              <Tag tone={released ? "ok" : resolved ? "neutral" : "warn"} className="whitespace-nowrap">
                {released ? "Released" : gates.loading ? "Loading checks" : resolved ? "Ready to release" : "Needs your check"}
              </Tag>
              </div>
              <p className="text-xs tabular-nums text-fg-muted">{pct1(r.pct)}{resolved && excluded.has(r.submission_id) ? " · Unselected" : ""}</p>
              {!released && !gates.loading && !resolved ? <div className="text-sm text-fg">
                <p>{entry?.error || missing.map((check) => check.detail).join(" ") || "Release requirements could not be verified. Retry checks."}</p>
                <Link href={`${staff.report(r.submission_id)}#release-gate`} className={btnSecondary}>Check answers</Link>
              </div> : null}
            </li>
          );})}
        </ul>
        {rows.length > 5 ? <button type="button" className={btnSecondary} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Show fewer" : `View all ${rows.length} reports`}
        </button> : null}
        <button type="button" className={btnSecondary} disabled={gates.loading || saving} onClick={() => void gates.reload()}>Retry checks</button>
        {isDemo ? (
          <p className="text-xs text-fg-muted">Synthetic demo sheets: releasing them only demonstrates the gate.</p>
        ) : null}
        <p className="text-sm text-heading">Reviewer: {reviewer || "Sign in as faculty"}</p>
        <p className="text-xs text-fg-muted">Clear a student&apos;s checkbox to hold their report back.</p>
        <Checkbox label="I have checked the selected reports and want to release them to students." checked={checked} disabled={saving}
          onChange={(e) => setChecked(e.target.checked)} />
        {done.size ? <Notice tone="ok">Released {plural(done.size, "report")}.</Notice> : null}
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
                <li key={f.id}>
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
  const session = useOptionalSession();
  if (!rows || rows.length === 0) return null;
  if (session?.role === "admin") return <Notice tone="info">Awaiting faculty release</Notice>;
  return <ReleaseForm rows={rows} isDemo={isDemo} onClose={onClose} onReleased={onReleased} />;
}

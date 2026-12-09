"use client";

import { useEffect, useId, useState } from "react";
import { ChevronDown, History, Loader2 } from "lucide-react";
import { btnPrimary, btnSecondary, Dialog, fieldClass, type ToastMessage } from "@/components/cohort/dialog";
import { Notice, Tag } from "@/components/ui";
import {
  createRubricVersion,
  errorMessage,
  getReevaluationEstimate,
  getRubrics,
} from "@/lib/api";
import { inr, plural } from "@/lib/format";
import type { ReevaluationEstimate, Rubric, RubricContent, RubricVersionResult } from "@/lib/types";
import { cn } from "@/lib/utils";
import { BloomSuggestions } from "./bloom-suggestions";
import { RubricDraftEditor } from "./rubric-draft-editor";
import {
  cloneContent,
  compareContents,
  normalizeContent,
  paperCodeOf,
  policyKey,
  questionList,
  rubricLabel,
  rubricStatusLabel,
  validateContent,
  versionLabel,
} from "./rubric-utils";

type EstimateState = { rubricId: number; data: ReevaluationEstimate | null; error: string | null } | null;

/** Rubrics in the same family as `rubric` (same name, or linked by parent_id), oldest first. */
function lineage(rubric: Rubric, all: Rubric[]): Rubric[] {
  const ids = new Set<number>([rubric.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of all) {
      if (ids.has(r.id)) continue;
      if ((r.parent_id !== null && ids.has(r.parent_id)) || all.some((x) => ids.has(x.id) && x.parent_id === r.id)) {
        ids.add(r.id);
        grew = true;
      }
    }
  }
  return all
    .filter((r) => ids.has(r.id) || r.name === rubric.name)
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id - b.id);
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * Collapsible "Answer keys used" card on /cohort: pick an intake's key, edit it in the review table and
 * save it as the next version. Re-grading asks for confirmation first, showing how many students will
 * be re-graded and the estimated cost (the saved reading of each sheet is reused: no sheet is read again).
 */
export function RubricVersionsPanel({
  preferredRubricId,
  defaultOpen = false,
  onRerunQueued,
  onToast,
}: {
  /** Answer key to open first (the test filter, or the cohort's key). */
  preferredRubricId: number | null;
  /** Start expanded; turning true later ("Check the key") expands it too. */
  defaultOpen?: boolean;
  onRerunQueued: () => Promise<void> | void;
  onToast: (toast: ToastMessage) => void;
}) {
  const ids = useId();
  const [open, setOpen] = useState(defaultOpen);
  const [wasDefaultOpen, setWasDefaultOpen] = useState(defaultOpen);
  if (defaultOpen !== wasDefaultOpen) {
    setWasDefaultOpen(defaultOpen);
    if (defaultOpen) setOpen(true);
  }
  const [rubrics, setRubrics] = useState<Rubric[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [content, setContent] = useState<RubricContent | null>(null);
  const [changeNote, setChangeNote] = useState("");
  const [estimate, setEstimate] = useState<EstimateState>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<RubricVersionResult | null>(null);

  const selected =
    rubrics?.find((r) => r.id === selectedId) ??
    rubrics?.find((r) => r.id === preferredRubricId) ??
    rubrics?.[rubrics.length - 1] ??
    null;
  const baseline = selected?.content ?? null;
  const editing = content && selected ? content : selected ? cloneContent(selected.content) : null;

  // Load the rubrics the first time the card is opened.
  useEffect(() => {
    if (!open || rubrics) return;
    let cancelled = false;
    getRubrics()
      .then((list) => {
        if (!cancelled) setRubrics(list);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [open, rubrics]);

  // Students affected and estimated cost of re-grading everything on the selected rubric.
  const selectedRubricId = selected?.id ?? null;
  useEffect(() => {
    if (!open || selectedRubricId === null) return;
    let cancelled = false;
    getReevaluationEstimate(selectedRubricId)
      .then((data) => {
        if (!cancelled) setEstimate({ rubricId: selectedRubricId, data, error: null });
      })
      .catch((err: unknown) => {
        if (!cancelled) setEstimate({ rubricId: selectedRubricId, data: null, error: errorMessage(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [open, selectedRubricId, lastResult]);

  function select(id: number) {
    setSelectedId(id);
    setContent(null);
    setChangeNote("");
    setSaveError(null);
  }

  const current = estimate && estimate.rubricId === selectedRubricId ? estimate : null;
  const est = current?.data ?? null;
  const normalized = editing ? normalizeContent(editing) : null;
  const diff = baseline && normalized ? compareContents(normalizeContent(baseline), normalized) : null;
  const changed = diff ? diff.added.length + diff.removed.length + diff.changed.length > 0 : false;
  const nameChanged = !!(baseline && normalized && normalizeContent(baseline).name !== normalized.name);
  // A rubric-wide marking-policy change re-scores every question even when no question changed.
  const policyChanged = !!(baseline && normalized && policyKey(normalizeContent(baseline)) !== policyKey(normalized));
  const paperCodeChanged = !!(baseline && normalized && paperCodeOf(baseline) !== paperCodeOf(normalized));
  const issues = editing ? validateContent(editing) : null;
  const anyChange = changed || nameChanged || policyChanged || paperCodeChanged;
  const canSave = !!selected && !!normalized && anyChange && (issues?.count ?? 1) === 0 && !saving;
  const students = est?.students ?? null;

  async function save(reprocess: boolean) {
    if (!selected || !normalized) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await createRubricVersion(selected.id, {
        content: normalized,
        change_note: changeNote.trim() || null,
        reprocess,
      });
      setLastResult(result);
      setConfirmOpen(false);
      const queued = result.queued_submission_ids?.length ?? 0;
      const compat = result.compatibility;
      const compatText = compat
        ? compat.reusable
          ? "same question numbers, the saved reading of each sheet is reused"
          : `question numbers changed (added ${questionList(compat.added)}, removed ${questionList(compat.removed)})`
        : "";
      onToast({
        kind: "success",
        message: reprocess
          ? `${plural(queued, "report")} queued to be re-graded - no sheet is read again. ${result.rubric.name} ${versionLabel(result.rubric.version)} saved; ${compatText}.`
          : `${result.rubric.name} ${versionLabel(result.rubric.version)} saved (no reports re-graded); ${compatText}.`,
      });
      // Show the new version in the picker and keep editing from it.
      setRubrics((prev) => [...(prev ?? []).filter((r) => r.id !== result.rubric.id), result.rubric]);
      setSelectedId(result.rubric.id);
      setContent(null);
      setChangeNote("");
      await onRerunQueued();
    } catch (err) {
      const message = errorMessage(err);
      setSaveError(message);
      onToast({ kind: "error", message: `Answer key not saved: ${message}` });
    } finally {
      setSaving(false);
    }
  }

  const family = selected && rubrics ? lineage(selected, rubrics) : [];

  return (
    <section aria-labelledby={`${ids}-title`} className="min-w-0 border-y border-line-soft">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={`${ids}-panel`}
        className="flex min-h-11 w-full cursor-pointer items-start justify-between gap-3 rounded-control py-3 text-left transition-colors duration-150 hover:text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <span className="flex min-w-0 items-start gap-2">
          <History className="mt-px size-5 shrink-0 text-kpi-icon" strokeWidth={1.75} aria-hidden />
          <span className="min-w-0">
            <span id={`${ids}-title`} className="block text-base font-bold tracking-[-0.02em] text-heading">
              Answer Keys Used · Edit and Re-grade
            </span>
            <span className="mt-0.5 block text-dense text-fg-muted">
              Fix the key or marks, save the next version and re-grade every report from the saved reading of its
              sheet · No sheet is read again
            </span>
          </span>
        </span>
        <ChevronDown
          className={cn("mt-1 size-4 shrink-0 text-kpi-icon transition-transform duration-150 motion-reduce:transition-none", open && "rotate-180")}
          aria-hidden
        />
      </button>

      <div id={`${ids}-panel`} hidden={!open} className="space-y-5 border-t border-line-soft py-4">
        {!rubrics ? (
          loadError ? (
            <Notice tone="bad">Could not load the answer keys: {loadError}</Notice>
          ) : (
            <p className="flex items-center gap-2 text-sm text-fg-muted">
              <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> Loading answer keys…
            </p>
          )
        ) : rubrics.length === 0 || !selected || !editing ? (
          <p className="text-sm text-fg-muted">
            No answer keys yet. Every intake brings its own: add the question paper or answer key with the sheets on
            the intake page.
          </p>
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <label htmlFor={`${ids}-rubric`} className="text-dense font-bold text-ink-800">
                  Answer key to revise
                </label>
                <select
                  id={`${ids}-rubric`}
                  value={selected.id}
                  disabled={saving}
                  onChange={(e) => select(Number(e.target.value))}
                  className={cn(fieldClass, "appearance-auto")}
                >
                  {rubrics.map((r) => (
                    <option key={r.id} value={r.id}>
                      {rubricLabel(r)}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-fg-muted">
                  {rubricStatusLabel(selected.status)}
                  {selected.rubric_hash ? (
                    <span className="font-mono" title={`Answer key fingerprint (SHA-256) ${selected.rubric_hash}`}>
                      , {selected.rubric_hash.slice(0, 10)}…
                    </span>
                  ) : null}
                </p>
              </div>
              {family.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-dense font-bold text-ink-800">Version History</p>
                  <ol className="divide-y divide-line-soft rounded-control border border-line-soft bg-surface text-xs">
                    {family.map((r) => (
                      <li
                        key={r.id}
                        aria-current={r.id === selected.id ? "true" : undefined}
                        className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5", r.id === selected.id && "bg-accent-50 font-semibold")}
                      >
                        <span className="text-heading">{versionLabel(r.version)}</span>
                        <span className="tabular-nums text-fg-muted">{formatDate(r.created_at)}</span>
                        <Tag tone={r.status === "FACULTY_APPROVED" ? "ok" : "neutral"}>
                          {r.status === "FACULTY_APPROVED" ? "approved" : "draft"}
                        </Tag>
                        {r.change_note ? <span className="font-normal text-fg-muted">- {r.change_note}</span> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>

            <BloomSuggestions
              rubricId={selected.id}
              content={editing}
              disabled={saving}
              onApply={(next, mode) => {
                setContent(next);
                if (!changeNote.trim()) {
                  setChangeNote(mode === "ai" ? "Bloom levels (suggested)" : "Bloom levels (rule-based suggestion)");
                }
              }}
            />

            <RubricDraftEditor
              key={selected.id}
              value={editing}
              onChange={(next) => setContent(next)}
              baseline={baseline}
              disabled={saving}
            />

            <div className="space-y-1.5">
              <label htmlFor={`${ids}-note`} className="text-dense font-bold text-ink-800">
                Change note <span className="font-normal text-fg-muted">(kept with the version for audit)</span>
              </label>
              <input
                id={`${ids}-note`}
                value={changeNote}
                maxLength={500}
                disabled={saving}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder="e.g. Q2: accept 'semi-dominance' as incomplete dominance; Q3 marks 4 to 5"
                className={fieldClass}
              />
            </div>

            {/* Preview of what re-grading will do */}
            <div
              className={cn(
                "rounded-control border-l-[3px] px-3 py-2.5 text-sm",
                anyChange ? "border-l-notice-info bg-panel-info text-fg" : "border-l-line-strong bg-sunken text-fg-muted",
              )}
              aria-live="polite"
            >
              {!anyChange ? (
                <p>No changes yet. Edit a question above to see what re-grading will do.</p>
              ) : (
                <>
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-bold text-heading">
                    {students !== null
                      ? `${plural(students, "report")} will be re-graded from the saved reading of each sheet`
                      : "Every completed report on this answer key will be re-graded from the saved reading of its sheet"}
                    <Tag tone="info">No sheet read again</Tag>
                  </p>
                  {diff ? (
                    <p className="mt-1 text-xs text-fg-muted">
                      Questions added: {questionList(diff.added)}; removed: {questionList(diff.removed)}; changed:{" "}
                      {questionList(diff.changed)}
                      {policyChanged ? "; marking policy changed (every question re-graded)" : ""}
                      {paperCodeChanged ? `; paper code or set: ${paperCodeOf(baseline) || "none"} to ${paperCodeOf(normalized) || "none"}` : ""}
                    </p>
                  ) : null}
                  {diff && !diff.reusable ? (
                    <p className="mt-1 text-xs text-warn-700">
                      Question numbers differ from {versionLabel(selected.version)}: the saved reading of each sheet is
                      matched by question number, so added questions have no answer until the sheet is uploaded again.
                    </p>
                  ) : null}
                  {current?.error ? (
                    <p className="mt-1 text-xs text-fg-muted">Cost estimate unavailable: {current.error}</p>
                  ) : null}
                </>
              )}
            </div>

            {saveError ? <Notice tone="bad">{saveError}</Notice> : null}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
              <button
                type="button"
                onClick={() => {
                  setContent(null);
                  setChangeNote("");
                }}
                disabled={saving || !anyChange}
                className={btnSecondary}
              >
                Discard edits
              </button>
              <button type="button" onClick={() => void save(false)} disabled={!canSave} className={btnSecondary}>
                {saving ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
                Save version only
              </button>
              <button type="button" onClick={() => setConfirmOpen(true)} disabled={!canSave} className={btnPrimary}>
                Save &amp; re-grade reports…
              </button>
            </div>
          </>
        )}
      </div>

      <Dialog
        open={confirmOpen}
        onClose={() => {
          if (!saving) setConfirmOpen(false);
        }}
        eyebrow="Confirm re-grading"
        title={selected ? `Re-grade reports on ${selected.name} ${versionLabel(selected.version)}?` : "Re-grade reports?"}
        description="Each report is re-graded against the new version from the saved reading of its sheet; no sheet is read again."
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => setConfirmOpen(false)} disabled={saving} className={btnSecondary}>
              Cancel
            </button>
            <button type="button" onClick={() => void save(true)} disabled={saving || !canSave} className={btnPrimary}>
              {saving ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
              {students !== null ? `Re-grade ${plural(students, "report")}` : "Re-grade reports"}
            </button>
          </div>
        }
      >
        {est ? (
          <div className="space-y-3 text-sm">
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {[
                ["Students", String(est.students), `${est.live_students} uploaded, ${est.demo_students} sample`],
                ["Grading calls", String(est.evaluation_calls), "one per uploaded sheet"],
                ["Sheets read again", String(est.ocr_calls), "saved reading reused"],
                ["Estimated cost", inr(est.estimated_cost_inr), `${inr(est.estimated_cost_per_student_inr)} per student`],
              ].map(([label, value, hint]) => (
                <div key={label} className="rounded-panel border border-accent-50 bg-kpi px-2.5 py-2 text-center">
                  <dt className="text-xs font-bold text-heading">{label}</dt>
                  <dd className="my-0.5 text-xl font-extrabold tracking-[-0.04em] tabular-nums text-heading">{value}</dd>
                  <dd className="text-xs text-fg-muted">{hint}</dd>
                </div>
              ))}
            </dl>
            {est.basis ? <p className="text-xs text-fg-muted">Basis: {est.basis}</p> : null}
            {est.demo_students > 0 ? (
              <p className="text-xs text-fg-muted">
                Sample sheets are re-graded without a grading call, so they add no cost.
              </p>
            ) : null}
            {est.students === 0 ? (
              <Notice tone="warn">
                No completed report uses this answer key yet - the new version is saved and nothing is re-graded.
              </Notice>
            ) : null}
          </div>
        ) : (
          <div className="space-y-2 text-sm text-fg-muted">
            <p>
              {current?.error
                ? `The cost estimate could not be loaded (${current.error}).`
                : "Loading the number of students and the estimated cost…"}
            </p>
            <p>Every completed report on this answer key will be re-graded; no sheet is read again.</p>
          </div>
        )}
        {saveError ? (
          <Notice tone="bad" className="mt-3">
            {saveError}
          </Notice>
        ) : null}
      </Dialog>
    </section>
  );
}

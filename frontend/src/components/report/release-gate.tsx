"use client";

import { DetailTag } from "./analytics/shared";
import { BadgeCheck, Undo2 } from "lucide-react";
import { useCallback, useState } from "react";
import { Checkbox } from "@/components/ui";
import { useOptionalSession } from "@/components/shell/session-context";
import { errorMessage } from "@/lib/api";
import { getReleaseGate, releaseAsStaff, revokeAsStaff } from "@/lib/gated-api";
import type { ReleaseCheckId, ReleaseInfo, RubricRef } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { Notice, btnAmber, btnPrimary, btnSecondary, inputClass } from "./dialog";
import { fmtIST } from "./format";
import { DetailPanel as FoldSection } from "./analytics/shared";
import { keyIsDraft, rubricLabel } from "./use-rubric";

/** Small header chip: "Provisional" (amber) or "Released" (lime). */
function ReleaseChip({ release, className }: { release: ReleaseInfo; className?: string }) {
  const released = release.status === "RELEASED";
  return (
    <DetailTag tone={released ? "ok" : "warn"}
      title={
        released
          ? `Released by ${release.reviewed_by ?? "faculty"}${release.reviewed_at ? ` on ${fmtIST(release.reviewed_at)}` : ""}`
          : "AI first-pass marks; teacher review pending"
      }
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-medium",
        released ? "bg-ok-50 text-ok-600" : "bg-warn-50 text-warn-700",
        className,
      )}
    >
      {released ? "Released" : "Provisional"}
    </DetailTag>
  );
}

type Step = "idle" | "confirm-release" | "confirm-revoke";

/**
 * Academic release gate (V5 "faculty certification"): marks stay PROVISIONAL until a named
 * reviewer approves them. The signed-in teacher confirms each required check before release.
 */
export function ReleaseGateCard({
  submissionId,
  release,
  rubric,
  isDemo,
  onChange,
}: {
  submissionId: number;
  release: ReleaseInfo;
  rubric: RubricRef;
  isDemo: boolean;
  onChange: (release: ReleaseInfo) => void;
}) {
  const [step, setStep] = useState<Step>("idle");
  const reviewer = useOptionalSession()?.name ?? "";
  const gate = useAsync(useCallback(() => getReleaseGate(submissionId), [submissionId]));
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState(false);
  const [confirmations, setConfirmations] = useState<Set<ReleaseCheckId>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const released = release.status === "RELEASED";

  const reset = () => {
    setStep("idle");
    setChecked(false);
    setConfirmations(new Set());
    setError(null);
    setNote("");
  };

  async function submit(kind: "release" | "revoke") {
    const name = reviewer.trim();
    if (!name) {
      setError("Sign in as institute staff to review this report.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const input = { note: note.trim() || null, confirmations: [...confirmations] };
      const next = kind === "release" ? await releaseAsStaff(submissionId, input) : await revokeAsStaff(submissionId, input);
      onChange({
        status: next?.status === "RELEASED" ? "RELEASED" : "PROVISIONAL",
        reviewed_by: next?.reviewed_by ?? (kind === "release" ? name : null),
        reviewed_at: next?.reviewed_at ?? null,
        note: next?.note ?? null,
      });
      reset();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FoldSection
      id="release-gate"
      title="Review and release"
      description="Marks stay provisional until a named teacher approves them."
      action={<ReleaseChip release={release} />}
      className="print:break-inside-avoid"
    >
      <Notice tone={released ? "ok" : "warn"}>
        <div className="min-w-0">
          {released ? (
            <p className="text-sm text-heading">
              <span className="font-semibold">Released by {release.reviewed_by ?? "faculty"}</span>
              {release.reviewed_at ? ` on ${fmtIST(release.reviewed_at)}` : ""}. Marks against rubric{" "}
              {rubricLabel(rubric)} ({rubric.status}).
              {release.note ? <span className="mt-1 block text-xs">Reviewer note: {release.note}</span> : null}
            </p>
          ) : (
            <p className="text-sm text-heading">
              <span className="font-semibold">Pending.</span>{" "}
              {keyIsDraft(rubric)
                ? "The answer key is still a draft: a teacher must review the marks and the key before release."
                : "A teacher must review the marks before release."}{" "}
              Matching the key is not the same as a teacher check.
              {release.note ? <span className="mt-1 block text-xs">Last note: {release.note}</span> : null}
            </p>
          )}
          {isDemo ? (
            <p className="mt-1 text-xs text-fg-muted">Synthetic demo record: release here only demonstrates the gate.</p>
          ) : null}
        </div>
      </Notice>

      <div className="mt-4 print:hidden">
        {step === "idle" ? (
          released ? (
            <button type="button" className={btnSecondary} onClick={() => setStep("confirm-revoke")}>
              <Undo2 className="size-4" aria-hidden strokeWidth={1.75} />
              Revoke release
            </button>
          ) : (
            <button type="button" className={btnPrimary} onClick={() => setStep("confirm-release")}>
              <BadgeCheck className="size-4" aria-hidden strokeWidth={1.75} />
              Review & approve
            </button>
          )
        ) : (
          <form
            className="space-y-3 rounded-control border border-line p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(step === "confirm-release" ? "release" : "revoke");
            }}
          >
            <p className="text-sm font-semibold text-heading">
              {step === "confirm-release" ? "Release report" : "Revoke the release"}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className="mb-1 block text-xs font-medium text-fg-muted">Reviewer name</span>
                <p className="text-sm text-heading">{reviewer || "Sign in as institute staff"}</p>
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg-muted">Note (optional)</span>
                <input
                  className={inputClass}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={step === "confirm-release" ? "Checked against the key" : "Reason for revoking"}
                  maxLength={500}
                />
              </label>
            </div>
            {step === "confirm-release" ? (
              <div className="divide-y divide-border-soft [&_label]:min-h-11 [&_label]:py-3">
                <Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={busy}
                  label="I have reviewed the question-level marks and evidence against the rubric." />
                {gate.loading && !gate.data ? <p role="status" className="text-sm text-fg-muted">Checking release requirements...</p> : null}
                {gate.data?.checks.filter((check) => check.required).map((check) => (
                  <Checkbox key={check.id} label={check.label} description={check.detail} disabled={busy}
                    checked={confirmations.has(check.id)} onChange={(e) => {
                      const ticked = e.target.checked;
                      setConfirmations((previous) => {
                        const next = new Set(previous);
                        if (ticked) next.add(check.id); else next.delete(check.id);
                        return next;
                      });
                    }} />
                ))}
                {gate.error ? <Notice tone="error">{errorMessage(gate.error)} <button type="button" className={btnSecondary}
                  onClick={() => void gate.reload()}>Retry checks</button></Notice> : null}
              </div>
            ) : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
            <div className="flex flex-wrap gap-2">
              <button
                type="submit"
                className={step === "confirm-release" ? btnPrimary : btnAmber}
                disabled={busy || !reviewer.trim() || (step === "confirm-release" && (!checked || !gate.data ||
                  gate.data.checks.some((check) => check.required && !check.satisfied && !confirmations.has(check.id))))}
              >
                {busy ? "Saving…" : step === "confirm-release" ? "Release report" : "Confirm revoke"}
              </button>
              <button type="button" className={btnSecondary} onClick={reset} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </FoldSection>
  );
}

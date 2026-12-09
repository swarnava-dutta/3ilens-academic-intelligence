"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { getIntakeBatch } from "@/lib/api";
import type { IntakeBatchStatus, Submission } from "@/lib/types";
import { iconBtn } from "@/components/ui";
import { cn } from "@/lib/utils";
import { formatDuration, toUtcIso } from "./format";
import { QUEUE_POLL_MS } from "./use-submissions";

/** Default acceptance target (50 PDFs in 30 min) when /api/health has no batch_target_seconds. */
const DEFAULT_BATCH_TARGET_SECONDS = 1_800;

const ACTIVE = new Set(["PENDING", "PROCESSING"]);

/**
 * Status computed from the queue rows of one intake batch. Used until GET /api/intake-batches/{id}
 * answers.
 */
function localIntakeStatus(
  intakeBatchId: string,
  submissions: Submission[] | null,
  now: number | null,
  targetSeconds: number,
): IntakeBatchStatus | null {
  const rows = (submissions ?? []).filter((s) => s.intake_batch_id === intakeBatchId);
  if (rows.length === 0) return null;
  const count = (status: string) => rows.filter((s) => s.status === status).length;
  const completed = count("COMPLETED");
  const humanReview = count("HUMAN_REVIEW_REQUIRED");
  const failed = count("FAILED");
  const processing = rows.filter((s) => ACTIVE.has(s.status)).length;
  const starts = rows.map((s) => new Date(toUtcIso(s.created_at)).getTime()).filter(Number.isFinite);
  const started = starts.length ? Math.min(...starts) : null;
  let elapsed: number | null = null;
  if (started !== null) {
    if (processing === 0) {
      const ends = rows
        .map((s) => new Date(toUtcIso(s.completed_at ?? s.updated_at)).getTime())
        .filter(Number.isFinite);
      elapsed = ends.length ? Math.max(0, (Math.max(...ends) - started) / 1000) : null;
    } else if (now !== null) {
      elapsed = Math.max(0, (now - started) / 1000);
    }
  }
  const done = rows.length - processing;
  const eta = elapsed !== null && done > 0 && processing > 0 ? (elapsed / done) * processing : null;
  return {
    intake_batch_id: intakeBatchId,
    total: rows.length,
    completed,
    human_review: humanReview,
    failed,
    processing,
    started_at: started !== null ? new Date(started).toISOString() : null,
    elapsed_seconds: elapsed,
    eta_seconds: eta,
    target_seconds: targetSeconds,
  };
}

/**
 * The intake batch to show a banner for: the one started from this page, else the newest
 * submission's intake batch while any of its sheets is still in the pipeline.
 */
export function activeIntakeId(started: string | null, submissions: Submission[] | null): string | null {
  if (started) return started;
  const newest = (submissions ?? []).find((s) => s.intake_batch_id);
  if (!newest?.intake_batch_id) return null;
  const id = newest.intake_batch_id;
  return (submissions ?? []).some((s) => s.intake_batch_id === id && ACTIVE.has(s.status)) ? id : null;
}

/**
 * "This upload: 38 of 50 sheets done, 21 min so far, about 6 min to go (target 30 min)". Polls
 * GET /api/intake-batches/{id}; falls back to counting the queue rows.
 */
export function IntakeBanner({
  intakeBatchId,
  submissions,
  now,
  targetSeconds = DEFAULT_BATCH_TARGET_SECONDS,
  onDismiss,
}: {
  intakeBatchId: string;
  submissions: Submission[] | null;
  /** Client clock of the last queue poll (never Date.now() during render). */
  now: number | null;
  targetSeconds?: number;
  onDismiss: () => void;
}) {
  const [remote, setRemote] = useState<{ id: string; status: IntakeBatchStatus } | null>(null);

  useEffect(() => {
    let cancelled = false;
    let unavailable = false;
    const tick = async () => {
      if (unavailable || document.visibilityState === "hidden") return;
      try {
        const status = await getIntakeBatch(intakeBatchId);
        if (!cancelled) setRemote({ id: intakeBatchId, status });
      } catch {
        // 404 before the first sheet lands: keep counting from the queue rows instead.
        unavailable = true;
      }
    };
    void tick();
    const timer = window.setInterval(() => {
      unavailable = false;
      void tick();
    }, QUEUE_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [intakeBatchId]);

  const local = localIntakeStatus(intakeBatchId, submissions, now, targetSeconds);
  const fromApi = remote && remote.id === intakeBatchId && remote.status.total > 0 ? remote.status : null;
  const status = fromApi ?? local;
  if (!status || status.total === 0) return null;

  const done = status.completed + status.human_review + status.failed;
  const finished = status.processing === 0 && done >= status.total;
  const target = status.target_seconds > 0 ? status.target_seconds : targetSeconds;
  const elapsed = status.elapsed_seconds;
  const withinTarget = elapsed !== null ? elapsed <= target : null;
  const pct = Math.round((done / Math.max(1, status.total)) * 100);
  const shortId = intakeBatchId.slice(0, 4);
  const facts = [
    status.processing > 0 ? `${status.processing} in progress` : null,
    status.human_review > 0 ? `${status.human_review} ${status.human_review === 1 ? "needs" : "need"} your input` : null,
    status.failed > 0 ? `${status.failed} failed (retry below)` : null,
    withinTarget !== null && finished ? `${withinTarget ? "within" : "over"} the ${formatDuration(target)} target for a batch` : null,
  ].filter(Boolean);

  return (
    <div className="rounded-control border-l-[3px] border-l-notice-info bg-primary-soft px-3 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm tabular-nums text-heading">
            <span className="font-semibold text-heading">
              This upload: {status.completed} of {status.total} graded
            </span>
            {finished ? (
              <> in {formatDuration(elapsed)}</>
            ) : (
              <>
                {elapsed !== null ? <>, {formatDuration(elapsed)} so far</> : null}
                {/* Only from this upload's own measured times: once a sheet of it has been graded. */}
                {status.eta_seconds !== null && status.completed > 0 ? (
                  <>, about {formatDuration(status.eta_seconds)} to go</>
                ) : null}
              </>
            )}
          </p>
          {facts.length ? <p className="mt-0.5 text-xs tabular-nums text-fg-muted">{facts.join(", ")}.</p> : null}
          <div
            className="mt-2 h-1.5 w-full overflow-hidden rounded-tag bg-line-soft"
            role="progressbar"
            aria-label="Progress of this upload"
            aria-valuemin={0}
            aria-valuemax={status.total}
            aria-valuenow={done}
          >
            <div
              className={cn("h-full rounded-tag", finished ? "bg-ok-600" : "bg-primary")}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className={cn(iconBtn, "-mt-1")}
          aria-label="Hide the progress of this upload"
          title={`Intake batch ${shortId}${fromApi ? "" : ", counted from the list"}`}
        >
          <X className="size-4" strokeWidth={1.75} aria-hidden />
        </button>
      </div>
    </div>
  );
}

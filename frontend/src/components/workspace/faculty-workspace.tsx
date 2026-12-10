"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Plus, Upload } from "lucide-react";
import { useHealth } from "@/components/app-shell";
import { Button, Panel, Toast, type ToastMessage } from "@/components/ui";
import type { Submission } from "@/lib/types";
import { AiReadinessBanner } from "./ai-readiness-banner";
import { isReadyToRelease, needsTeacher } from "./format";
import { activeIntakeId } from "./intake-banner";
import { PipelineStrip } from "./pipeline-strip";
import { ProcessingQueue, QueueSkeletonCard } from "./processing-queue";
import { ReadQuality, staffReportHref } from "./review-panel";
import { UploadCard } from "./upload-card";
import { useSubmissions } from "./use-submissions";
import { WorkspaceHero } from "./workspace-hero";

const ACTIVE = new Set(["PENDING", "PROCESSING"]);

/** A positive whole number from the URL (?test=12), else null. */
function positiveId(value: string | null): number | null {
  const n = value ? Number(value) : NaN;
  return Number.isInteger(n) && n > 0 ? n : null;
}

/**
 * Sheets that left the pipeline since the last poll (they were waiting or being read, and now have a
 * report, need input or failed): one announcement for screen readers, and an "Open report" toast
 * when one sheet finishes. Nothing is announced for the first list (those finished earlier).
 */
function useFinishedSheets(staff: ReturnType<typeof staffRoutes>, submissions: Submission[] | null) {
  const [seen, setSeen] = useState<{ list: Submission[] | null; statuses: Map<number, string> }>({
    list: null,
    statuses: new Map(),
  });
  const [announcement, setAnnouncement] = useState("");
  const [toast, setToast] = useState<ToastMessage | null>(null);

  if (submissions !== seen.list) {
    const ready: Submission[] = [];
    const held: Submission[] = [];
    const failed: Submission[] = [];
    if (seen.list !== null && submissions) {
      for (const s of submissions) {
        const before = seen.statuses.get(s.id);
        if (!before || !ACTIVE.has(before) || ACTIVE.has(s.status)) continue;
        if (s.status === "COMPLETED") ready.push(s);
        else if (s.status === "HUMAN_REVIEW_REQUIRED") held.push(s);
        else if (s.status === "FAILED") failed.push(s);
      }
    }
    setSeen({ list: submissions, statuses: new Map((submissions ?? []).map((s) => [s.id, s.status])) });
    const parts = [
      ...ready.map((s) => `Report ready for ${s.student_name}.`),
      ...held.map((s) => `The sheet of ${s.student_name} needs your input.`),
      ...failed.map((s) => `The sheet of ${s.student_name} could not be processed.`),
    ];
    if (parts.length) setAnnouncement(parts.join(" "));
    if (ready.length === 1) {
      setToast({
        kind: "success",
        message: `Report ready for ${ready[0].student_name}.`,
        action: { label: "Open report", href: staffReportHref(staff, ready[0].id) },
      });
    } else if (ready.length > 1) {
      setToast({
        kind: "success",
        message: `${ready.length} reports ready.`,
        action: { label: "Show them", href: "#queue-completed" },
      });
    }
  }

  return { announcement, toast, closeToast: () => setToast(null) };
}

/**
 * The Intake page: title, then the upload panel and the queue. When sheets wait for a check or a
 * release on arrival, the queue comes first and the upload panel is one line that opens in place;
 * otherwise (or with ?test=<id>) the upload panel comes first, open. Technical details are folded
 * away at the foot. Reads ?test=<id> (a saved test's key as this intake's key), so it
 * renders inside <Suspense>.
 */
export function FacultyWorkspace() {
  const staff = useStaffRoutes();
  const healthState = useHealth();
  const queue = useSubmissions();
  const { refresh, addOptimistic } = queue;
  const testId = positiveId(useSearchParams().get("test"));
  const [startedIntake, setStartedIntake] = useState<string | null>(null);
  const [dismissedIntakes, setDismissedIntakes] = useState<string[]>([]);
  const health = healthState.health;
  const finished = useFinishedSheets(staff, queue.submissions);
  // Decided once, when the queue first loads, so the panel never folds away mid-upload.
  const [queueFirst, setQueueFirst] = useState<boolean | null>(null);
  const [expanded, setExpanded] = useState(false);
  const focusIntake = useRef(false);
  if (queueFirst === null && queue.submissions) {
    setQueueFirst(queue.submissions.some((s) => needsTeacher(s) || isReadyToRelease(s)));
  }
  const intakeFirst = testId !== null || queueFirst === false;
  const intakeOpen = intakeFirst || expanded;

  // An "#upload" link (the journey steps, the queue's empty state) opens the folded panel.
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash === "#upload") setExpanded(true);
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    if (!intakeOpen || !focusIntake.current) return;
    focusIntake.current = false;
    document.getElementById("upload")?.querySelector<HTMLElement>("button:not(:disabled), input:not(:disabled)")?.focus();
  }, [intakeOpen]);

  // SHA-256 -> first submission with those bytes (the "uploaded before" hint at intake).
  const knownHashes = new Map<string, Submission>();
  for (const s of queue.submissions ?? []) {
    if (s.file_sha256 && !knownHashes.has(s.file_sha256)) knownHashes.set(s.file_sha256, s);
  }

  const candidate = activeIntakeId(startedIntake, queue.submissions);
  const intakeBatchId = candidate && !dismissedIntakes.includes(candidate) ? candidate : null;

  function handleUploaded(submission: Submission) {
    addOptimistic(submission);
    void refresh();
  }

  function handleIntakeStarted(id: string) {
    setStartedIntake(id);
    setDismissedIntakes((prev) => prev.filter((x) => x !== id));
  }

  function dismissIntake() {
    if (!intakeBatchId) return;
    setDismissedIntakes((prev) => [...prev, intakeBatchId]);
    if (startedIntake === intakeBatchId) setStartedIntake(null);
  }

  const intake = intakeOpen ? (
    <UploadCard
      key="intake"
      health={health}
      knownHashes={knownHashes}
      submissions={queue.submissions}
      onUploaded={handleUploaded}
      onIntakeStarted={handleIntakeStarted}
      onQueueChanged={() => void refresh()}
      testId={testId}
    />
  ) : (
    <Panel
      key="intake-folded"
      id="upload"
      title="New answer sheets"
      icon={Upload}
      description="Upload printed or typed answer sheets with their answer key to grade them."
      action={
        <Button
          variant="primary"
          icon={Plus}
          aria-expanded={false}
          onClick={() => {
            focusIntake.current = true;
            setExpanded(true);
          }}
        >
          Add answer sheets
        </Button>
      }
    />
  );
  // The queue reads batch/test/urgency filters from the URL (useSearchParams).
  const review = (
    <Suspense key="queue" fallback={<QueueSkeletonCard />}>
      <ProcessingQueue
        queue={queue}
        intakeBatchId={intakeBatchId}
        onDismissIntake={dismissIntake}
        batchTargetSeconds={health?.batch_target_seconds}
      />
    </Suspense>
  );

  return (
    <div className="min-w-0 space-y-4">
      <WorkspaceHero />
      <AiReadinessBanner {...healthState} />
      {intakeFirst ? [intake, review] : [review, intake]}
      <PipelineStrip
        ocrAdapter={health?.ocr_adapter ?? null}
        voiceModel={health?.voice_enabled ? health.transcription_model || "gpt-transcribe" : null}
        threshold={health?.ocr_confidence_threshold ?? null}
        cacheEnabled={health?.ocr_cache_enabled ?? false}
      >
        <p className="text-sm text-fg-muted">Structured OMR response import is not in this demo; upload scanned answer sheets above.</p>
        <ReadQuality submissions={queue.submissions} />
      </PipelineStrip>
      {/* Each sheet that finishes, needs input or fails, for screen readers (the list updates silently). */}
      <p role="status" className="sr-only">
        {finished.announcement}
      </p>
      <Toast toast={finished.toast} onClose={finished.closeToast} />
    </div>
  );
}

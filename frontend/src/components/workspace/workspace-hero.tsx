import type { ReactNode } from "react";
import { CircleCheck, ClipboardCheck, Files, LoaderCircle, Send } from "lucide-react";
import { BandSkeleton, KpiBand, Notice, PageHeader } from "@/components/ui";
import type { Health, Submission } from "@/lib/types";
import { batchLabel, FALLBACK_BATCH, formatDay, hasAnswersToConfirm, needsTeacher, sheetCount, type QueueFilter } from "./format";
import { REVIEW_PANEL_ID } from "./review-panel";

interface WorkspaceHeroProps {
  health: Health | null;
  counts: Record<QueueFilter, number> | null;
  /** The unfiltered queue: the released count and the date of the last upload. */
  submissions?: Submission[] | null;
  /** The queue could not be loaded: no band (the server notice below says why) instead of a skeleton. */
  error?: string | null;
}

/**
 * Page title and a compact summary of uploaded, processing, held and released sheets. Each figure
 * links to its panel or queue tab; failed sheets stay visible as a notice.
 */
export function WorkspaceHero({ health, counts, submissions = null, error = null }: WorkspaceHeroProps) {
  const batch = batchLabel(health?.batch) ?? FALLBACK_BATCH;

  let summary: ReactNode = error ? null : <BandSkeleton label="Loading the sheet counts" />;
  if (counts) {
    const graded = submissions ? submissions.filter((s) => s.status === "COMPLETED").length : counts.COMPLETED;
    const released = (submissions ?? []).filter((s) => s.status === "COMPLETED" && s.release_status === "RELEASED").length;
    const review = submissions ? submissions.filter(needsTeacher).length : counts.HUMAN_REVIEW_REQUIRED;
    const newest = (submissions ?? [])
      .map((s) => s.created_at)
      .sort()
      .at(-1);
    const lastDay = newest ? formatDay(newest) : null;
    const toConfirm = (submissions ?? []).filter(hasAnswersToConfirm).length;
    summary = (
      <div className="space-y-3">
        <KpiBand
          label="Answer sheet summary"
          intro={{ title: "Intake summary", description: "Validate · Review · Release", note: batch }}
          items={[
            { label: "Received", value: counts.ALL, icon: Files, caption: lastDay ? `Latest · ${lastDay}` : "Add your first sheet", href: "#queue" },
            { label: "Processing", value: counts.PROCESSING, icon: LoaderCircle, caption: "Reading and grading", href: "#queue-processing" },
            { label: "Needs review", value: review, icon: ClipboardCheck, caption: review ? (toConfirm > 0 ? "Answers to confirm" : "Held before grading") : "Nothing needs your input", captionTone: review ? "warn" : "ok", href: review ? `#${REVIEW_PANEL_ID}` : "#queue-review" },
            { label: "Released", value: released, unit: graded ? `/${graded}` : undefined, icon: Send, caption: "Visible to students", captionTone: "ok", href: "#queue-completed" },
          ]}
        />
        {counts.ALL === 0 ? <Notice tone="info">Add the answer key, then the answer sheets.</Notice> : null}
        {counts.FAILED > 0 ? (
          <Notice tone="bad" action={<a href="#queue-failed" className="inline-flex min-h-11 items-center font-semibold underline sm:min-h-0">View Failed</a>}>
            {sheetCount(counts.FAILED)} could not be processed. Retry from the list.
          </Notice>
        ) : null}
        {counts.ALL > 0 && review === 0 && counts.PROCESSING === 0 && counts.FAILED === 0 && toConfirm === 0 ? (
          <p className="flex items-center gap-2 text-xs text-fg-muted"><CircleCheck className="size-4 shrink-0 text-success" aria-hidden />Nothing needs your input.</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Intake & review"
        description="Record offline intake, then validate, review and release each answer sheet."
      />
      {summary}
    </div>
  );
}

"use client";

import { Notice } from "@/components/ui";
import { DetailDisclosure, DetailPanel } from "../analytics/shared";
import { RefreshCcw } from "lucide-react";
import { useState } from "react";
import type { ReleaseInfo, Result } from "@/lib/types";
import { ConsistencyCheckCard, VersionHistoryCard } from "../controls";
import { btnSecondary } from "../dialog";
import { fmtISTDate } from "../format";
import { DetailPanel as FoldSection } from "../analytics/shared";
import { RegradeDialog, VersionSelect } from "../report-header";
import { ReleaseGateCard } from "../release-gate";
import { keyIsDraft, keyOrigin, rubricLabel } from "../use-rubric";

/** The fold's status line: "Not released yet" / "Released by X on date"; the header holds the action. */
export function reviewTeaser(release: ReleaseInfo): string {
  if (release.status === "RELEASED") {
    return `Released by ${release.reviewed_by ?? "faculty"}${release.reviewed_at ? ` on ${fmtISTDate(release.reviewed_at)}` : ""}`;
  }
  return "Not released yet · re-grade and version history are here too";
}

/**
 * F6 "Check & release" (faculty): what "provisional" means, the release gate, re-grading (with
 * the same key or one drafted from the right paper, which also reads chapters), the consistency
 * check (one live AI call) and the version history.
 */
export function ReviewRelease({
  result,
  release,
  archived,
  version,
  onRelease,
  onRegraded,
}: {
  result: Result;
  release: ReleaseInfo;
  archived: boolean;
  version?: number;
  onRelease: (r: ReleaseInfo) => void;
  onRegraded: () => void;
}) {
  const [regrade, setRegrade] = useState(false);
  const draft = keyIsDraft(result.rubric);
  const chapters = result.focus_topics?.level === "chapter";
  return (
    <div className="space-y-4">
      <Notice tone="warn"><DetailDisclosure summary="Marks & answer key">
        <p>
          <span className="font-semibold text-heading">Before release.</span> These marks are checked against the answer key{draft ? ", which was drafted from the uploaded paper and has not been approved by a teacher" : ""}.
          They can change when a teacher checks the hard-to-read answers and the key, then releases the result. Required release checks appear below; an incomplete attempt needs a separate confirmation. Nothing here
          is official NEET scoring.
        </p>
        <p className="text-fg-muted">
          Answer key: {rubricLabel(result.rubric)}, {keyOrigin(result.rubric)}.
        </p>
      </DetailDisclosure></Notice>
      {archived ? null : (
        <ReleaseGateCard
          submissionId={result.submission.id}
          release={release}
          rubric={result.rubric}
          isDemo={result.submission.is_demo}
          onChange={onRelease}
          submission={result.submission}
          questions={result.question_evaluations}
          threshold={result.extraction.threshold}
          onAnswersChanged={onRegraded}
        />
      )}
      {archived ? null : (
        <FoldSection
          id="regrade"
          title="Re-grade Sheet"
          description="Reuses the stored reading of the sheet; no new scan."
          action={
            <button type="button" className={btnSecondary} onClick={() => setRegrade(true)}>
              <RefreshCcw className="size-4" aria-hidden strokeWidth={1.75} />
              Re-grade…
            </button>
          }
        >
          <p className="text-dense text-fg">
            Re-grade with the same key, or with a key from the right question paper and its answer key file.
            {chapters ? "" : " Re-grading from the printed paper also reads each question's NEET chapter, so the focus list can name chapters instead of subjects."}{" "}
            The current result is kept as an archived version.
          </p>
          <RegradeDialog open={regrade} onClose={() => setRegrade(false)} result={result} onQueued={onRegraded} />
        </FoldSection>
      )}
      <ConsistencyCheckCard result={result} />
      <DetailPanel title="Report Versions"><div className="flex flex-wrap items-end gap-3">
        <dl>
          <VersionSelect submissionId={result.submission.id} viewing={version} />
        </dl>
      </div></DetailPanel>
      {result.versions.length ? <VersionHistoryCard result={result} /> : null}
    </div>
  );
}

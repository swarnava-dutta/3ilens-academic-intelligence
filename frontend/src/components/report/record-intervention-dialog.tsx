"use client";

import { LogInterventionDialog, todayIso } from "@/components/cohort/log-intervention-dialog";
import type { Result } from "@/lib/types";

/** Open the shared intervention flow with this report's student and selected chapter. */
export function ReportInterventionDialog({
  open,
  onClose,
  result,
  initialTopic,
  onLogged,
}: {
  open: boolean;
  onClose: () => void;
  result: Result;
  initialTopic?: string | null;
  onLogged: (count: number) => void;
}) {
  if (!open) return null;
  const topic = result.topic_mastery.find((item) => item.topic === initialTopic) ?? result.topic_mastery[0];
  if (!topic) return null;
  const nudge = result.teaching_nudges.find((item) => item.topic === topic.topic && item.text.trim());
  const action = nudge?.text.trim() || result.roi_recommendations.find((item) => item.topic === topic.topic)?.intervention?.teach.trim();
  return (
    <LogInterventionDialog
      target={{
        topic: topic.topic, subject: topic.subject, today: todayIso(),
        taughtBy: result.report_meta.batch.faculty_lead ?? "", action, kind: nudge ? "nudge" : "study_focus",
        students: [{ student_ref: result.submission.student_ref, student_name: result.submission.student_name,
          submission_id: result.submission.id, mastery: topic.mastery }],
      }}
      onClose={onClose}
      onLogged={onLogged}
    />
  );
}

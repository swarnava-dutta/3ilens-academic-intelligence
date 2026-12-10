"use client";

import { LogInterventionDialog, todayIso } from "@/components/cohort/log-intervention-dialog";
import { Notice } from "@/components/ui";
import type { RosterRow, TeachingNudge } from "@/lib/types";

export interface LogTarget {
  row: RosterRow;
  topic?: string | null;
  nudge?: TeachingNudge | null;
}

export function LogActionDialog({ target, onClose, onRecorded }: { target: LogTarget | null; onClose: () => void; onRecorded: (count: number) => void }) {
  if (!target) return null;
  const { row } = target;
  const wanted = target.topic ?? target.nudge?.topic ?? row.nudges.find((nudge) => nudge.topic && nudge.text.trim())?.topic;
  const topic = row.topics.find((item) => item.topic === wanted) ?? row.topics[0];
  if (!row.latest || !topic) return <Notice tone="info">This student needs a graded paper with a chapter breakdown before you can log an intervention. <button type="button" onClick={onClose} className="min-h-11 underline focus-visible:outline-2">Close</button></Notice>;
  const nudge = target.nudge ?? row.nudges.find((item) => item.topic === topic.topic);
  return <LogInterventionDialog target={{ topic: topic.topic, subject: topic.subject, today: todayIso(), taughtBy: row.batch.faculty_lead ?? "", action: nudge?.text.trim() || undefined, kind: nudge ? "nudge" : "study_focus",
    students: [{ student_ref: row.student_ref, student_name: row.student_name, submission_id: row.latest.submission_id, mastery: topic.mastery }] }}
    onClose={onClose} onLogged={onRecorded} />;
}

const APPLIED_BY_KEY = "3ilens.intervention.appliedBy";

/** The last "Applied by" name typed on this device (an intervention form prefills it). */
export function readAppliedBy(): string {
  try {
    return window.localStorage.getItem(APPLIED_BY_KEY) ?? "";
  } catch {
    return "";
  }
}

export function rememberAppliedBy(name: string) {
  try {
    window.localStorage.setItem(APPLIED_BY_KEY, name);
  } catch {
    // Private mode / blocked storage: the name is just not remembered.
  }
}

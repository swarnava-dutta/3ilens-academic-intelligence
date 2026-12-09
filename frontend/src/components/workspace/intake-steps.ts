import type { Step } from "@/components/ui";
import type { RubricSourceState } from "@/components/rubrics/use-rubric-source";
import { sheetCount } from "./format";

const ACTIVE = new Set(["PENDING", "PROCESSING"]);

/**
 * "Answer key, Answer sheets, Grading" for the upload panel's Stepper, from the real state: the
 * key's status, the sheets sent with it (this intake's sheets on the server) and how far they are.
 * A step is done only once it has happened.
 */
export function intakeSteps(rubric: RubricSourceState, waitingSheets: number): Step[] {
  const sheets = rubric.sheets;
  const sent = sheets.length;
  const active = sheets.filter((s) => ACTIVE.has(s.status)).length;
  const held = sheets.filter((s) => s.status === "HUMAN_REVIEW_REQUIRED").length;
  const failed = sheets.filter((s) => s.status === "FAILED").length;
  const ready = sheets.filter((s) => s.status === "COMPLETED").length;

  let key: Step;
  switch (rubric.status) {
    case "ready":
      key = {
        id: "key",
        label: "Answer key",
        state: "done",
        description: rubric.content ? `${rubric.content.questions.length} questions, checked` : "Checked",
      };
      break;
    case "check":
      key = { id: "key", label: "Answer key", state: "current", description: "Drafted: check it, then use it" };
      break;
    case "fix":
      key = {
        id: "key",
        label: "Answer key",
        state: "error",
        description: `${rubric.fixCount} ${rubric.fixCount === 1 ? "entry" : "entries"} to set`,
      };
      break;
    case "drafting":
      key = { id: "key", label: "Answer key", state: "current", description: "Being drafted" };
      break;
    case "source":
      key = rubric.parseError
        ? { id: "key", label: "Answer key", state: "error", description: "Could not be drafted" }
        : { id: "key", label: "Answer key", state: "current", description: "Not drafted yet" };
      break;
    default:
      key = { id: "key", label: "Answer key", state: "current", description: "Add the key or the question paper" };
  }

  const keyDone = key.state === "done";
  const answerSheets: Step =
    sent > 0
      ? { id: "sheets", label: "Answer sheets", state: "done", description: `${sheetCount(sent)} sent` }
      : keyDone
        ? { id: "sheets", label: "Answer sheets", state: "current", description: "Add the students' sheets" }
        : {
            id: "sheets",
            label: "Answer sheets",
            state: "upcoming",
            description: waitingSheets > 0 ? `${sheetCount(waitingSheets)} waiting for the key` : undefined,
          };

  let grading: Step;
  if (sent === 0) grading = { id: "grading", label: "Grading", state: "upcoming" };
  else if (active > 0) {
    grading = { id: "grading", label: "Grading", state: "current", description: `${ready} of ${sent} graded` };
  } else if (held + failed > 0) {
    grading = {
      id: "grading",
      label: "Grading",
      state: "error",
      description: [held ? `${held} ${held === 1 ? "needs" : "need"} your input` : null, failed ? `${failed} failed` : null]
        .filter(Boolean)
        .join(", "),
    };
  } else {
    grading = {
      id: "grading",
      label: "Grading",
      state: "done",
      description: `${ready} ${ready === 1 ? "report" : "reports"} ready`,
    };
  }

  return [key, answerSheets, grading];
}

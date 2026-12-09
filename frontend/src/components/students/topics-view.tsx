"use client";

import { ChevronDown, HandHeart, Loader2, Users } from "lucide-react";
import { Fragment, useEffect, useId, useState } from "react";
import { Modal, Notice, inputClass } from "@/components/report/dialog";
import { Panel } from "@/components/ui/panel";
import { EmptyState } from "@/components/ui/states";
import { btn, focusRing, label as labelClass, nameLink, th, tr } from "@/components/ui/styles";
import { createIntervention, errorCode, errorMessage, getInterventions } from "@/lib/api";
import { plural } from "@/lib/format";
import type { InterventionRecord, RosterRow, RosterTopic, RosterTopicStudent } from "@/lib/types";
import { cn } from "@/lib/utils";
import { OutcomeChip } from "./bits";
import { fmtDay, fmtMarks, marksWord, pct0, rowKey, todayIst, WEAK_MASTERY } from "./format";
import { appliedAtFor, INTERVENTION_ERRORS, readAppliedBy, rememberAppliedBy } from "./log-action-dialog";
import { InterventionWorkload } from "./intervention-workload";
import { gapOrder, questionsPerTopic } from "./roster-logic";
import { MeanBar } from "./shared-gaps";

const TH = th;
const TD = "px-3 py-2.5 align-top text-dense text-fg";
const SHOWN = 5;

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLocaleLowerCase();
const studentKey = (s: { student_ref: string; is_demo: boolean }) => rowKey(s);

type Records = { key: string; data: InterventionRecord[] } | { key: string; error: string };

function TopicStudents({
  topic,
  records,
  rowsByKey,
  onOpen,
}: {
  topic: RosterTopic;
  records: Records | null;
  rowsByKey: Map<string, RosterRow>;
  onOpen: (row: RosterRow, opener: HTMLElement) => void;
}) {
  const [allStudentsFor, setAllStudentsFor] = useState<string | null>(null);
  const showAll = allStudentsFor === topic.topic;
  const shown = showAll ? topic.students_below : topic.students_below.slice(0, SHOWN);
  const lastAction = (s: RosterTopicStudent): InterventionRecord | null => {
    if (!records || "error" in records) return null;
    return (
      records.data.find(
        (r) => r.student_ref === s.student_ref && r.is_demo === s.is_demo && norm(r.topic) === norm(topic.topic),
      ) ?? null
    );
  };
  if (topic.students_below.length === 0) {
    return <p className="text-sm text-fg-muted">Nobody is below {WEAK_MASTERY}% in {topic.topic}.</p>;
  }
  return (
    <div>
    <ul className="border-y border-border-soft">
      {shown.map((s) => {
        const row = rowsByKey.get(studentKey(s));
        const last = lastAction(s);
        return (
          <li
            key={studentKey(s)}
            className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b border-border-soft py-1.5 text-dense last:border-b-0"
          >
            {row ? (
              <button type="button" onClick={(e) => onOpen(row, e.currentTarget)} className={cn(nameLink, "min-w-0 truncate text-left")}>
                {s.student_name}
              </button>
            ) : (
              <span className="min-w-0 truncate font-medium text-fg">{s.student_name}</span>
            )}
            <span className="tabular-nums text-fg">{pct0(s.mastery)}</span>
            <span className="ml-auto flex items-center gap-2 text-xs text-fg-muted">
              {records === null ? (
                "Loading actions"
              ) : "error" in records ? (
                "Actions unavailable"
              ) : last ? (
                <>
                  {fmtDay(last.applied_at)}
                  <OutcomeChip status={last.outcome_status} change={last.outcome?.mastery_change ?? null} />
                </>
              ) : (
                "No action on this chapter"
              )}
            </span>
          </li>
        );
      })}
    </ul>
    {topic.students_below.length > SHOWN ? <button type="button" className={cn(btn.quiet, "mt-1")} aria-expanded={showAll} onClick={() => setAllStudentsFor(showAll ? null : topic.topic)}>{showAll ? `Show first ${SHOWN}` : `View all ${topic.students_below.length} students`}</button> : null}
    </div>
  );
}

/** Topics in scope, most students below 60% first; each row expands to its students. */
export function TopicsView({
  topics,
  rows,
  batchId,
  refreshKey,
  onOpen,
  onLogged,
}: {
  topics: RosterTopic[];
  rows: RosterRow[];
  batchId: number | null;
  refreshKey: number;
  onOpen: (row: RosterRow, opener: HTMLElement) => void;
  onLogged: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [classTopic, setClassTopic] = useState<RosterTopic | null>(null);
  const [allTopicsFor, setAllTopicsFor] = useState<string | null>(null);
  const recordsKey = `${batchId ?? "all"}#${refreshKey}`;
  const [records, setRecords] = useState<Records | null>(null);

  useEffect(() => {
    let cancelled = false;
    getInterventions({ batch_id: batchId })
      .then((data) => !cancelled && setRecords({ key: recordsKey, data: Array.isArray(data) ? data : [] }))
      .catch((err) => !cancelled && setRecords({ key: recordsKey, error: errorMessage(err) }));
    return () => {
      cancelled = true;
    };
  }, [batchId, recordsKey]);

  const current = records?.key === recordsKey ? records : null;
  const rowsByKey = new Map(rows.map((r) => [rowKey(r), r]));
  // Chapters first (the Shared weak chapters order); whole-subject rows from papers without chapter
  // tags go in their own group at the end.
  const order = gapOrder(questionsPerTopic(rows));
  const sorted = [...topics].sort((a, b) => Number(a.subject_level) - Number(b.subject_level) || order(a, b));
  const needAction = topics.filter((topic) => !topic.subject_level && topic.below_60 > 0).length;
  const topicKey = `${batchId ?? "all"}|${sorted.map((topic) => topic.topic).join("|")}`;
  const showAll = allTopicsFor === topicKey;
  const shown = showAll ? sorted : sorted.slice(0, SHOWN);
  const firstSubject = shown.findIndex((t) => t.subject_level);
  const SUBJECT_GROUP = "Whole-subject scores: these papers had no chapter tags";
  const cols = 5;
  const workload = <InterventionWorkload key={recordsKey} records={current && "data" in current ? current.data : null} error={current && "error" in current ? current.error : undefined} />;

  if (sorted.length === 0) {
    return <div className="space-y-3"><Panel icon={HandHeart} title="Recommended faculty action list"><EmptyState title="No chapter breakdown yet." body="Chapters appear once a paper in this batch and test is graded." /></Panel>{workload}</div>;
  }

  const toggle = (topic: string) => setOpen((v) => (v === topic ? null : topic));
  const classButton = (t: RosterTopic) =>
    t.below_60 > 0 ? (
      <button
        type="button"
        onClick={() => setClassTopic(t)}
        className={cn(btn.primary, "h-8 px-3 whitespace-nowrap text-xs min-[701px]:h-8 max-[700px]:h-11!")}
        aria-label={`Create intervention for the ${t.below_60} students below 60% on ${t.topic}`}
      >
        <Users className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
        Create intervention
      </button>
    ) : t.actions_logged > 0 ? (
      <span className="whitespace-nowrap text-dense tabular-nums">Logged {t.actions_logged}<span className="block text-xs text-fg-muted">{t.actions_improved} improved</span></span>
    ) : <span className="text-fg-muted">—</span>;

  return (
    <div className="space-y-3">
    <Panel
      icon={HandHeart}
      title="Recommended faculty action list"
      description={`${needAction} of ${sorted.length} topics need action · most students below ${WEAK_MASTERY}% first`}
      flush
    >
      {/* Tablet and desktop: a table; each row expands to the students below 60%. */}
      <div className="hidden overflow-x-auto min-[701px]:block print:block">
        <table className="w-full min-w-[700px] table-fixed border-collapse">
          <caption className="sr-only">Chapters by how many students are below {WEAK_MASTERY}% on their latest paper</caption>
          <thead>
            <tr>
              <th scope="col" className={TH}>
                Topic
              </th>
              <th scope="col" className={cn(TH, "w-28 text-right")}>
                Below {WEAK_MASTERY}%
              </th>
              <th scope="col" className={cn(TH, "w-40 text-right")}>
                Accuracy
              </th>
              <th scope="col" className={cn(TH, "w-24 text-right")}>
                Evidence n
              </th>
              <th scope="col" className={cn(TH, "w-44")}>
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((t, i) => {
              const expandable = t.students_below.length > 0 || t.actions_logged > 0 || t.marks_lost > 0;
              const expanded = expandable && open === t.topic;
              return (
                <Fragment key={t.topic}>
                  {i === firstSubject ? (
                    <tr className="border-b border-border-soft bg-sunken">
                      <th scope="colgroup" colSpan={cols} className="px-3 py-1.5 text-left text-xs font-medium text-fg-muted">
                        {SUBJECT_GROUP}
                      </th>
                    </tr>
                  ) : null}
                  <tr className={cn(tr, expanded && "border-b-0 bg-canvas")}>
                    <th scope="row" className={cn(TD, "text-left font-normal")}>
                      {expandable ? (
                        <button
                          type="button"
                          aria-expanded={expanded}
                          onClick={() => toggle(t.topic)}
                          className={cn(
                            "flex min-w-0 max-w-full items-start gap-1.5 rounded-tag text-left font-medium text-heading underline-offset-2 hover:underline",
                            focusRing,
                          )}
                        >
                          <ChevronDown
                            className={cn(
                              "size-4 shrink-0 text-fg-muted transition-transform duration-150 motion-reduce:transition-none",
                              !expanded && "-rotate-90",
                            )}
                            strokeWidth={1.75}
                            aria-hidden
                          />
                          <span className="line-clamp-2 min-w-0 break-words" title={t.topic}>{t.topic}</span>
                        </button>
                      ) : (
                        <span className="flex max-w-full items-center gap-1.5 pl-5 font-medium text-fg">
                          <span className="line-clamp-2 min-w-0 break-words" title={t.topic}>{t.topic}</span>
                        </span>
                      )}
                      <p className="pl-5 text-xs text-fg-muted">{t.subject || "—"}</p>
                    </th>
                    <td className={cn(TD, "text-right whitespace-nowrap tabular-nums")}>
                      {t.tested ? `${t.below_60} of ${t.tested}` : <span className="text-fg-muted">Not tested</span>}
                    </td>
                    <td className={TD}>
                      <MeanBar value={t.mean_mastery} subject={t.subject} />
                    </td>
                    <td className={cn(TD, "text-right tabular-nums")}>{t.tested}</td>
                    <td className={TD}>{classButton(t)}</td>
                  </tr>
                  {expanded ? (
                    <tr className="border-b border-border-soft bg-canvas">
                      <td colSpan={cols} className="px-3 pb-3">
                        <div className="space-y-2 md:pl-5">
                          <p className="flex flex-wrap gap-x-2 gap-y-1 text-xs tabular-nums text-fg-muted">
                            <span className="whitespace-nowrap">Evidence n={t.tested}</span>
                            <span className="whitespace-nowrap">· {plural(t.actions_logged, "action")} logged</span>
                            <span className="whitespace-nowrap">· {t.actions_improved} improved</span>
                            <span className="whitespace-nowrap" title="Marks lost are penalties for wrong answers on negatively marked multiple-choice questions.">· Marks lost: {t.marks_lost > 0 ? fmtMarks(t.marks_lost) : "—"}</span>
                          </p>
                          <TopicStudents topic={t} records={current} rowsByKey={rowsByKey} onOpen={onOpen} />
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Phones: one stacked list. */}
      <ul className="min-[701px]:hidden print:hidden" aria-label="Topics">
        {shown.map((t, i) => {
          const expandable = t.students_below.length > 0 || t.actions_logged > 0 || t.marks_lost > 0;
          const expanded = expandable && open === t.topic;
          return (
            <Fragment key={t.topic}>
            {i === firstSubject ? (
              <li className="border-b border-border-soft bg-sunken px-4 py-1.5 text-xs font-medium text-fg-muted">{SUBJECT_GROUP}</li>
            ) : null}
            <li className="border-b border-border-soft last:border-b-0">
              <button
                type="button"
                aria-expanded={expandable ? expanded : undefined}
                disabled={!expandable}
                onClick={() => toggle(t.topic)}
                className="block w-full px-4 py-3 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus disabled:cursor-default"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="line-clamp-2 break-words text-sm font-medium text-heading" title={t.topic}>{t.topic}</span>
                    <span className="block text-xs text-fg-muted">{t.subject}</span>
                  </span>
                  {expandable ? (
                    <ChevronDown
                      className={cn(
                        "mt-0.5 size-4 shrink-0 text-fg-muted transition-transform duration-150 motion-reduce:transition-none",
                        expanded && "rotate-180",
                      )}
                      strokeWidth={1.75}
                      aria-hidden
                    />
                  ) : null}
                </span>
                <span className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-dense tabular-nums text-fg">
                  <span className="whitespace-nowrap">{t.tested ? `${t.below_60} of ${t.tested} below ${WEAK_MASTERY}%` : "Not tested"}</span>
                  <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                    <span className="text-xs text-fg-muted">Accuracy</span>
                    <MeanBar value={t.mean_mastery} subject={t.subject} always />
                  </span>
                </span>
                <span className="mt-1 block text-xs tabular-nums text-fg-muted">
                  Evidence n={t.tested}
                </span>
              </button>
              <div className="px-4 pb-3">{classButton(t)}</div>
              {expanded ? (
                <div className="space-y-2 border-t border-border-soft bg-canvas px-4 py-3">
                  <p className="text-xs tabular-nums text-fg-muted">{plural(t.actions_logged, "action")} logged · {t.actions_improved} improved</p>
                  <p className="text-xs tabular-nums text-fg-muted" title="Marks lost are penalties for wrong answers on negatively marked multiple-choice questions.">{t.marks_lost > 0 ? `${marksWord(t.marks_lost)} lost to wrong answers` : "No marks lost to wrong answers"}</p>
                  <TopicStudents topic={t} records={current} rowsByKey={rowsByKey} onOpen={onOpen} />
                </div>
              ) : null}
            </li>
            </Fragment>
          );
        })}
      </ul>
      {sorted.length > SHOWN ? <div className="border-t border-border-soft px-3 py-2.5"><button type="button" className={cn(btn.secondary, "h-11 whitespace-nowrap sm:h-11")} aria-expanded={showAll} onClick={() => setAllTopicsFor(showAll ? null : topicKey)}>{showAll ? `Show first ${SHOWN}` : `View all ${sorted.length} topics`}</button></div> : null}

      <ClassActionDialog
        topic={classTopic}
        rowsByKey={rowsByKey}
        onClose={() => setClassTopic(null)}
        onDone={onLogged}
      />
    </Panel>
    {workload}
    </div>
  );
}

type Progress = { done: number; total: number; failed: { name: string; message: string }[]; finished: boolean };

/** One action for every student below 60% in a topic: one record each, against their latest paper. */
function ClassActionDialog({
  topic,
  rowsByKey,
  onClose,
  onDone,
}: {
  topic: RosterTopic | null;
  rowsByKey: Map<string, RosterRow>;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Modal
      open={topic !== null}
      onClose={onClose}
      title={topic ? `Create faculty intervention · ${topic.topic}` : "Create faculty intervention"}
      description={topic ? `${topic.below_60} students below ${WEAK_MASTERY}% on their latest paper` : undefined}
      size="lg"
    >
      {topic ? <ClassActionForm key={topic.topic} topic={topic} rowsByKey={rowsByKey} onClose={onClose} onDone={onDone} /> : null}
    </Modal>
  );
}

function ClassActionForm({
  topic,
  rowsByKey,
  onClose,
  onDone,
}: {
  topic: RosterTopic;
  rowsByKey: Map<string, RosterRow>;
  onClose: () => void;
  onDone: () => void;
}) {
  const ids = useId();
  const [action, setAction] = useState(`10-minute re-teach of ${topic.topic} and 5 unseen questions, checked in class`);
  const [appliedBy, setAppliedBy] = useState(readAppliedBy);
  const [appliedAt, setAppliedAt] = useState(todayIst);
  const [hours, setHours] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const targets = topic.students_below
    .map((s) => ({ s, row: rowsByKey.get(rowKey(s)) }))
    .filter((t): t is { s: RosterTopicStudent; row: RosterRow } => !!t.row?.latest);
  const busy = progress !== null && !progress.finished;

  async function submit() {
    if (!action.trim()) return setError("Describe the action.");
    if (!appliedBy.trim()) return setError("Enter who applied it.");
    const h = Number(hours);
    if (hours.trim() && (!Number.isFinite(h) || h <= 0 || h > 100)) return setError("Hours must be more than 0 and at most 100.");
    if (appliedAt && appliedAt > todayIst()) return setError("The date cannot be in the future.");
    setError(null);
    rememberAppliedBy(appliedBy.trim());
    const failed: Progress["failed"] = [];
    setProgress({ done: 0, total: targets.length, failed, finished: false });
    for (let i = 0; i < targets.length; i++) {
      const { s, row } = targets[i];
      try {
        if (!row.latest) throw new Error("No graded paper.");
        await createIntervention({
          submission_id: row.latest.submission_id,
          topic: topic.topic,
          kind: "class_intervention",
          action: action.trim(),
          source: "faculty",
          applied_by: appliedBy.trim(),
          applied_at: appliedAtFor(appliedAt, row.latest.date),
          hours: hours.trim() ? Number(hours) : null,
          compliance: null,
          note: null,
        });
      } catch (err) {
        const code = errorCode(err);
        failed.push({ name: s.student_name, message: (code && INTERVENTION_ERRORS[code]) || errorMessage(err) });
      }
      setProgress({ done: i + 1, total: targets.length, failed: [...failed], finished: i + 1 === targets.length });
    }
    if (targets.length === 0) setProgress({ done: 0, total: 0, failed, finished: true });
    onDone();
  }

  if (progress?.finished) {
    const ok = progress.total - progress.failed.length;
    return (
      <div className="space-y-3">
        <Notice tone={progress.failed.length ? "warn" : "ok"}>
          Logged for {ok} of {progress.total} students.
          {progress.failed.length ? ` ${progress.failed.length} could not be logged:` : ""}
        </Notice>
        {progress.failed.length ? (
          <ul className="list-disc space-y-0.5 pl-5 text-dense text-fg">
            {progress.failed.map((f) => (
              <li key={f.name}>
                {f.name}: {f.message}
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex justify-end">
          <button type="button" className={btn.primary} onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="text-dense text-fg-muted">
        One record per student ({targets.length}), each against that student&apos;s latest paper, so the outcome is
        measured on their next paper that covers {topic.topic}:{" "}
        {targets.map((t) => t.s.student_name).join(", ")}.
      </p>
      <div className="space-y-1">
        <label htmlFor={`${ids}-action`} className={labelClass}>
          Action
        </label>
        <textarea
          id={`${ids}-action`}
          className={inputClass}
          rows={3}
          maxLength={1000}
          value={action}
          onChange={(e) => setAction(e.target.value)}
        />
      </div>
      <div className="grid gap-3 min-[701px]:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor={`${ids}-by`} className={labelClass}>
            Applied by
          </label>
          <input
            id={`${ids}-by`}
            className={inputClass}
            maxLength={120}
            value={appliedBy}
            onChange={(e) => setAppliedBy(e.target.value)}
            placeholder="e.g. Ms. K. Menon"
            autoComplete="off"
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${ids}-at`} className={labelClass}>
            Date
          </label>
          <input
            id={`${ids}-at`}
            type="date"
            className={inputClass}
            max={todayIst()}
            value={appliedAt}
            onChange={(e) => setAppliedAt(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <label htmlFor={`${ids}-hours`} className={labelClass}>
            Hours (optional)
          </label>
          <input
            id={`${ids}-hours`}
            type="number"
            min={0.5}
            max={100}
            step={0.5}
            className={inputClass}
            value={hours}
            onChange={(e) => setHours(e.target.value)}
          />
        </div>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {busy && progress ? (
        <p className="flex items-center gap-2 text-sm text-fg-muted" role="status">
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden />
          Logging {progress.done} of {progress.total}…
        </p>
      ) : null}
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={btn.secondary} onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className={btn.primary} disabled={busy || targets.length === 0}>
          Log for {plural(targets.length, "student")}
        </button>
      </div>
    </form>
  );
}

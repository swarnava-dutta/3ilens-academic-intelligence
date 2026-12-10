import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(relative, mocks = {}) {
  const path = new URL(relative, import.meta.url);
  const source = ts.transpileModule(readFileSync(path, "utf8"), {
    fileName: path.pathname,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const loaded = { exports: {} };
  vm.runInNewContext(source, { module: loaded, exports: loaded.exports, require: (name) => mocks[name] ?? {}, URLSearchParams, Map, Set, requestAnimationFrame: (callback) => callback() });
  return loaded.exports;
}

const { readCohortParams, patchQuery } = load("./url.ts", {
  "@/components/shared/urgency-badge": { URGENCIES: ["at_risk", "needs_attention", "on_track"] },
});

test("faculty default preserves explicit batch and All batches selections", () => {
  assert.equal(readCohortParams(new URLSearchParams(), 7).batchId, 7);
  assert.equal(readCohortParams(new URLSearchParams("batch_id=11"), 7).batchId, 11);
  assert.equal(readCohortParams(new URLSearchParams("batch_id=all"), 7).batchId, null);
  assert.equal(readCohortParams(new URLSearchParams()).batchId, null);
  const all = new URLSearchParams(patchQuery("batch_id=7&tab=progress", { batch_id: null }, 7));
  assert.equal(all.get("batch_id"), "all");
  assert.equal(all.get("tab"), "progress");
  assert.equal(readCohortParams(all, 7).batchId, null);
  assert.equal(new URLSearchParams(patchQuery("", { tab: "students" }, 7)).get("batch_id"), "7");
});

const input = { topic: "Genetics", kind: "class_intervention", action: "Five unseen questions", source: "faculty", applied_by: "Teacher", applied_at: null, hours: null, compliance: null, note: "Check crosses", due_date: "2026-12-17" };
const students = [
  { submission_id: 21, student_ref: "A", student_name: "Student A", mastery: 40 },
  { submission_id: 22, student_ref: "B", student_name: "Student B", mastery: 35 },
];

test("retry preserves saved interventions and retries only unfinished student actions", async () => {
  const interventions = [];
  const actions = [];
  let failed = false;
  const { saveInterventionTargets } = load("./log-intervention-dialog.tsx", {
    "@/lib/api": { createIntervention: async (payload) => { interventions.push(payload); return { ...payload, id: interventions.length }; }, errorMessage: (error) => error.message },
    "@/lib/actions-api": { createPlanAction: async (key, payload) => { actions.push({ key, ...payload }); if (key === "B" && !failed) { failed = true; throw new Error("Try again"); } return { id: actions.length }; } },
  });
  const first = await saveInterventionTargets(students, input, "Biology", "practice", { records: new Map(), completed: new Set() });
  assert.equal(first.records.size, 2);
  assert.deepEqual([...first.completed], [21]);
  assert.match(first.failures[0].message, /Intervention saved; pending action failed/);
  const retry = await saveInterventionTargets(students, input, "Biology", "practice", first);
  assert.equal(interventions.length, 2);
  assert.equal(retry.completed.size, 2);
  assert.equal(retry.failures.length, 0);
  assert.deepEqual(actions.map((action) => action.key), ["A", "B", "B"]);
  assert.ok(interventions.every((record) => record.due_date === input.due_date));
  assert.ok(actions.every((action) => action.status === "pending" && action.due_date === input.due_date && action.kind === "practice" && action.chapter === "Genetics" && action.subject === "Biology"));
});

test("failed intervention does not create its plan action or block the next student", async () => {
  const actions = [];
  const { saveInterventionTargets } = load("./log-intervention-dialog.tsx", {
    "@/lib/api": { createIntervention: async (payload) => { if (payload.submission_id === 21) throw new Error("Cannot save"); return { id: 2 }; }, errorMessage: (error) => error.message },
    "@/lib/actions-api": { createPlanAction: async (key, action) => { actions.push({ key, ...action }); return { id: 2 }; } },
  });
  const result = await saveInterventionTargets(students, input, "Biology", "reassess", { records: new Map(), completed: new Set() });
  assert.equal(result.failures.length, 1);
  assert.deepEqual([...result.completed], [22]);
  assert.deepEqual(actions.map((action) => [action.key, action.kind]), [["B", "reassess"]]);
});

test("long notes retain the intervention detail and fit the student action API limits", async () => {
  let intervention;
  let action;
  const { saveInterventionTargets } = load("./log-intervention-dialog.tsx", {
    "@/lib/api": { createIntervention: async (payload) => { intervention = payload; return { id: 1 }; }, errorMessage: (error) => error.message },
    "@/lib/actions-api": { createPlanAction: async (key, payload) => { action = payload; return { id: 1 }; } },
  });
  const result = await saveInterventionTargets(students.slice(0, 1), { ...input, action: "a".repeat(1000), note: "n".repeat(1000) }, "Biology", "practice", { records: new Map(), completed: new Set() });
  assert.equal(result.completed.size, 1);
  assert.equal(intervention.action.length, 1000);
  assert.equal(intervention.note.length, 1000);
  assert.equal(action.title.length, 300);
  assert.equal(action.reason.length, 300);
});

test("Today counts distinguish held answers, ready reports and released reports in the selected batch", () => {
  const { needsTeacher, isReadyToRelease } = load("../workspace/format.ts");
  const { facultyToday } = load("./today-row.tsx", { "@/components/workspace/format": { needsTeacher, isReadyToRelease } });
  const sheets = [
    { batch_id: 7, status: "HUMAN_REVIEW_REQUIRED" },
    { batch_id: 7, status: "COMPLETED", release_status: "PROVISIONAL", low_confidence_answers: 2 },
    { batch_id: 7, status: "COMPLETED", release_status: "PROVISIONAL", low_confidence_answers: 0 },
    { batch_id: 7, status: "COMPLETED", release_status: "RELEASED", low_confidence_answers: 2 },
    { batch_id: 8, status: "HUMAN_REVIEW_REQUIRED" },
  ];
  const tests = [
    { id: 1, origin: "staff", status: "draft", assignments: [] },
    { id: 2, origin: "student", status: "draft", assignments: [] },
    { id: 3, origin: "staff", status: "approved", assignments: [
      { id: 30, batch_id: 7, due_date: "2026-12-10", eligible: 2, submitted: 2 },
      { id: 31, batch_id: 8, due_date: "2026-12-11", eligible: 3, submitted: 0 },
      { id: 32, batch_id: 7, due_date: "2026-12-17", eligible: 3, submitted: 1 },
    ] },
  ];
  const today = facultyToday(tests, sheets, 7);
  assert.equal(today.drafts, 1);
  assert.equal(today.checks, 2);
  assert.equal(today.ready, 1);
  assert.equal(today.due.length, 1);
  assert.equal(today.due[0].assignment.id, 32);
});

test("workload sorts deadlines first and closed interventions last", () => {
  const { orderInterventions } = load("../students/intervention-workload.tsx");
  const records = [
    { id: 1, status: "closed", due_date: "2026-12-01", applied_at: "2026-12-01" },
    { id: 2, status: null, due_date: null, applied_at: "2026-12-10" },
    { id: 3, status: "assigned", due_date: "2026-12-12", applied_at: "2026-12-10" },
    { id: 4, status: "revised", due_date: "2026-12-11", applied_at: "2026-12-09" },
  ];
  assert.deepEqual(Array.from(orderInterventions(records), (record) => record.id), [4, 3, 2, 1]);
  assert.equal(records[0].id, 1);
});

test("closing requires a decision note and submits the trimmed decision", async () => {
  const values = [];
  let cursor = 0;
  const requests = [];
  const element = (type, props) => ({ type, props });
  const { ReviewIntervention } = load("../students/intervention-workload.tsx", {
    react: { useState(initial) { const at = cursor++; if (!(at in values)) values[at] = typeof initial === "function" ? initial() : initial; return [values[at], (value) => { values[at] = value; }]; }, useRef: () => ({ current: null }) },
    "react/jsx-runtime": { jsx: element, jsxs: element },
    "@/lib/utils": { cn: () => "" },
    "@/components/ui/styles": { btn: {} },
    "@/lib/org-api": { updateIntervention: async (id, patch) => { requests.push({ id, ...patch }); return { id, ...patch }; } },
  });
  const render = () => { cursor = 0; return ReviewIntervention({ record: { id: 9, status: "closed", due_date: "2026-12-17", decision_note: null }, onClose() {}, onSaved() {} }); };
  render().props.children.props.onSubmit({ preventDefault() {} });
  assert.equal(requests.length, 0);
  assert.match(values[4], /decision note/);
  values[2] = "  Improved on retest  ";
  render().props.children.props.onSubmit({ preventDefault() {} });
  await Promise.resolve();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].status, "closed");
  assert.equal(requests[0].decision_note, "Improved on retest");
});

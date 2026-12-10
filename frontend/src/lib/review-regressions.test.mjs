import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import React from "react";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const plain = (value) => JSON.parse(JSON.stringify(value));
const session = { role: "student", name: "Session Student", studentKey: "SESSION-1", batchId: 7, demo: false };
const identityHeaders = (who) => ({ "X-3iLens-Student-Key": who.studentKey, "X-3iLens-Student-Batch": String(who.batchId) });

function loader(mocks = {}, globals = {}) {
  const cache = new Map();
  const context = vm.createContext({ Response, Request, FormData, File, URL, URLSearchParams, Date, crypto, performance,
    setTimeout, clearTimeout, setInterval, clearInterval, console, process, ...globals });
  function load(file) {
    const path = resolve(root, file);
    if (cache.has(path)) return cache.get(path).exports;
    const loadedModule = { exports: {} };
    cache.set(path, loadedModule);
    const source = ts.transpileModule(readFileSync(path, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
      fileName: path,
    }).outputText;
    function localRequire(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name];
      if (name === "@/components/shell/staff-area") return { useStaffRoutes: () => load("lib/staff-routes.ts").staffRoutes("/faculty") };
      if (name === "server-only") return {};
      if (!name.startsWith(".") && !name.startsWith("@/")) return require(name);
      const base = name.startsWith("@/") ? resolve(root, name.slice(2)) : resolve(dirname(path), name);
      const candidate = [base, `${base}.ts`, `${base}.tsx`, resolve(base, "index.ts"), resolve(base, "index.tsx")]
        .find((item) => existsSync(item) && /\.(ts|tsx|mjs)$/.test(item));
      assert.ok(candidate, `Cannot resolve ${name} from ${file}`);
      return load(candidate);
    }
    new vm.Script(`(function(require,module,exports){${source}\n})`, { filename: path }).runInContext(context)(localRequire, loadedModule, loadedModule.exports);
    return loadedModule.exports;
  }
  return load;
}

function hooks() {
  const values = [];
  const effects = [];
  let cursor = 0;
  const next = (initial) => {
    const at = cursor++;
    if (!(at in values)) values[at] = typeof initial === "function" ? initial() : initial;
    return at;
  };
  return {
    react: { ...React,
      useState(initial) { const at = next(initial); return [values[at], (value) => { values[at] = typeof value === "function" ? value(values[at]) : value; }]; },
      useRef(initial) { return values[next(() => ({ current: initial }))]; },
      useEffect(effect) { effects.push(effect); },
      useCallback(callback) { return callback; }, useMemo(factory) { return factory(); }, useId() { return "test-id"; },
      useSyncExternalStore(_subscribe, _snapshot, serverSnapshot) { return serverSnapshot(); },
    },
    run(callback) { cursor = 0; effects.length = 0; return callback(); },
    effects,
  };
}

const ui = new Proxy({ useToast: () => ({ toast() {} }) }, { get: (target, name) => target[name] ?? name });
const idle = (data = null, error = null, loading = false) => ({ data, error, loading, reload: async () => {}, setData() {} });
function nodes(tree, predicate) {
  const out = [];
  function visit(value) {
    if (Array.isArray(value)) return value.forEach(visit);
    if (!value || typeof value !== "object" || !value.props) return;
    if (predicate(value)) out.push(value);
    visit(value.props.children);
  }
  visit(tree);
  return out;
}
const propsOf = (tree, type) => nodes(tree, (node) => node.type === type).map((node) => node.props);
const textOf = (tree) => {
  if (Array.isArray(tree)) return tree.map(textOf).join(" ");
  if (tree === null || tree === undefined || typeof tree === "boolean") return "";
  if (typeof tree !== "object") return String(tree);
  return textOf(tree.props?.children);
};
function routeLoader(fetch, who = session) {
  const guard = {
    apiSession: async () => who,
    apiError: (status, detail, code) => Response.json({ detail, code }, { status }),
    backendUrl: (path, query) => `http://backend${path}${query ? `?${new URLSearchParams(query)}` : ""}`,
    relay: async (promise) => promise,
    testId: (id) => /^\d{1,9}$/.test(id) ? id : null,
  };
  return loader({ "@/lib/auth/api-guard": guard, "./api-guard": guard,
    "@/lib/auth/internal": { internalHeaders: identityHeaders }, "./internal": { internalHeaders: identityHeaders } }, { fetch });
}
const ctx = { params: Promise.resolve({ id: "12" }) };
const post = (body) => new Request("http://site/student/api", { method: "POST", body: JSON.stringify(body) });

test("F01_student_reports_never_fetch_full_rubrics", async () => {
  for (const staff of [false, true]) {
    const runtime = hooks();
    let calls = 0;
    const load = loader({ react: runtime.react, "next/navigation": { usePathname: () => staff ? "/faculty/reports/1" : "/student/report/1" },
      "@/lib/api": { getRubrics: async () => { calls++; return [{ id: 4, content: { questions: [{ answer: "secret" }] } }]; } } });
    const { useRubric } = load("components/report/use-rubric.ts");
    assert.equal(runtime.run(() => useRubric(4)), null);
    runtime.effects.forEach((effect) => effect());
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls, staff ? 1 : 0);
    if (!staff) assert.equal(runtime.run(() => useRubric(4)), null);
  }
});

test("F02_start_and_submit_preserve_assignment_and_require_owned_practice", async () => {
  for (const file of ["app/student/api/tests/[id]/attempts/start/route.ts", "app/student/api/tests/[id]/attempts/route.ts"]) {
    const calls = [];
    let own = false;
    const load = routeLoader(async (url, options) => {
      calls.push({ url, options });
      if (url.includes("/api/tests?")) return Response.json(own ? [{ id: 12, origin: "student", student_key: session.studentKey }] : []);
      return Response.json({ attempt_token: "token", answers: {}, solutions: { Q1: "secret" } });
    });
    const { POST } = load(file);
    for (const assignment_id of [0, -1, 1.5, "7", Number.MAX_SAFE_INTEGER + 1]) {
      const before = calls.length;
      assert.equal((await POST(post({ assignment_id, attempt_token: "token" }), ctx)).status, 422);
      assert.equal(calls.length, before);
    }
    assert.equal((await POST(post({ attempt_token: "token" }), ctx)).status, 403);
    assert.equal(calls.filter((call) => call.options.method === "POST").length, 0);
    const assigned = await POST(post({ assignment_id: 27, attempt_token: "token", student_name: "Forged" }), ctx);
    assert.equal(assigned.status, 200);
    const payload = JSON.parse(calls.at(-1).options.body);
    assert.equal(payload.assignment_id, 27);
    assert.equal(payload.student_name, session.name);
    assert.equal(calls.at(-1).options.headers["X-3iLens-Student-Key"], session.studentKey);
    assert.ok(!JSON.stringify(await assigned.json()).includes("secret"));
    own = true;
    assert.equal((await POST(post({ assignment_id: null, attempt_token: "token" }), ctx)).status, 200);
    assert.equal(JSON.parse(calls.at(-1).options.body).assignment_id, null);
    const denied = routeLoader(async () => { throw new Error("Unexpected request"); }, Response.json({}, { status: 401 }));
    assert.equal((await denied(file).POST(post({ assignment_id: 27, attempt_token: "token" }), ctx)).status, 401);
  }
});

test("F03_student_upload_payloads_omit_identity_and_routes_use_session", async () => {
  const sent = [];
  const client = { post: async (url, form) => { sent.push({ url, form }); return { data: { id: 3 } }; } };
  const load = loader({ axios: { ...client, create: () => client } });
  const file = new File(["scan"], "sheet.pdf");
  await load("lib/api.ts").uploadSubmission({ file, origin: "student", studentName: "Forged", rollNo: "OTHER", batchId: 42 });
  await load("lib/sheets-api.ts").uploadTestSheet(12, { file, origin: "student" });
  for (const request of sent) {
    assert.ok(request.url.startsWith("/student/api/"));
    for (const field of ["student_name", "roll_no", "origin", "batch_id", "student_key"]) assert.equal(request.form.has(field), false);
  }
  for (const path of ["app/student/api/upload/route.ts", "app/student/api/tests/[id]/sheets/route.ts"]) {
    let forwarded;
    const route = routeLoader(async (_, options) => { forwarded = options; return Response.json({ id: 3 }); })(path);
    const form = new FormData();
    form.set("file", file);
    for (const field of ["student_name", "roll_no", "origin", "batch_id", "student_key", "student_ref", "is_demo"]) form.set(field, "forged");
    assert.equal((await route.POST(new Request("http://site/upload", { method: "POST", body: form }), ctx)).status, 200);
    assert.equal(forwarded.body.get("student_name"), session.name);
    assert.equal(forwarded.body.get("batch_id"), "7");
    assert.equal(forwarded.body.get("origin"), "student");
    for (const field of ["roll_no", "student_key", "student_ref", "is_demo"]) assert.equal(forwarded.body.has(field), false);
    assert.equal(forwarded.headers["X-3iLens-Student-Key"], session.studentKey);
  }
});

test("F04_student_action_requests_are_session_gated", async () => {
  const calls = [];
  const client = Object.fromEntries(["get", "post", "patch"].map((method) => [method, async (url) => { calls.push(url); return { data: {} }; }]));
  // Creating the staff client is harmless; any request through it must fail.
  const actions = loader({ axios: { ...client, create: () => ({ get() { throw new Error("Direct API request"); } }) },
    "./api": { API_BASE_URL: "http://backend" }, "./tests-api": {} },
  { window: { location: { pathname: "/student/plan" }, dispatchEvent() {} }, CustomEvent: class {} })("lib/actions-api.ts");
  await actions.getPlanActions("forged");
  await actions.createPlanAction("forged", { title: "Review" });
  await actions.updatePlanAction(99, { status: "done" });
  assert.deepEqual(calls, ["/student/api/actions", "/student/api/actions", "/student/api/actions/99"]);
  const denied = routeLoader(async () => { throw new Error("Unauthenticated fetch"); }, Response.json({}, { status: 401 }));
  assert.equal((await denied("app/student/api/actions/route.ts").GET(new Request("http://site/actions"))).status, 401);
  assert.equal((await denied("app/student/api/actions/route.ts").POST(post({}))).status, 401);
  assert.equal((await denied("app/student/api/actions/[id]/route.ts").PATCH(post({}), ctx)).status, 401);
  let forwarded;
  const route = routeLoader(async (_, options) => { forwarded = options; return Response.json({ code: "unknown_action" }, { status: 404 }); });
  assert.equal((await route("app/student/api/actions/[id]/route.ts").PATCH(post({ status: "done" }), ctx)).status, 404);
  assert.equal(forwarded.headers["X-3iLens-Student-Key"], session.studentKey);
});

test("F05_resume_keeps_unsynced_answers_only_for_matching_token", () => {
  const runtime = hooks();
  const load = loader({ react: runtime.react, "@/lib/attempts-api": {} }, { window: { sessionStorage: { setItem() {} }, dispatchEvent() {} }, Event: class {} });
  const { useAttempt } = load("components/tests/use-attempt.ts");
  const attempt = runtime.run(() => useAttempt("draft", 12));
  const local = { token: "same", serverSession: true, answers: { Q1: ["B"], Q2: [] }, serverSavedAnswers: JSON.stringify({ Q1: ["A"] }), marked: [], visited: [] };
  const server = { attempt_token: "same", started_at: "2026-12-09T00:00:00Z", deadline_at: "2026-12-09T01:00:00Z", duration_min: 60, answers: { Q1: ["A"] }, saved_at: "2026-12-09T00:00:01Z" };
  assert.deepEqual(plain(attempt.resumeServer(server, local).answers), local.answers);
  assert.deepEqual(plain(attempt.resumeServer({ ...server, attempt_token: "other" }, local).answers), server.answers);
  assert.deepEqual(plain(attempt.resumeServer(server, { ...local, answers: { Q1: ["A"] } }).answers), server.answers);
});

const question = { question: 1, question_type: "written", topic: "Optics", confidence: 0.1, student_answer: "B", selected_option: "B",
  review_confirmed: true, corrected_by_faculty: false, result_kind: "right", estimated_marks: 4, max_marks: 4, source_pages: [],
  uncertain_words: [], strengths: [], gaps: [], marking_breakdown: [{ criterion: "SECRET SOLUTION", marks: 4, awarded: 4 }] };
function reportLoader(teacher, runtime = hooks()) {
  return loader({ react: runtime.react, "@/components/ui": ui, "./fold": { FoldSection: "FoldSection" },
    "./report-view-mode": { useReportView: () => ({ teacher, area: teacher ? "institute" : "student" }) },
    "../report-view-mode": { useReportView: () => ({ teacher }) }, "@/components/tests/math-text": { MathText: "MathText" },
    "./answer-check": { AnswerCheck: "AnswerCheck" }, "./report-events": { takePendingQuestion: () => null },
    "../use-rubric": { useRubric: () => null, rubricPrompts: () => ({}) },
    "./primitives": { Pill: "Pill", MeterBar: "MeterBar" }, "@/components/shared/bloom-badge": { BloomBadge: "BloomBadge" },
    "@/components/charts": { ChartFrame: "ChartFrame" }, "./subject-cards": { SEGMENT_STYLE: {}, Swatch: "Swatch" } });
}

test("F06_solution_bearing_marking_breakdown_is_staff_only", () => {
  for (const teacher of [false, true]) {
    const runtime = hooks();
    const { QuestionEvaluationsCard } = reportLoader(teacher, runtime)("components/report/question-evaluations.tsx");
    const tree = runtime.run(() => QuestionEvaluationsCard({ questions: [question], threshold: 0.5, prompts: {} }));
    const card = nodes(tree, (node) => typeof node.type === "function" && node.type.name === "QuestionCard")[0];
    const body = card.type(card.props);
    assert.equal(nodes(body, (node) => typeof node.type === "function" && node.type.name === "MarkingBreakdown").length, teacher ? 1 : 0);
  }
});

test("F07_paper_metadata_changes_create_a_new_rubric_snapshot", async () => {
  const runtime = hooks();
  const load = loader({ react: runtime.react, "@/lib/api": {}, "./answer-key-import": {}, "./answer-key-apply": {},
    "./rubric-utils": { normalizeContent: (value) => ({ questions: value.questions, paper_code: value.paper_code }), validateContent: () => ({ count: 0 }), totalMarks: () => 4 } });
  const { useRubricSource } = load("components/rubrics/use-rubric-source.ts");
  const source = runtime.run(() => useRubricSource(null));
  const content = { questions: [{ question: 1 }], exam_meta: { year: 2025, source: "first", language: "en" }, paper_code: "A" };
  // Set content through the upload transform, which updates the hook's current content reference.
  source.setContent(content);
  const targets = [];
  const send = async (target) => { targets.push(target); target.created(10, "hash"); };
  await source.upload(send);
  await source.upload(send);
  assert.equal(targets[1].rubricId, 10);
  for (const change of [{ exam_meta: { year: 2026, source: "second", language: "hi" } }, { paper_code: "B" }]) {
    await source.upload(send, (current) => ({ ...current, ...change }));
    assert.equal(targets.at(-1).rubricId, undefined);
    const sent = JSON.parse(targets.at(-1).rubricJson);
    for (const [key, value] of Object.entries(change)) assert.deepEqual(sent[key], value);
  }
});

test("F08_loaded_assignment_remounts_form_with_existing_rules", () => {
  const runtime = hooks();
  const load = loader({ react: runtime.react, "@/components/ui": ui, "@/lib/use-async": { useAsync: () => idle([{ id: 7, name: "Batch" }]) }, "@/lib/api": {} });
  const { AssignPanel } = load("components/tests/assign-panel.tsx");
  const render = (data) => runtime.run(() => AssignPanel({ test: { id: 12, status: "approved", duration_min: 60 }, ownBatch: 7, state: idle(data), onAssigned() {}, onToast() {} }));
  const form = (tree) => nodes(tree, (node) => typeof node.type === "function" && node.type.name === "AssignmentForm")[0];
  // The faculty's own batch is preselected while assignments load; the form waits for them.
  const before = form(render(null));
  assert.equal(before.props.disabled, true);
  assert.equal(before.props.batchId, 7);
  const rules = { id: 27, batch_id: 7, due_date: "2026-12-20", duration_min: 90, max_attempts: 3, result_visibility: "immediate" };
  // Loaded assignments are listed first; editing one opens the form with its rules.
  const listed = render([rules]);
  assert.equal(form(listed), undefined);
  const link = propsOf(listed, "DataTable")[0].columns.find((column) => column.key === "link");
  propsOf(link.cell(rules), "Button").find((button) => button["aria-label"]?.startsWith("Edit")).onClick();
  const after = form(render([rules]));
  assert.notEqual(before.key, after.key);
  assert.equal(after.props.existing, rules);
  const fresh = hooks();
  const formTree = fresh.run(() => after.type(after.props));
  assert.ok(propsOf(formTree, "Input").some((input) => input.value === rules.due_date));
});

test("F09_printed_sheets_exclude_online_attempts", () => {
  const runtime = hooks();
  const printed = { id: 2, origin: "staff", input_kind: "scan", original_filename: "scan.pdf", status: "PENDING" };
  const online = { ...printed, id: 1, origin: null, original_filename: "Online test 12 - Student.pdf" };
  const load = loader({ react: runtime.react, "@/components/ui": ui, "@/lib/api": {},
    "@/lib/use-async": { useAsync: () => idle([online, printed]) } });
  const { PrintedSheets } = load("components/tests/printed-sheets.tsx");
  const tree = runtime.run(() => PrintedSheets({ test: { id: 12 }, assignments: [], onToast() {}, onCountsChanged() {} }));
  assert.deepEqual(plain(propsOf(tree, "DataTable")[0].rows), [printed]);
});

test("F10_latest_report_failure_does_not_claim_no_improvement", () => {
  const runtime = hooks();
  const latest = { submission_id: 2, date: "2026-12-09", score: 4, total_marks: 8, pct: 50, subjects: ["Physics"], outcome_counts: { attempted: 2, total_questions: 2, bonus: 0 } };
  const previous = { ...latest, submission_id: 1, date: "2026-12-08" };
  const load = loader({ react: runtime.react, "next/link": "Link", "@/components/ui": ui,
    "@/components/charts": { ChartFrame: "ChartFrame", LineChart: "LineChart" }, "@/lib/api": { errorMessage: () => "Network error" },
    "@/components/report/pending-actions": { PendingActions: "PendingActions" }, "./confidence": { assessConfidence: () => null },
    "./confidence-panel": {}, "./use-student": { useMe: () => ({ studentKey: null }), useLatestReport: () => ({ history: idle([previous, latest]), latest, previous, report: idle(null, new Error("offline")), basis: null }), useReport: () => idle({ topic_mastery: [] }) } });
  const { StudentProgressView } = load("components/student/progress-view.tsx");
  const tree = runtime.run(StudentProgressView);
  assert.ok(propsOf(tree, "ErrorState").some((error) => error.what === "Could not load your performance trend."));
  assert.ok(!propsOf(tree, "EmptyState").some((empty) => empty.title.startsWith("No chapter moved")));
});

test("F11_approved_answers_have_no_outstanding_review_warning", () => {
  const runtime = hooks();
  const load = reportLoader(false, runtime);
  const { QuestionEvaluationsCard } = load("components/report/question-evaluations.tsx");
  const renderCard = (q) => {
    const tree = runtime.run(() => QuestionEvaluationsCard({ questions: [q], threshold: 0.5, prompts: {} }));
    const card = nodes(tree, (node) => typeof node.type === "function" && node.type.name === "QuestionCard")[0];
    const body = card.type(card.props);
    const mcq = nodes(body, (node) => typeof node.type === "function" && node.type.name === "McqCard")[0];
    return textOf(mcq.type(mcq.props));
  };
  const mcq = { ...question, question_type: "mcq", accepted_options: ["B"] };
  assert.ok(!renderCard(mcq).includes("may change"));
  assert.ok(renderCard({ ...mcq, review_confirmed: false }).includes("may change"));
  const { QuestionGrid } = load("components/report/summary/question-grid.tsx");
  const result = { rubric: { id: 12 }, question_evaluations: [mcq], topic_mastery: [], submission: { is_demo: false }, extraction: { threshold: 0.5 } };
  const grid = runtime.run(() => QuestionGrid({ result }));
  assert.ok(!propsOf(grid, "button").find((button) => button["data-qcell"] !== undefined)["aria-label"].includes("hard to read"));
});

test("F12_refresh_failure_keeps_received_upload_rows_and_report_links", async () => {
  const runtime = hooks();
  const row = { id: 8, test_id: 12, status: "PENDING", original_filename: "sheet.pdf" };
  const me = { studentKey: session.studentKey, name: session.name };
  const sheet = { file: new File(["scan"], "sheet.pdf"), check: () => true, clearFile() {} };
  const load = loader({ react: runtime.react, "next/link": "Link", "@/components/ui": ui, "@/components/shell/session-context": { useSession: () => session },
    "@/components/shell/health": { useHealth: () => ({ health: null }) }, "@/lib/api": { errorMessage: () => "Network error" },
    "@/lib/use-async": { useAsync: () => idle({ id: 12, title: "Paper", total: 2, duration_min: 10 }) },
    "@/lib/sheets-api": { uploadTestSheet: async () => row },
    // The refresh after the upload fails; the last received rows stay in the data.
    "./use-student": { useMe: () => me, useSheets: () => idle([row], new Error("offline")) },
    "@/components/workspace/intake/use-single-intake": { useSingleIntake: () => sheet },
    "@/components/report/question-paper-upload": { QuestionPaperUpload: "QuestionPaperUpload", needsQuestionPaper: () => false } });
  const { TestSheetUpload } = load("components/student/test-sheet-upload.tsx");
  const render = () => runtime.run(() => TestSheetUpload({ testId: 12 }));
  propsOf(render(), "Checkbox")[0].onChange({ target: { checked: true } });
  propsOf(render(), "Button").find((button) => textOf(button.children) === "Upload and grade").onClick();
  await new Promise((resolve) => setImmediate(resolve));
  const tree = render();
  assert.ok(propsOf(tree, "ErrorState").some((error) => error.what.includes("last received rows")));
  assert.ok(propsOf(tree, "Link").some((link) => link.href === "/student/reports/8"));
});

test("F13_staff_saved_action_does_not_offer_an_inoperative_change_date", async () => {
  const runtime = hooks();
  const load = loader({ react: runtime.react, "@/components/ui": ui, "next/navigation": { useRouter: () => ({ push() {} }) },
    "@/lib/actions-api": { addDays: () => "2026-12-11", practiceSection: () => null, createPlanAction: async () => ({ id: 7, status: "pending", due_date: "2026-12-11" }) } });
  const { PlanActionButtons } = load("components/report/plan-action-buttons.tsx");
  const props = { studentKey: session.studentKey, action: { title: "Review Optics", kind: "review" }, audience: "staff" };
  let tree = runtime.run(() => PlanActionButtons(props));
  propsOf(tree, "Button")[0].onClick();
  tree = runtime.run(() => PlanActionButtons(props));
  propsOf(tree, "form")[0].onSubmit({ preventDefault() {} });
  await new Promise((resolve) => setImmediate(resolve));
  tree = runtime.run(() => PlanActionButtons(props));
  assert.ok(textOf(tree).includes("pending actions"));
  assert.ok(!propsOf(tree, "Button").some((button) => textOf(button.children).includes("Change date")));
});

test("owned_practice_listing_does_not_invent_ownership_from_browser_history", async () => {
  const rows = [{ id: 12, origin: "staff", student_key: null }, { id: 13, origin: "student", student_key: session.studentKey, created_at: "2026-12-09" }];
  const urls = [];
  const load = loader({ axios: { get: async (url) => { urls.push(url); return { data: rows }; } }, "./me-api": { studentRequest: (_key, fetcher) => fetcher() }, "./tests-api": {} },
    { window: { localStorage: { getItem: () => "[12]" } } });
  const { getMyPracticeTests } = load("lib/student-api.ts");
  assert.deepEqual(plain(await getMyPracticeTests({ studentKey: session.studentKey }, [12])), [rows[1]]);
  assert.deepEqual(urls, ["/student/api/tests"]);
});

test("practice_creation_and_listing_derive_owner_from_session", async () => {
  const calls = [];
  const routes = routeLoader(async (url, options) => { calls.push({ url, options }); return Response.json({ id: 12 }); })("app/student/api/tests/route.ts");
  assert.equal((await routes.GET()).status, 200);
  assert.ok(calls[0].url.includes(`student_key=${session.studentKey}`));
  assert.equal((await routes.POST(post({ student_key: "Forged", origin: "staff", title: "Practice" }))).status, 200);
  assert.equal(JSON.parse(calls[1].options.body).student_key, session.studentKey);
  assert.equal(JSON.parse(calls[1].options.body).origin, "student");
  assert.ok(calls[1].url.includes("for=student"));
});

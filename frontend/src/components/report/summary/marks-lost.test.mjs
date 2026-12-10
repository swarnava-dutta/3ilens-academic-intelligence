// Run from frontend: node --test src/components/report/summary/marks-lost.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const source = ts.transpileModule(readFileSync(new URL("./marks-lost.tsx", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const fmtMarks = (n) => `${n < 0 ? "−" : ""}${Math.abs(n)}`;
const mocks = {
  "@/components/ui": { Donut: "Donut", Tag: "Tag", th: "" },
  "@/lib/utils": { cn: (...c) => c.filter(Boolean).join(" ") },
  "../format": { fmtMarks },
  "./key-insights": { KeyInsights: "KeyInsights" },
  "./score-hero": { penaltyOf: (r) => r.penalty },
  "./subject-cards": { Swatch: "Swatch" },
  "./tokens": { numeric: "tabular-nums" },
};
const loaded = { exports: {} };
new Function("require", "module", "exports", source)((name) => mocks[name] ?? require(name), loaded, loaded.exports);
const { MarksLost } = loaded.exports;

function find(node, match, out = []) {
  if (Array.isArray(node)) node.forEach((n) => find(n, match, out));
  else if (node && typeof node === "object" && node.props) {
    if (match(node)) out.push(node);
    find(node.props.children, match, out);
  }
  return out;
}
const text = (node) => (Array.isArray(node) ? node.map(text).join("") : node && typeof node === "object" ? text(node.props?.children) : node == null || node === false ? "" : String(node));

test("marks lost never exceed the paper when negative marking takes the score below zero", () => {
  const q = (kind, estimated) => ({ result_kind: kind, question_type: "mcq", max_marks: 4, estimated_marks: estimated });
  // 2 of 200 answered, both wrong at -1: score -2 on an 800-mark paper.
  const result = { total_score: -2, penalty: 2, outcome_counts: {}, question_evaluations: [q("wrong", -1), q("wrong", -1), ...Array.from({ length: 198 }, () => q("blank", 0))] };
  const tree = MarksLost({ result });
  const donut = find(tree, (n) => n.type === "Donut")[0];
  assert.equal(donut.props.centre.value, "800");
  assert.match(donut.props.label, /^800 of 800 marks were lost/);
  assert.ok(find(tree, (n) => n.type === "p").some((p) => text(p).startsWith("Negative marking took 2 more marks, so the score is −2.")));
});

test("a score at or above zero keeps negative marking inside the marks lost", () => {
  const q = (kind, estimated) => ({ result_kind: kind, question_type: "mcq", max_marks: 4, estimated_marks: estimated });
  const result = { total_score: 7, penalty: 1, outcome_counts: {}, question_evaluations: [q("right", 4), q("right", 4), q("wrong", -1), q("blank", 0)] };
  const tree = MarksLost({ result });
  assert.equal(find(tree, (n) => n.type === "Donut")[0].props.centre.value, "9");
  assert.ok(!find(tree, (n) => n.type === "p").some((p) => text(p).includes("below zero") || text(p).includes("so the score is")));
});

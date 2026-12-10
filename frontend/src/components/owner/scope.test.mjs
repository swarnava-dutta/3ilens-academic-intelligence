// Run from frontend: node --test src/components/owner/scope.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("./scope.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { leadsBatch, parseBranchId, scopedRosterRows, trendByGroup } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("branch scope accepts only positive safe integer identifiers", () => {
  for (const value of [null, undefined, "", "0", "-1", "1.5", "1e2", "Infinity", "9007199254740992", " 2"]) {
    assert.equal(parseBranchId(value), null);
  }
  assert.equal(parseBranchId("12"), 12);
});

test("CSV scope preserves row order and excludes other branches, including an empty branch", () => {
  const rows = [{ name: "A", batch: { id: 1 } }, { name: "B", batch: { id: 2 } }, { name: "C", batch: { id: 1 } }];
  assert.deepEqual(scopedRosterRows(rows, [1]).map((r) => r.name), ["A", "C"]);
  assert.deepEqual(scopedRosterRows(rows, []), []);
  assert.deepEqual(scopedRosterRows(rows, [1, 2]), rows);
});

test("a staff record leads its batches in every branch; a name-only lead stays in its branch", () => {
  const rohan = { staff_id: 7, name: "Rohan Bose", branch_id: 2 };
  assert.equal(leadsBatch({ faculty_id: 7, faculty_lead: "Rohan Bose", branch_id: 1 }, rohan), true);
  assert.equal(leadsBatch({ faculty_id: 8, faculty_lead: "Rohan Bose", branch_id: 2 }, rohan), false);
  const legacy = { staff_id: null, name: "Mr. S. Iyer", branch_id: 2 };
  assert.equal(leadsBatch({ faculty_id: null, faculty_lead: " mr.  s. IYER ", branch_id: 2 }, legacy), true);
  assert.equal(leadsBatch({ faculty_id: null, faculty_lead: "Mr. S. Iyer", branch_id: 1 }, legacy), false);
});

test("trend by branch: one student-weighted point per branch and day", () => {
  const groups = new Map([[1, { id: 10, name: "Salt Lake" }], [2, { id: 10, name: "Salt Lake" }], [3, { id: 20, name: "Park Street" }]]);
  const points = trendByGroup([
    { date: "2026-12-09", batch_id: 1, batch_name: "A", test_name: "T1", average_pct: 60, students: 8, main: true },
    { date: "2026-12-09", batch_id: 2, batch_name: "B", test_name: "T2", average_pct: 90, students: 2, main: false },
    { date: "2026-12-06", batch_id: 3, batch_name: "C", test_name: "T1", average_pct: 75, students: 8, main: true },
  ], groups);
  assert.equal(points.length, 2);
  const salt = points.find((p) => p.batch_id === 10);
  assert.deepEqual([salt.batch_name, salt.test_name, salt.average_pct, salt.students, salt.main], ["Salt Lake", "T1, T2", 66, 10, true]);
  assert.equal(points.find((p) => p.batch_id === 20).average_pct, 75);
});

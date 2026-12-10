// Run from frontend: node --test src/components/owner/scope.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const source = readFileSync(new URL("./scope.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { parseBranchId, scopedRosterRows } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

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

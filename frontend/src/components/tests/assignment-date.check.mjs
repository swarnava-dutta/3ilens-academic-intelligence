import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const source = ts.transpileModule(readFileSync(new URL("./format.ts", import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

for (const [localTime, today, due] of [
  ["2026-12-10T23:45:00", "2026-12-10", "2026-12-17"],
  ["2026-12-28T12:00:00", "2026-12-28", "2027-01-04"],
  ["2028-02-25T12:00:00", "2028-02-25", "2028-03-03"],
  ["2026-03-07T12:00:00", "2026-03-07", "2026-03-14"],
]) {
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    require: () => ({}),
    Date: class extends Date { constructor() { super(localTime); } },
  });
  assert.equal(exports.todayIso(), today);
  assert.equal(exports.todayIso(7), due);
}

console.log("Assignment due dates: calendar, year, leap-year and clock-change boundaries passed.");

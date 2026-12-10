// Run from frontend: node --test src/components/student/format.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

// The module's two imports are replaced by stubs: only the naming and release rules are tested here.
const source = readFileSync(new URL("./format.ts", import.meta.url), "utf8").replace(/^import .*$/gm, "")
  + "\nconst MINUS = '\\u2212';\nconst isPartialCounts = () => false;\n";
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { awaitingRelease, paperNames, testTitle } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("a result awaits release only when the server withholds it", () => {
  // A teacher's online test released at once: marked, not yet RELEASED, but its marks are visible.
  assert.equal(awaitingRelease({ withheld: false, status: "COMPLETED", origin: "assignment", release_status: "PROVISIONAL" }), false);
  assert.equal(awaitingRelease({ withheld: true }), true);
  assert.equal(awaitingRelease({}), false);
});

test("an online test has one name everywhere: its title with (test N)", () => {
  assert.equal(testTitle("Mock test", 4), "Mock test (test 4)");
  assert.equal(testTitle("Mock test (test 4)", 4), "Mock test (test 4)");
  const names = paperNames([{ rubric_id: 7, name: "Mock test (test 4)" }, { rubric_id: 8, name: "Physics drill v2" }], [{ rubric_id: 8, rubric_name: "Physics drill v3.1" }]);
  assert.equal(names.get(7), testTitle("Mock test", 4));
  assert.equal(names.get(8), "Physics drill");
});

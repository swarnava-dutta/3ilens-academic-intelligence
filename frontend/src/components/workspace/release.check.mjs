// Run from frontend: node src/components/workspace/release.check.mjs
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const code = stripTypeScriptTypes(readFileSync(new URL("./format.ts", import.meta.url), "utf8"));
const { canReleaseWithoutChecks, countByFilter, isReadyToRelease } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
const gate = { submission_id: 1, can_release: true, checks: [] };
assert.equal(canReleaseWithoutChecks(null), false);
assert.equal(canReleaseWithoutChecks(undefined), false);
assert.equal(canReleaseWithoutChecks(gate), true);
assert.equal(canReleaseWithoutChecks({ ...gate, can_release: false }), false);
for (const id of ["hard_to_read_checked", "key_checked", "incomplete_attempt_ok"]) {
  const check = { id, required: true, satisfied: false };
  assert.equal(canReleaseWithoutChecks({ ...gate, checks: [check] }), false, `${id} must block bulk release`);
  assert.equal(canReleaseWithoutChecks({ ...gate, checks: [{ ...check, satisfied: true }] }), true);
}

const ready = { status: "COMPLETED", release_status: "PROVISIONAL", low_confidence_answers: 0 };
const held = { ...ready, status: "HUMAN_REVIEW_REQUIRED" };
const hard = { ...ready, low_confidence_answers: 2 };
const released = { ...hard, release_status: "RELEASED" };
assert.equal(isReadyToRelease(ready), true);
assert.equal(isReadyToRelease(held), false);
assert.equal(isReadyToRelease(hard), false);
assert.equal(isReadyToRelease(released), false);
assert.deepEqual(countByFilter([ready, held, hard, released]), {
  ALL: 4, PROCESSING: 0, COMPLETED: 1, HUMAN_REVIEW_REQUIRED: 2, FAILED: 0,
});
console.log("Release eligibility checks passed.");

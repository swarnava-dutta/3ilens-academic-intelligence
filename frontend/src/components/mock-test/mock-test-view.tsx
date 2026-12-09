"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BookOpen, Monitor, Plus, TriangleAlert } from "lucide-react";
import { TestBuilder } from "@/components/tests/test-builder";
import { AttemptResult } from "@/components/tests/attempt-result";
import { MARKS, PATTERNS, PRACTICE_SECONDS_PER_QUESTION, grade } from "@/components/tests/format";
import { TestPlayer } from "@/components/tests/test-player";
import type { SubmittedAttempt } from "@/components/tests/take-test-view";
import { useAttempt } from "@/components/tests/use-attempt";
import { Breadcrumbs, Button, Notice, PageHeader, Panel, Tag } from "@/components/ui";
import { createMockTest, errorMessage } from "@/lib/api";
import type { AttemptOut, MockTest, MockTestInput, SectionScore, TestKind, TestObjective } from "@/lib/types";

/**
 * The test generator (/institute/tests/new; /mock-test redirects here for staff, and to the student's
 * own builder for students). Staff save the test (paper and key fixed, then print or assign it), or
 * try it at once in the browser without saving: that draw carries its key, so this page is for staff
 * only, and it is scored here as the server scores (+4 / -1 / 0; one option, correct when it is any
 * accepted answer). Students take saved tests only, scored on the server (components/tests/take-test-view).
 */
export function MockTestView() {
  const params = useSearchParams();
  const initialObjective = params.get("objective") === "reassessment" ? "reassessment" : undefined;
  const initialChapter = params.get("chapter")?.trim() || undefined;
  return <StaffGenerator key={`${initialObjective ?? ""}:${initialChapter ?? ""}`} initialObjective={initialObjective} initialChapter={initialChapter} />;
}

function PreviewNotice() {
  return (
    <Panel
      title="Browser Preview"
      icon={Monitor}
      tone="info"
      action={
        <Tag tone="warn" icon={TriangleAlert} title="This test and its result have not been saved." className="min-w-0 max-w-full">
          <span className="truncate">Not Saved</span>
        </Tag>
      }
    >
      <p className="max-w-reading text-sm text-fg-muted">
        Scores are calculated in this browser and nothing is filed. Save a test from the builder to print or assign it.
      </p>
    </Panel>
  );
}

/** Score a draw that carries its key, as practice_tests.score does. */
function scoreLocally(test: MockTest, answers: Record<string, string[]>): AttemptOut {
  const total: SectionScore = { correct: 0, wrong: 0, blank: 0, score: 0 };
  const perSection: Record<string, SectionScore> = {};
  for (const q of test.questions) {
    const g = grade(answers[q.qid] ?? [], test.answer_key[q.qid] ?? []);
    const outcome = g === "bonus" ? "correct" : g;
    const section = (perSection[q.section] ??= { correct: 0, wrong: 0, blank: 0, score: 0 });
    for (const tally of [total, section]) {
      tally[outcome] += 1;
      tally.score += MARKS[g];
    }
  }
  return {
    id: 0,
    ...total,
    max_score: test.questions.length * 4,
    per_section: perSection,
    answer_key: test.answer_key,
    solutions: test.solutions,
    submission_id: null,
  };
}

function StaffGenerator({ initialObjective, initialChapter }: { initialObjective?: TestObjective; initialChapter?: string }) {
  const staff = useStaffRoutes();
  const [test, setTest] = useState<MockTest | null>(null);
  const [kind, setKind] = useState<TestKind>("mock");
  const [trying, setTrying] = useState(false);
  const [tryError, setTryError] = useState<string | null>(null);
  const [result, setResult] = useState<SubmittedAttempt | null>(null);
  const attempt = useAttempt(null);
  const { lock, clear } = attempt;

  async function tryNow(input: MockTestInput) {
    setTrying(true);
    setTryError(null);
    try {
      const drawn = await createMockTest(input);
      const pattern = PATTERNS.find((p) => p.value === (input.pattern ?? "neet")) ?? PATTERNS[0];
      const seconds = input.blueprint ? drawn.total * PRACTICE_SECONDS_PER_QUESTION : pattern.minutes * 60;
      setTest(drawn);
      setKind(input.blueprint ? "practice" : "mock");
      setResult(null);
      attempt.start(seconds * 1000);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setTryError(errorMessage(err));
    } finally {
      setTrying(false);
    }
  }

  const submit = useCallback(
    (reason: "submitted" | "time_up") => {
      if (!test) return;
      const locked = lock(reason === "time_up");
      if (!locked?.submitted) return;
      setResult({
        out: scoreLocally(test, locked.submitted),
        answers: locked.submitted,
        usedMs: locked.elapsedMs,
        timeUp: locked.timeUp,
        submittedAt: new Date().toISOString(),
      });
      clear();
      window.scrollTo({ top: 0 });
    },
    [test, lock, clear],
  );

  function newTest() {
    clear();
    setTest(null);
    setResult(null);
    window.scrollTo({ top: 0 });
  }

  const crumbs = <Breadcrumbs items={[{ label: "Assessment planning", href: staff.tests }, { label: "Generate candidate paper" }]} />;

  if (test && result) {
    return (
      <div className="min-w-0 space-y-4">
        <PageHeader
          title="Test Result"
          className="[&_h1]:max-w-[38ch] [&_h1]:text-balance"
          description={<p className="max-w-reading">Review your browser preview, then build another test.</p>}
          breadcrumbs={crumbs}
        />
        <AttemptResult
          questions={test.questions}
          kind={kind}
          pattern={kind === "mock" ? test.pattern : null}
          attempt={result}
          notice={<PreviewNotice />}
          actions={
            <Button variant="primary" icon={Plus} onClick={newTest} className="max-w-full whitespace-nowrap">
              New Test
            </Button>
          }
        />
      </div>
    );
  }

  if (test && attempt.draft) {
    return (
      <div className="min-w-0 space-y-4">
        <PageHeader
          title="Test Preview"
          className="[&_h1]:max-w-[38ch] [&_h1]:text-balance"
          description={<p className="max-w-reading">Try this paper in your browser.</p>}
          breadcrumbs={crumbs}
        />
        <PreviewNotice />
        <TestPlayer questions={test.questions} attempt={attempt} onSubmit={submit} />
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Generate candidate paper"
        className="[&_h1]:max-w-[38ch] [&_h1]:text-balance"
        description={<p className="max-w-reading">Build a full mock or chapter practice from official NEET and AIPMT past papers.</p>}
        breadcrumbs={crumbs}
        controls={
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
            <Tag tone="info" icon={BookOpen} title="Official NEET and AIPMT past-paper questions." className="min-w-0 max-w-full">
              <span className="truncate">Past Papers</span>
            </Tag>
          </div>
        }
      />
      <Notice tone="info">
        Questions come from official NEET/AIPMT past papers. Approving a paper does not validate official exam content.
      </Notice>
      {tryError ? (
        <Notice tone="bad" title="Could Not Make Test">
          {tryError}
        </Notice>
      ) : null}
      <TestBuilder onTry={tryNow} trying={trying} initialObjective={initialObjective} initialChapter={initialChapter} />
    </div>
  );
}

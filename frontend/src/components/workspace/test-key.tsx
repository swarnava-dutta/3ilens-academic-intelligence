"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useId, useState, type FormEvent } from "react";
import { ChevronDown, Hash, LoaderCircle } from "lucide-react";
import { Button, focusRing, Input, helper, label, link, Notice, Select, Tag } from "@/components/ui";
import { assignmentTargetLabel, fmtDate } from "@/components/tests/format";
import { errorMessage } from "@/lib/api";
import { getTestWithKey, staffKeyPdfUrl } from "@/lib/gated-api";
import { getAssignments } from "@/lib/tests-api";
import type { TestOut, AssignmentOut } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";

export type TestKeyState = (
  | { id: number; status: "loading" }
  | { id: number; status: "loaded"; test: TestOut; assignments: AssignmentOut[] }
  | { id: number; status: "error"; message: string }
) & { retry: () => Promise<void> };

/** Load the saved test's fixed key and assignments without drafting another intake key. */
export function useTestKey(testId: number | null): TestKeyState | null {
  const source = useAsync(useCallback(async () => {
    if (testId === null) return null;
    try {
      const [test, assignments] = await Promise.all([getTestWithKey(testId), getAssignments(testId)]);
      if (!test.answer_key) throw new Error("This saved test has no answer key. Open the paper to check it.");
      return { id: testId, status: "loaded" as const, test, assignments };
    } catch (error) {
      return { id: testId, status: "error" as const, message: errorMessage(error) };
    }
  }, [testId]));
  if (testId === null) return null;
  const base = { id: testId, retry: source.reload };
  if (source.loading || source.data?.id !== testId) return { ...base, status: "loading" };
  return { ...source.data, retry: source.reload };
}

/** The fixed key in use, or one recoverable load error. */
export function TestKeyNote({ state }: { state: TestKeyState }) {
  const staff = useStaffRoutes();
  const testLink = (
    <Link href={staff.test(state.id)} className={cn(link, "inline-flex min-h-11 max-w-full items-center sm:min-h-9")}>
      Open paper
    </Link>
  );
  if (state.status === "loading") {
    return (
      <Notice tone="info" title={<Tag tone="info" icon={LoaderCircle}>Loading saved key</Tag>}>
        Loading the answer key of saved test {state.id}.
      </Notice>
    );
  }
  if (state.status === "loaded") {
    return (
      <Notice tone={state.test.status === "draft" ? "warn" : "ok"} title={<Tag tone="info">Fixed test key</Tag>} action={testLink}>
        <p className="wrap-anywhere">{state.test.title}: printed sheets use this test&apos;s saved answer key.
          {state.test.status === "draft" ? " Approve the paper before grading printed sheets." : null}
        </p>
        <a href={staffKeyPdfUrl(state.id)} target="_blank" rel="noopener noreferrer" className={cn(link, "inline-flex min-h-11 items-center")}>View answer key</a>
      </Notice>
    );
  }
  return (
    <Notice tone="warn" title={<Tag tone="warn">Saved key unavailable</Tag>} action={<Button variant="quiet" onClick={() => void state.retry()} className="min-h-11">Retry</Button>}>
      <span>{state.message}</span>
    </Notice>
  );
}

export function TestAssignmentSelect({ state, value, onChange, disabled }: {
  state: Extract<TestKeyState, { status: "loaded" }>;
  value: number | null;
  onChange: (id: number | null) => void;
  disabled: boolean;
}) {
  const id = useId();
  return <div className="min-w-0 space-y-1.5">
    <label htmlFor={id} className={cn(label, "block")}>Assignment (optional)</label>
    <Select id={id} value={value ?? ""} disabled={disabled} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} className="max-[700px]:[&_select]:h-11">
      <option value="">Not assigned</option>
      {state.assignments.map((assignment) => <option key={assignment.id} value={assignment.id}>
        {assignmentTargetLabel(assignment)} · due {fmtDate(assignment.due_date)}
      </option>)}
    </Select>
    <p className={helper}>Choose the assignment these printed sheets belong to.</p>
  </div>;
}

/**
 * A printed 3iLens test carries "Paper code N" on every page (a saved test's id, from staff or made by
 * a student). Typing it here uses that test's fixed answer key, the same as "Grade printed sheets" on the
 * test's page, so a student's printed practice paper can be graded without looking the test up.
 */
export function PaperCodeForm() {
  const staff = useStaffRoutes();
  const router = useRouter();
  const id = useId();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    const n = Number(code.trim().replace(/^(paper\s*)?code\s*/i, ""));
    if (!Number.isInteger(n) || n <= 0) {
      setError("Enter the number after \"Paper code\" on the printed paper.");
      return;
    }
    setError(null);
    router.push(staff.intake({ test: n }));
  }

  return (
    <details className="group min-w-0 border-b border-border-soft">
      <summary className={cn("flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control text-sm font-semibold text-heading [&::-webkit-details-marker]:hidden", focusRing)}>
        <Hash className="size-4 shrink-0 text-kpi-icon" aria-hidden />
        <span className="min-w-0 max-w-[28ch] text-balance">Have a 3iLens paper code?</span>
        <ChevronDown className="ml-auto size-4 shrink-0 text-fg-muted transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
      </summary>
      <form onSubmit={submit} noValidate className="min-w-0 space-y-2 pb-3">
        <label htmlFor={`${id}-code`} className={cn(label, "block")}>
          Paper code
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <Input
            id={`${id}-code`}
            inputMode="numeric"
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-help`}
            className="w-32 max-w-full shrink-0 max-[700px]:h-11"
          />
          <Button type="submit" variant="secondary" className="max-[700px]:h-11">Use answer key</Button>
        </div>
        <p id={`${id}-help`} role={error ? "alert" : undefined} className={cn(helper, error && "text-danger")}>
          {error ?? "Printed 3iLens test? The code is on every page of a paper made in Tests or by a student. Printed copies use its saved answer key."}
        </p>
      </form>
    </details>
  );
}

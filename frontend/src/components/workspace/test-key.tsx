"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Hash, LoaderCircle } from "lucide-react";
import { Button, focusRing, Input, helper, label, link, Notice, Tag } from "@/components/ui";
import type { KeyOrigin } from "@/components/rubrics/use-rubric-source";
import { staffKeyPdfUrl } from "@/lib/gated-api";
import { cn } from "@/lib/utils";

export type TestKeyState =
  | { id: number; status: "loading" }
  | { id: number; status: "loaded"; fileName: string }
  | { id: number; status: "error"; message: string };

type DraftFromFile = (file: File, options?: { keyFromMarks?: boolean; origin?: KeyOrigin }) => void;

/** "neet-mock-12-key.pdf" from a Content-Disposition header, else a plain name. */
function fileNameOf(header: string | null, id: number): string {
  const match = header ? /filename="?([^";]+)"?/i.exec(header) : null;
  return match?.[1]?.trim() || `test-${id}-key.pdf`;
}

async function failure(res: Response, id: number): Promise<string> {
  let detail: string | null = null;
  try {
    const body = (await res.json()) as { detail?: unknown };
    detail = typeof body.detail === "string" ? body.detail : null;
  } catch {
    detail = null;
  }
  if (res.status === 404) return `Saved test ${id} was not found, so its answer key could not be added.`;
  if (res.status === 401 || res.status === 403) return detail ?? "Only staff can open a test's answer key.";
  return `The answer key of saved test ${id} could not be loaded${detail ? `: ${detail}` : ` (error ${res.status})`}.`;
}

/**
 * ?test=<id> at Intake: fetch that saved test's answer-key PDF (staff only, through the web app's
 * session check) and draft this intake's key from it, as if faculty had dropped the file. The key is
 * not stored until the first sheet is uploaded with it, and faculty check it like any other draft.
 */
export function useTestKey(testId: number | null, draftFromFile: DraftFromFile): TestKeyState | null {
  const [state, setState] = useState<TestKeyState | null>(() => (testId ? { id: testId, status: "loading" } : null));
  const [shownFor, setShownFor] = useState(testId);
  if (testId !== shownFor) {
    setShownFor(testId);
    setState(testId ? { id: testId, status: "loading" } : null);
  }
  const draft = useRef(draftFromFile);
  useEffect(() => {
    draft.current = draftFromFile;
  });
  /** The test whose key was fetched (once per test, also under Strict Mode's second effect run). */
  const fetched = useRef<number | null>(null);

  useEffect(() => {
    if (!testId || fetched.current === testId) return;
    fetched.current = testId;
    void (async () => {
      try {
        const res = await fetch(staffKeyPdfUrl(testId), { cache: "no-store" });
        if (!res.ok) {
          const message = await failure(res, testId);
          setState((prev) => (prev?.id === testId ? { id: testId, status: "error", message } : prev));
          return;
        }
        const fileName = fileNameOf(res.headers.get("content-disposition"), testId);
        const file = new File([await res.blob()], fileName, { type: "application/pdf" });
        draft.current(file, { origin: "key" });
        setState((prev) => (prev?.id === testId ? { id: testId, status: "loaded", fileName } : prev));
      } catch {
        setState((prev) =>
          prev?.id === testId
            ? { id: testId, status: "error", message: `The answer key of saved test ${testId} could not be loaded.` }
            : prev,
        );
      }
    })();
  }, [testId]);

  return state;
}

/** One line above the key: the saved test's key being loaded, added, or why it was not. */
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
      <Notice tone="ok" title={<Tag tone="ok">Saved key added</Tag>} action={testLink}>
        <span>
          The key comes from saved test {state.id} (<span className="break-all">{state.fileName}</span>). Check it
          below, then add the printed answer sheets.
        </span>
      </Notice>
    );
  }
  return (
    <Notice tone="warn" title={<Tag tone="warn">Saved key unavailable</Tag>} action={testLink}>
      <span>
        {state.message} Add the answer key or the question paper below instead.
      </span>
    </Notice>
  );
}

/**
 * A printed 3iLens test carries "Paper code N" on every page (a saved test's id, from staff or made by
 * a student). Typing it here loads that test's answer key, the same as "Grade printed copies" on the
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
          {error ?? "Printed 3iLens test? The code is on every page of a paper made in Tests or by a student. Its key loads here for you to check."}
        </p>
      </form>
    </details>
  );
}

"use client";

import { Download, MonitorPlay, Play, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState, type FormEvent } from "react";
import { PaperDownload } from "@/components/tests/paper-download";
import {
  Breadcrumbs,
  Button,
  Checkbox,
  Combobox,
  Field,
  FieldGroup,
  Input,
  LinkButton,
  Notice,
  PageHeader,
  Panel,
  PanelSkeleton,
  RadioGroup,
  Select,
  Tag,
  focusRing,
  link,
  type ComboboxOption,
  type RadioOption,
} from "@/components/ui";
import { errorCode, errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { routes } from "@/lib/routes";
import { createMyTest } from "@/lib/student-api";
import { getBankChapters } from "@/lib/tests-api";
import type { MockDifficulty, MockPattern, MockSectionKey, TestInput, TestOut } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { LABELS } from "./format";
import { useLatestReport, useMe } from "./use-student";

type Kind = "mock" | "practice" | "mixed";
type Format = "online" | "pdf";

const PATTERNS: readonly RadioOption<MockPattern>[] = [
  { value: "neet", label: "NEET, current pattern", meta: "180 questions, 3 h", description: "Physics 45, Chemistry 45, Botany 45, Zoology 45." },
  { value: "neet-200", label: "NEET 2021-24 or AIPMT prelims", meta: "200 questions, 3 h 20 min", description: "With the optional section B questions." },
  { value: "aipmt-mains", label: "AIPMT mains", meta: "120 questions, 2 h", description: "The older mains paper." },
];
const SUBJECTS: { value: MockSectionKey; label: string }[] = [
  { value: "Physics", label: "Physics" },
  { value: "Chemistry", label: "Chemistry" },
  { value: "Botany", label: "Botany" },
  { value: "Zoology", label: "Zoology" },
  { value: "Biology", label: "Biology (Botany and Zoology)" },
];
const DIFFICULTIES: { value: MockDifficulty; label: string }[] = [
  { value: "easy", label: "Easy" },
  { value: "medium", label: "Medium" },
  { value: "hard", label: "Hard" },
];
const MIN_Q = 5;
const MAX_Q = 50;
const YEARS = Array.from({ length: new Date().getFullYear() - 1988 + 1 }, (_, i) => 1988 + i);
const PAPER_STEPS = [
  "Download the paper and its answer sheet.",
  "Fill or tick one bubble per question on the answer sheet at the end; cross out a mark clearly to change it.",
  "Write your name and roll number on every answer-sheet page.",
  "Upload a clear photo or scan from the test's page, keeping its code, version and question numbers visible.",
];
const PAPER_NOTE = "It is graded against the stored key; you see the key only in your report. Time on paper is not measured; you can note your start and end times when you upload (marked as self-reported).";
const PAPER_SHORT = "Print it with its answer sheet, then upload the sheet to be graded against the stored key. Time on paper is not measured.";

/** Bank sections a subject draws from ("Biology" spans Botany and Zoology). */
const sectionsOf = (subject: MockSectionKey) => (subject === "Biology" ? ["Botany", "Zoology", "Biology"] : [subject]);

/**
 * /student/tests/new (journeys S19, S20): a full NEET mock or a practice test from official past
 * papers, saved as the student's own test with a fixed paper ID, then taken online (scored on the
 * server; the key comes back only with the score) or downloaded as a PDF. No answer key ever reaches
 * the browser before the attempt is submitted.
 */
export function StudentTestBuilder() {
  return <Suspense fallback={<PanelSkeleton rows={5} label="Loading your practice test" />}><BuilderFromQuery /></Suspense>;
}

function BuilderFromQuery() {
  const params = useSearchParams();
  const subject = SUBJECTS.find((s) => s.value.toLowerCase() === params.get("subject")?.toLowerCase())?.value ?? "Physics";
  const rawKind = params.get("kind");
  const kind: Kind = rawKind === "mock" || rawKind === "mixed" ? rawKind : "practice";
  const chapter = params.get("chapter")?.trim().slice(0, 200) ?? "";
  return <Builder key={params.toString()} initialKind={kind} initialSubject={subject} initialChapter={chapter} />;
}

function Builder({ initialKind, initialSubject, initialChapter }: { initialKind: Kind; initialSubject: MockSectionKey; initialChapter: string }) {
  const router = useRouter();
  const me = useMe();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [pattern, setPattern] = useState<MockPattern>("neet");
  const [subject, setSubject] = useState<MockSectionKey>(initialSubject);
  const [count, setCount] = useState("20");
  const [mixedSubjects, setMixedSubjects] = useState<MockSectionKey[]>(initialSubject === "Biology" ? ["Botany", "Zoology"] : [initialSubject, initialSubject === "Physics" ? "Chemistry" : "Physics"]);
  const [mixedCounts, setMixedCounts] = useState<Partial<Record<MockSectionKey, string>>>({ Physics: "10", Chemistry: "10", Botany: "10", Zoology: "10" });
  const [chapters, setChapters] = useState<string[]>(initialChapter && initialKind !== "mock" ? [initialChapter] : []);
  const [difficulties, setDifficulties] = useState<MockDifficulty[]>([]);
  const [format, setFormat] = useState<Format>("online");
  const [yearFrom, setYearFrom] = useState("1988");
  const [yearTo, setYearTo] = useState(String(new Date().getFullYear()));
  const [excludeSeen, setExcludeSeen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field: "count" | "chapters" | "form"; text: string } | null>(null);
  const [created, setCreated] = useState<TestOut | null>(null);

  const bank = useAsync(useCallback(() => getBankChapters(), []));
  const { report } = useLatestReport(me);
  const priorities = useMemo(
    () => new Set((report.data?.focus_topics?.rows ?? []).map((r) => r.topic.toLocaleLowerCase())),
    [report.data],
  );

  const options: ComboboxOption[] = useMemo(() => {
    const wanted = new Set(kind === "mixed" ? mixedSubjects.flatMap(sectionsOf) : sectionsOf(subject));
    const byName = new Map<string, number>();
    for (const c of bank.data ?? []) {
      if (wanted.has(c.section)) byName.set(c.chapter, (byName.get(c.chapter) ?? 0) + c.count);
    }
    return [...byName]
      .map(([chapter, n]) => ({
        value: chapter,
        label: chapter,
        meta: priorities.has(chapter.toLocaleLowerCase()) ? `${n} questions, in your priorities` : plural(n, "question"),
      }))
      .sort((a, b) => Number(priorities.has(b.value.toLocaleLowerCase())) - Number(priorities.has(a.value.toLocaleLowerCase())) || a.label.localeCompare(b.label));
  }, [bank.data, subject, priorities, kind, mixedSubjects]);

  const n = Number(count);
  const countOk = Number.isInteger(n) && n >= MIN_Q && n <= MAX_Q;
  const mixedTotal = mixedSubjects.reduce((sum, s) => sum + Number(mixedCounts[s] ?? 0), 0);
  const mixedOk = mixedSubjects.length >= 2 && mixedSubjects.every((s) => Number.isInteger(Number(mixedCounts[s])) && Number(mixedCounts[s]) >= 1) && mixedTotal >= MIN_Q && mixedTotal <= MAX_Q;
  const available = chapters.length
    ? chapters.reduce((sum, c) => sum + (bank.data ?? []).filter((b) => b.chapter === c && sectionsOf(subject).includes(b.section)).reduce((s, b) => s + b.count, 0), 0)
    : null;
  const short = kind === "practice" && countOk && available !== null && available < n && !difficulties.length;
  const previewCount = kind === "mock" ? pattern === "neet" ? 180 : pattern === "neet-200" ? 200 : 120
    : kind === "mixed" ? Number.isFinite(mixedTotal) ? mixedTotal : "—" : countOk ? n : "—";

  function changeSubject(next: MockSectionKey) {
    setSubject(next);
    setChapters([]);
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (kind === "practice" && !countOk) {
      setError({ field: "count", text: `Choose a whole number from ${MIN_Q} to ${MAX_Q}.` });
      return;
    }
    if (kind === "mixed" && !mixedOk) {
      setError({ field: "count", text: "Choose at least two subjects, a whole number of questions for each, and 5 to 50 questions in all." });
      return;
    }
    if (Number(yearFrom) > Number(yearTo)) {
      setError({ field: "form", text: "Choose a start year that is no later than the end year." });
      return;
    }
    if (short) {
      setError({
        field: "chapters",
        text: `${chapters.length === 1 ? chapters[0] : "These chapters"} ${available === 1 ? "has" : "have"} ${plural(available ?? 0, "question")}: lower the count to ${available} or add a chapter.`,
      });
      return;
    }
    const input: TestInput =
      kind === "mock"
        ? { pattern, title: `${PATTERNS.find((p) => p.value === pattern)?.label ?? "NEET"} mock` }
        : {
            blueprint: kind === "mixed" ? Object.fromEntries(mixedSubjects.map((s) => [s, Number(mixedCounts[s])])) : { [subject]: n },
            ...(chapters.length ? { chapters } : {}),
            ...(difficulties.length ? { difficulties } : {}),
            title: kind === "mixed" ? `Mixed practice: ${mixedTotal} questions` : `${chapters.length === 1 ? chapters[0] : subject}: ${n}-question practice`,
          };
    input.years = [Number(yearFrom), Number(yearTo)];
    input.exclude_seen = excludeSeen;
    input.delivery_format = format === "pdf" ? "paper" : "online";
    setBusy(true);
    setError(null);
    try {
      const test = await createMyTest(me, input);
      if (format === "online") {
        router.push(routes.student.take(test.id));
        return; // the page changes; busy stays until it does
      }
      setCreated(test);
      setBusy(false);
    } catch (err) {
      const notEnough = errorCode(err) === "not_enough_questions";
      setError({
        field: notEnough && kind !== "mock" ? "chapters" : "form",
        text: notEnough
          ? `${errorMessage(err)} Lower the number of questions, add chapters, widen the year range or allow more difficulty levels. You can also include questions you have already seen.`
          : `Could not make the test. ${errorMessage(err)}`,
      });
      setBusy(false);
    }
  }

  const crumbs = <Breadcrumbs items={[{ label: LABELS.assessments, href: routes.student.tests }, { label: LABELS.newTest }]} />;

  if (created) {
    return (
      <div className="min-w-0 space-y-4">
        <PageHeader title="Your test is ready" description={`${created.title}: ${plural(created.total, "question")}, ${created.duration_min} minutes.`} breadcrumbs={crumbs} />
        <Panel
          icon={Download}
          title="Download your paper"
          description="Print, solve, then upload its answer sheet."
          action={<Tag tone="info">Code {created.id}</Tag>}
          tone="plan"
          className="max-w-reading"
        >
          <ol className="space-y-2">
            {PAPER_STEPS.map((step, i) => (
              <li key={step} className="flex items-start gap-2.5 text-dense text-fg">
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-ok-50 text-xs font-bold text-ok-600">
                  {i + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <Notice tone="info" className="mt-3">
            {PAPER_NOTE}
          </Notice>
          <p className="mt-2 text-xs text-fg-muted">Paper ID {created.id} · its questions never change, so a later attempt or a printed copy is the same paper.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <PaperDownload testId={created.id} label="Download paper" />
            <LinkButton href={routes.student.take(created.id)} icon={<Play className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />}>
              Take it online instead
            </LinkButton>
          </div>
          <p className="mt-4 text-dense text-fg">Upload the answer sheet later from Assessments.</p>
          <p className="mt-4 text-dense">
            <Link href={routes.student.tests} className={link}>
              Back to Assessments
            </Link>
          </p>
        </Panel>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title={LABELS.newTest}
        description="Choose a NEET or AIPMT practice test, then take it online or on paper."
        breadcrumbs={crumbs}
      />
      <Notice tone="info">Questions come from official NEET and AIPMT past papers (PYQ). Each question names its source after submission.</Notice>
      <form onSubmit={submit} noValidate className="grid gap-4 xl:grid-cols-12 xl:items-start">
        <Panel icon={SlidersHorizontal} title="Choose your assessment" description="Type, subjects and chapters." className="min-w-0 xl:col-span-8">
          <div className="space-y-4">
            <RadioGroup<Kind>
              label="Type of test"
              variant="card"
              columns={3}
              value={kind}
              onChange={(v) => {
                setKind(v);
                setChapters([]);
                setError(null);
              }}
              disabled={busy}
              options={[
                { value: "practice", label: "Practice test", description: "5 to 50 questions on a subject or chapters." },
                { value: "mixed", label: "Mixed practice", description: "Two or more subjects, 5 to 50 questions in all." },
                { value: "mock", label: "Full mock", description: "A whole paper in an exam pattern, timed like the exam." },
              ]}
            />

            {kind === "mock" ? (
              <RadioGroup<MockPattern> label="Pattern" variant="card" value={pattern} onChange={setPattern} options={PATTERNS} disabled={busy} />
            ) : (
              <>
                {kind === "mixed" ? (
                  <FieldGroup legend="Subjects and question counts" helper="Choose two or more subjects. 5 to 50 questions in all.">
                    <div className="grid gap-3 sm:grid-cols-2">
                      {SUBJECTS.filter((s) => s.value !== "Biology").map((s) => (
                        <div key={s.value} className="space-y-2">
                          <Checkbox label={s.label} checked={mixedSubjects.includes(s.value)} disabled={busy} onChange={(e) => {
                            setMixedSubjects((prev) => e.target.checked ? [...prev, s.value] : prev.filter((x) => x !== s.value));
                            setChapters([]);
                            setError(null);
                          }} />
                          {mixedSubjects.includes(s.value) ? <Field label={`${s.label} questions`}><Input type="number" inputMode="numeric" min={1} max={MAX_Q} value={mixedCounts[s.value] ?? "10"} disabled={busy} onChange={(e) => { setMixedCounts((prev) => ({ ...prev, [s.value]: e.target.value })); setError(null); }} /></Field> : null}
                        </div>
                      ))}
                    </div>
                    <p className="mt-3 text-sm text-fg">{plural(Number.isFinite(mixedTotal) ? mixedTotal : 0, "question")} in all; about {Number.isFinite(mixedTotal) ? mixedTotal : 0} minutes.</p>
                    {error?.field === "count" ? <p role="alert" className="text-sm text-danger">{error.text}</p> : null}
                  </FieldGroup>
                ) : <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Subject">
                    <Select value={subject} onChange={(e) => changeSubject(e.target.value as MockSectionKey)} disabled={busy}>
                      {SUBJECTS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field
                    label="Number of questions"
                    helper={`${MIN_Q} to ${MAX_Q}. About a minute each.`}
                    error={error?.field === "count" ? error.text : undefined}
                  >
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={MIN_Q}
                      max={MAX_Q}
                      value={count}
                      disabled={busy}
                      onChange={(e) => {
                        setCount(e.target.value);
                        if (error?.field === "count") setError(null);
                      }}
                    />
                  </Field>
                </div>}
                <Field
                  label="Chapters"
                  optional
                  helper={
                    bank.error && !bank.data
                      ? "The chapter list could not be loaded, so the test draws from the whole subject."
                      : kind === "mixed" ? "Optional chapters from the selected subjects. Leave empty for the whole subjects."
                      : available !== null
                        ? `${plural(available, "question")} in the chosen ${chapters.length === 1 ? "chapter" : "chapters"}. Leave empty for the whole subject.`
                        : "Leave empty for the whole subject. Chapters from your priorities are listed first."
                  }
                  error={error?.field === "chapters" ? error.text : undefined}
                >
                  <Combobox
                    multiple
                    options={options}
                    value={chapters}
                    onChange={(v) => {
                      setChapters(v);
                      if (error?.field === "chapters") setError(null);
                    }}
                    placeholder={bank.loading && !bank.data ? "Loading chapters" : "Type to find a chapter"}
                    emptyText="No chapter matches"
                    noun="chapter"
                    disabled={busy || !bank.data}
                  />
                </Field>
              </>
            )}
            <details className="rounded-control border border-line bg-surface" open={error?.field === "form" ? true : undefined}>
              <summary className={`min-h-11 cursor-pointer px-3 py-3 text-dense font-semibold text-heading ${focusRing}`}>More options · difficulty, years & seen questions</summary>
              <div className="space-y-4 px-3 pb-3">
                {kind !== "mock" ? (
                  <FieldGroup legend="Difficulty" helper="None ticked means any difficulty.">
                    <div className="flex flex-wrap gap-x-6 gap-y-2">
                      {DIFFICULTIES.map((d) => (
                        <Checkbox key={d.value} label={d.label} checked={difficulties.includes(d.value)} disabled={busy}
                          onChange={(e) => setDifficulties((prev) => e.target.checked ? [...prev, d.value] : prev.filter((x) => x !== d.value))} />
                      ))}
                    </div>
                  </FieldGroup>
                ) : null}
                <FieldGroup legend="Past-paper years" helper="Both years are included.">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="From year"><Select value={yearFrom} onChange={(e) => setYearFrom(e.target.value)} disabled={busy}>{YEARS.map((year) => <option key={year} value={year}>{year}</option>)}</Select></Field>
                    <Field label="To year"><Select value={yearTo} onChange={(e) => setYearTo(e.target.value)} disabled={busy}>{YEARS.map((year) => <option key={year} value={year}>{year}</option>)}</Select></Field>
                  </div>
                </FieldGroup>
                <Checkbox label="Leave out questions I have already seen" checked={excludeSeen} disabled={busy} onChange={(e) => setExcludeSeen(e.target.checked)} />
              </div>
            </details>
          </div>
        </Panel>

        <Panel icon={MonitorPlay} title="Choose your format" description="Online timing or a printable paper." tone="plan" className="min-w-0 xl:col-span-4">
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-2 rounded-control border border-line bg-surface p-3">
              <div className="min-w-0"><dt className="text-xs text-fg-muted">Questions</dt><dd className="mt-1 text-figure text-heading">{previewCount}</dd></div>
              <div className="min-w-0"><dt className="text-xs text-fg-muted">Time</dt><dd className="mt-1 text-sm font-bold tabular-nums text-heading">{kind === "mock" ? pattern === "neet" ? 180 : pattern === "neet-200" ? 200 : 120 : previewCount} min</dd></div>
            </dl>
            <RadioGroup<Format>
              label="Format"
              hideLabel
              variant="card"
              value={format}
              onChange={setFormat}
              disabled={busy}
              options={[
                {
                  value: "online",
                  label: "Online, now",
                  description: "Timed online. Your score, your answers and the correct answers as soon as you submit.",
                },
                {
                  value: "pdf",
                  label: "On paper (PDF)",
                  description: PAPER_SHORT,
                },
              ]}
            />
            <p className="text-xs text-fg-muted">A fixed paper ID keeps the same questions in both formats.</p>
            {error?.field === "form" ? (
              <Notice tone="bad" title="The test was not made.">
                {error.text}
              </Notice>
            ) : null}
            <Button type="submit" variant="primary" busy={busy} className="w-full sm:w-auto">
              {format === "online" ? LABELS.startTest : "Create printable test"}
            </Button>
          </div>
        </Panel>
      </form>
    </div>
  );
}

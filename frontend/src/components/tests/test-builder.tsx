"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { BookOpen, ClipboardList, LayoutGrid, Layers, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, type FormEvent } from "react";
import {
  Button,
  Checkbox,
  Combobox,
  Field,
  Input,
  Notice,
  Panel,
  RadioGroup,
  Select,
  Tag,
  focusRing,
  helper as helperCls,
  tapTarget,
  type ComboboxOption,
} from "@/components/ui";
import { errorCode, errorMessage } from "@/lib/api";
import { MINUS, plural } from "@/lib/format";

/** "2,077 questions". */
const nQuestions = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "question" : "questions"}`;
import { createTest, getBankChapters } from "@/lib/tests-api";
import type { MockDifficulty, MockPattern, MockSectionKey, MockTestInput, TestInput, TestObjective } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { DIFFICULTIES, OBJECTIVE_LABEL, PATTERNS, PRACTICE_SECONDS_PER_QUESTION, SUBJECTS, minutes } from "./format";
import { SubjectDot } from "./section-pills";

interface Setup {
  objective: TestObjective;
  pattern: MockPattern;
  subject: MockSectionKey;
  count: string;
  chapters: string[];
  difficulties: MockDifficulty[];
  yearFrom: string;
  yearTo: string;
  outOfSyllabus: boolean;
  seed: string;
  /** null: the suggested title (purpose · pattern or subject · date) until the user edits it. */
  title: string | null;
}

const INITIAL: Setup = {
  objective: "full_mock",
  pattern: "neet",
  subject: "Physics",
  count: "20",
  chapters: [],
  difficulties: [],
  yearFrom: "",
  yearTo: "",
  outOfSyllabus: false,
  seed: "",
  title: null,
};

/** Sections a subject draws from (question_bank.SECTION_KEYS). */
const SECTIONS_OF: Record<MockSectionKey, string[]> = {
  Physics: ["Physics"],
  Chemistry: ["Chemistry"],
  Botany: ["Botany"],
  Zoology: ["Zoology"],
  Biology: ["Botany", "Zoology", "Biology"],
};

const toInt = (text: string) => {
  const n = Number(text.trim());
  return text.trim() && Number.isInteger(n) ? n : null;
};

type Errors = Partial<Record<"count" | "chapters" | "years" | "seed" | "form", string>>;

/** The request, or the errors to show next to the fields. */
function buildInput(s: Setup, available: number | null): { input: MockTestInput } | { errors: Errors } {
  const errors: Errors = {};
  const input: MockTestInput = { include_out_of_syllabus: s.outOfSyllabus };
  if (s.objective === "full_mock" || s.objective === "baseline") {
    input.pattern = s.pattern;
  } else {
    const count = toInt(s.count);
    if (count === null || count < 5 || count > 50) errors.count = "Enter a whole number from 5 to 50.";
    else if (available !== null && count > available && !s.difficulties.length && !s.yearFrom && !s.yearTo) {
      errors.count = `${s.chapters.length === 1 ? s.chapters[0] : "These chapters"} ${s.chapters.length === 1 ? "has" : "have"} ${available}: lower the count or add a chapter.`;
    } else input.blueprint = { [s.subject]: count };
    if (s.chapters.length) input.chapters = s.chapters;
    if (s.difficulties.length) input.difficulties = s.difficulties;
  }
  if (s.yearFrom.trim() || s.yearTo.trim()) {
    const from = s.yearFrom.trim() ? toInt(s.yearFrom) : 1900;
    const to = s.yearTo.trim() ? toInt(s.yearTo) : 2100;
    if (from === null || to === null || from > to)
      errors.years = "Enter two years with the first not after the second, or leave both empty.";
    else input.years = [from, to];
  }
  if (s.seed.trim()) {
    const seed = toInt(s.seed);
    if (seed === null || seed < 0) errors.seed = "Enter a whole number, 0 or more, or leave it empty.";
    else input.seed = seed;
  }
  return Object.keys(errors).length ? { errors } : { input };
}

/**
 * The institute's test builder (/institute/tests/new): a full mock in an exam pattern, or a practice
 * test by subject, chapters (with how many questions each holds), difficulty and years, with the
 * blueprint shown as it is built in a summary card beside the form (under it below 1101 px). No
 * model call: questions are drawn from the past-paper bank.
 * "Save as draft" keeps the paper and key and opens its page; "Preview online" hands the request
 * to `onTry` (the generator's in-browser test); a failure from either shows beside the buttons. The random seed sits under Advanced.
 * Students build their own tests in components/student/test-builder.tsx.
 */
export function TestBuilder({ onTry, trying = false, initialObjective, initialChapter }: {
  onTry?: (input: MockTestInput) => Promise<void>;
  trying?: boolean;
  initialObjective?: TestObjective;
  initialChapter?: string;
}) {
  const staff = useStaffRoutes();
  const router = useRouter();
  const [s, setS] = useState<Setup>(() => ({
    ...INITIAL,
    objective: initialObjective ?? (initialChapter ? "topic_diagnostic" : INITIAL.objective),
    chapters: initialChapter ? [initialChapter] : [],
  }));
  const [subjectPicked, setSubjectPicked] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const fullPaper = s.objective === "full_mock" || s.objective === "baseline";
  const set = <K extends keyof Setup>(key: K, value: Setup[K]) => setS((prev) => ({ ...prev, [key]: value }));
  const chapters = useAsync(useCallback(() => getBankChapters(s.outOfSyllabus), [s.outOfSyllabus]));

  const inferredSubject = chapters.data?.find((c) => c.chapter === initialChapter && Object.hasOwn(SECTIONS_OF, c.section))?.section as MockSectionKey | undefined;
  const subject = !subjectPicked && inferredSubject ? inferredSubject : s.subject;
  const scopeLoading = Boolean(initialChapter) && !subjectPicked && chapters.loading;
  const sections = SECTIONS_OF[subject];
  const inSubject = (chapters.data ?? []).filter((c) => sections.includes(c.section));
  const byChapter = new Map<string, number>();
  for (const c of inSubject) byChapter.set(c.chapter, (byChapter.get(c.chapter) ?? 0) + c.count);
  const options: ComboboxOption[] = [...byChapter].map(([chapter, count]) => ({
    value: chapter,
    label: chapter,
    meta: nQuestions(count),
  }));
  const chosen = s.chapters.filter((c) => byChapter.has(c) || !chapters.data);
  const available = chapters.data
    ? chosen.length
      ? chosen.reduce((sum, c) => sum + (byChapter.get(c) ?? 0), 0)
      : [...byChapter.values()].reduce((a, b) => a + b, 0)
    : null;
  const count = toInt(s.count);
  const pattern = PATTERNS.find((p) => p.value === s.pattern) ?? PATTERNS[0];

  const autoTitle = [
    OBJECTIVE_LABEL[s.objective],
    fullPaper ? pattern.label.replace(/ \(.*\)$/, "") : chosen.length === 1 ? chosen[0] : subject,
    new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
  ].join(" · ");

  const validCount = count !== null && count >= 5 && count <= 50 ? count : null;
  // The blueprint as it is built: questions, time and the subjects they come from.
  const blueprint: { total: number | null; time: string | null; basis: string; rows: [string, number | null][] } =
    fullPaper
      ? {
          total: pattern.perSection * 4,
          time: minutes(pattern.minutes),
          basis: pattern.label,
          rows: ["Physics", "Chemistry", "Botany", "Zoology"].map((x): [string, number] => [x, pattern.perSection]),
        }
      : {
          total: validCount,
          time: validCount !== null ? minutes(Math.ceil((validCount * PRACTICE_SECONDS_PER_QUESTION) / 60)) : null,
          basis: validCount !== null
            ? `${subject}${chosen.length ? ` from ${chosen.length === 1 ? chosen[0] : plural(chosen.length, "chapter")}` : ""}`
            : `${subject}: choose 5 to 50 questions`,
          rows: [[subject, validCount]],
        };
  const filters = [
    !fullPaper && s.difficulties.length ? s.difficulties.map((d) => d[0].toUpperCase() + d.slice(1)).join(", ") : null,
    s.yearFrom.trim() || s.yearTo.trim() ? `Years ${s.yearFrom.trim() || "any"} to ${s.yearTo.trim() || "any"}` : null,
    s.outOfSyllabus ? "Includes out of syllabus" : null,
  ].filter((x): x is string => Boolean(x));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (scopeLoading) return;
    const built = buildInput({ ...s, subject, chapters: chosen }, available);
    if ("errors" in built) {
      setErrors(built.errors);
      return;
    }
    const { input } = built;
    const request: TestInput = { ...input, title: s.title?.trim() || autoTitle, origin: "staff", objective: s.objective };
    setBusy(true);
    setErrors({});
    try {
      const test = await createTest(request);
      setBusy(false);
      router.push(staff.test(test.id));
    } catch (err) {
      setBusy(false);
      fail(err);
    }
  }

  /** A failed save or preview, shown beside the buttons with what to change. */
  function fail(err: unknown) {
    const message = errorMessage(err);
    setErrors(
      errorCode(err) === "not_enough_questions"
        ? {
            [fullPaper ? "form" : "count"]:
              `${message} Lower the number of questions, or widen the chapters, difficulty or years.`,
          }
        : { form: message },
    );
  }

  async function tryNow() {
    if (scopeLoading || !onTry) return;
    const built = buildInput({ ...s, subject, chapters: chosen }, available);
    if ("errors" in built) {
      setErrors(built.errors);
      return;
    }
    setErrors({});
    try {
      await onTry(built.input);
    } catch (err) {
      fail(err);
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid min-w-0 gap-4 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(250px,26%)] min-[1101px]:items-start"
    >
      <div className="min-w-0 space-y-4">
        <Panel title="Purpose" icon={Layers}>
          <RadioGroup<TestObjective>
            label="Purpose"
            hideLabel
            value={s.objective}
            onChange={(v) => { set("objective", v); setErrors({}); }}
            variant="card"
            columns={3}
            options={[
              { value: "full_mock", label: OBJECTIVE_LABEL.full_mock, description: "The whole paper in an exam pattern." },
              { value: "baseline", label: OBJECTIVE_LABEL.baseline, description: "The whole paper to establish a starting score." },
              { value: "unit_test", label: OBJECTIVE_LABEL.unit_test, description: "5 to 50 questions from a unit's chapters." },
              { value: "topic_diagnostic", label: OBJECTIVE_LABEL.topic_diagnostic, description: "5 to 50 questions to check chosen topics." },
              { value: "reassessment", label: OBJECTIVE_LABEL.reassessment, description: "5 to 50 questions to check improvement." },
              { value: "practice", label: OBJECTIVE_LABEL.practice, description: "5 to 50 questions for focused practice." },
            ]}
          />
        </Panel>

        {fullPaper ? (
          <Panel title="Exam Pattern" icon={LayoutGrid}>
            <RadioGroup<MockPattern>
              label="Pattern"
              hideLabel
              value={s.pattern}
              onChange={(v) => set("pattern", v)}
              variant="card"
              columns={3}
              options={PATTERNS.map((p) => ({
                value: p.value,
                label: <span className="block max-w-[28ch] text-balance">{p.label}</span>,
                description: (
                  <>
                    <span className="block">
                      <span className="whitespace-nowrap tabular-nums">{p.perSection * 4} questions</span>
                      {" · "}<span className="whitespace-nowrap tabular-nums">{minutes(p.minutes)}</span>
                      {" · "}<span className="whitespace-nowrap tabular-nums">{p.perSection} per subject</span>
                    </span>
                    <span className="mt-1 line-clamp-2 text-xs text-fg-muted" title={`As in ${p.papers}`}>
                      As in {p.papers}.
                    </span>
                  </>
                ),
              }))}
            />
          </Panel>
        ) : (
          <Panel title="Questions" icon={BookOpen}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Subject">
                <Select
                  value={subject}
                  onChange={(e) => {
                    setSubjectPicked(true);
                    setS((prev) => ({ ...prev, subject: e.target.value as MockSectionKey, chapters: [] }));
                  }}
                >
                  {SUBJECTS.map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Number of questions"
                helper={
                  validCount !== null
                    ? `${minutes(Math.ceil((validCount * PRACTICE_SECONDS_PER_QUESTION) / 60))}, at 90 seconds a question.`
                    : "5 to 50, at 90 seconds a question."
                }
                error={errors.count}
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={50}
                  value={s.count}
                  onChange={(e) => set("count", e.target.value)}
                />
              </Field>
              <Field
                label="Chapters"
                optional
                className="sm:col-span-2"
                helper={
                  chapters.error && !chapters.data
                    ? "Could not load the chapter list. Leave it empty to draw from the whole subject."
                    : available !== null
                      ? `${nQuestions(available)} ${chosen.length ? "in the chosen chapters" : `in ${subject}`}, before the difficulty and year filters.`
                      : "Leave empty to draw from the whole subject."
                }
                error={errors.chapters}
              >
                <Combobox
                  multiple
                  value={chosen}
                  onChange={(v) => set("chapters", v)}
                  options={options}
                  placeholder={chapters.loading && !chapters.data ? "Loading chapters" : "Type to find a chapter"}
                  noun="chapter"
                  emptyText="No chapter matches"
                  disabled={!chapters.data}
                />
              </Field>
              <fieldset className="min-w-0 sm:col-span-2">
                <legend className="mb-1 text-dense font-bold text-ink-800">Difficulty <span className="font-normal text-fg-muted">(none ticked: any)</span></legend>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  {DIFFICULTIES.map((d) => (
                    <Checkbox
                      key={d}
                      label={d[0].toUpperCase() + d.slice(1)}
                      checked={s.difficulties.includes(d)}
                      onChange={(e) =>
                        set(
                          "difficulties",
                          e.target.checked ? [...s.difficulties, d] : s.difficulties.filter((x) => x !== d),
                        )
                      }
                    />
                  ))}
                </div>
              </fieldset>
            </div>
          </Panel>
        )}

        <Panel title="Options" icon={SlidersHorizontal}>
          <div className="space-y-4">
            <fieldset className="min-w-0">
              <legend className="mb-1 text-dense font-bold text-ink-800">Years of the papers <span className="font-normal text-fg-muted">(optional)</span></legend>
              <div className="grid min-w-0 max-w-sm grid-cols-2 gap-3">
                <Field label="From">
                  <Input
                    type="number"
                    inputMode="numeric"
                    placeholder="1988"
                    value={s.yearFrom}
                    invalid={Boolean(errors.years)}
                    onChange={(e) => set("yearFrom", e.target.value)}
                  />
                </Field>
                <Field label="To">
                  <Input
                    type="number"
                    inputMode="numeric"
                    placeholder="2026"
                    value={s.yearTo}
                    invalid={Boolean(errors.years)}
                    onChange={(e) => set("yearTo", e.target.value)}
                  />
                </Field>
              </div>
              {errors.years ? <p className="mt-1 text-xs font-medium text-danger">{errors.years}</p> : null}
            </fieldset>

            <Checkbox
              label="Include questions now out of the syllabus"
              checked={s.outOfSyllabus}
              onChange={(e) => set("outOfSyllabus", e.target.checked)}
            />

            <Field
              label="Title"
              optional
              className="max-w-xl"
              helper="Suggested from the purpose and date · change it to a name your batch will recognise."
            >
              <Input
                value={s.title ?? autoTitle}
                maxLength={200}
                placeholder="NEET-A weekly test 12"
                onChange={(e) => set("title", e.target.value)}
              />
            </Field>
            <details className="text-sm">
              <summary className={`${tapTarget} ${focusRing} w-fit max-w-full cursor-pointer rounded-tag py-1 text-dense font-medium text-primary hover:text-primary-hover`}>
                Advanced
              </summary>
              <div className="mt-2 max-w-xs">
                <Field
                  label="Random seed"
                  optional
                  helper="The same seed and choices draw the same questions."
                  error={errors.seed}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={s.seed}
                    onChange={(e) => set("seed", e.target.value)}
                  />
                </Field>
              </div>
            </details>
          </div>
        </Panel>
      </div>

      <aside aria-label="Blueprint" className="min-w-0 min-[1101px]:sticky min-[1101px]:top-[calc(var(--shell-top,0px)+1rem)]">
        <Panel title="Test Summary" icon={ClipboardList} tone="plan">
          <div className="space-y-3">
            <div>
              <p className="whitespace-nowrap text-heading tabular-nums">
                <span className="text-figure font-extrabold tracking-[-0.04em] tabular-nums">{blueprint.total ?? "—"}</span>
                <span className="ml-1 text-sm text-fg-muted">questions</span>
              </p>
              <p className="text-dense text-fg-muted [overflow-wrap:anywhere]">
                {blueprint.time ? <><span className="whitespace-nowrap tabular-nums">{blueprint.time}</span>{" · "}</> : null}
                {blueprint.basis}
              </p>
            </div>
            <ul aria-label="Questions by subject" className="grid text-xs">
              {blueprint.rows.map(([name, n]) => (
                <li key={name} className="flex min-w-0 items-center gap-1.5 border-b border-line-soft py-1.5 last:border-b-0">
                  <SubjectDot section={name} />
                  <span className="min-w-0 truncate text-fg" title={name}>{name}</span>
                  <span className="ml-auto shrink-0 whitespace-nowrap font-semibold text-heading tabular-nums">{n ?? "—"}</span>
                </li>
              ))}
            </ul>
            <div>
              <p className="mb-1 text-xs font-semibold text-heading">Marking</p>
              <p className="flex flex-wrap gap-2">
                <Tag tone="ok">+4 correct</Tag>
                <Tag tone="bad">{MINUS}1 wrong</Tag>
                <Tag>0 not answered</Tag>
              </p>
            </div>
            {filters.length ? (
              <p className="flex min-w-0 flex-wrap gap-2" aria-label="Filters">
                {filters.map((f) => <Tag key={f} tone="info" className="min-w-0 max-w-full" title={f}><span className="min-w-0 truncate">{f}</span></Tag>)}
              </p>
            ) : null}
            {errors.form ? (
              <Notice tone="bad" title="The test could not be made.">
                {errors.form}
              </Notice>
            ) : null}
            <div className="grid gap-2">
              <Button type="submit" variant="primary" busy={busy} disabled={trying || scopeLoading} className="w-full">
                Save as draft
              </Button>
              {onTry ? (
                <Button variant="quiet" busy={trying} disabled={busy || scopeLoading} onClick={tryNow} className="w-full underline underline-offset-2" title="Preview this paper online without saving">
                  Preview online
                </Button>
              ) : null}
            </div>
            <p className={helperCls}>
              Next: check the paper and key, then approve.
            </p>
          </div>
        </Panel>
      </aside>
    </form>
  );
}

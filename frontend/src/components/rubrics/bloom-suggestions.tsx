"use client";

import { BrainCircuit, Check, Loader2, X } from "lucide-react";
import { useState } from "react";
import { BloomBadge } from "@/components/shared/bloom-badge";
import { buttonClass, Notice, Panel, Tag } from "@/components/ui";
import { detectBloomLevels, errorCode, errorMessage, errorStatus } from "@/lib/api";
import type { BloomDetection, BloomDetectMode, RubricContent } from "@/lib/types";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; data: BloomDetection; fallback: boolean; selected: Set<number> }
  | { kind: "error"; message: string };

/**
 * "Suggest Bloom levels (AI)" for a saved rubric (FR-3.9). The suggestion never changes the
 * rubric: "Apply selected" writes the levels into the draft, saved through the version flow.
 * Without an Anthropic key (503 ai_not_configured) it falls back to the verb heuristic.
 */
export function BloomSuggestions({
  rubricId,
  content,
  onApply,
  disabled,
}: {
  rubricId: number;
  content: RubricContent;
  onApply: (next: RubricContent, mode: BloomDetectMode) => void;
  disabled?: boolean;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [showAll, setShowAll] = useState(false);

  async function run() {
    setState({ kind: "loading" });
    let fallback = false;
    let data: BloomDetection;
    try {
      try {
        data = await detectBloomLevels(rubricId, { mode: "ai" });
      } catch (err) {
        if (errorCode(err) !== "ai_not_configured" && errorStatus(err) !== 503) throw err;
        fallback = true;
        data = await detectBloomLevels(rubricId, { mode: "heuristic" });
      }
    } catch (err) {
      setState({
        kind: "error",
        message:
          errorCode(err) === "unknown_rubric"
            ? "This answer key is no longer stored - reload the page."
            : errorMessage(err),
      });
      return;
    }
    // Pre-select only questions without a level: a level already on the rubric (often set by faculty)
    // is kept unless someone ticks its row.
    const current = new Map(content.questions.map((q) => [q.question, q.bloom_level ?? null]));
    const selected = new Set(data.levels.filter((t) => !current.get(t.question)).map((t) => t.question));
    setState({ kind: "ready", data, fallback: fallback || data.mode === "heuristic", selected });
  }

  function toggle(question: number) {
    if (state.kind !== "ready") return;
    const selected = new Set(state.selected);
    if (selected.has(question)) selected.delete(question);
    else selected.add(question);
    setState({ ...state, selected });
  }

  function apply() {
    if (state.kind !== "ready") return;
    const byQuestion = new Map(state.data.levels.map((t) => [t.question, t]));
    const source = state.data.mode === "ai" ? "ai" : "heuristic";
    onApply(
      {
        ...content,
        questions: content.questions.map((q) => {
          const tag = byQuestion.get(q.question);
          return tag && state.selected.has(q.question) ? { ...q, bloom_level: tag.level, bloom_source: source } : q;
        }),
      },
      state.data.mode,
    );
    setState({ kind: "idle" });
  }

  const current = new Map(content.questions.map((q) => [q.question, q]));

  return (
    <Panel title="Bloom Suggestions" icon={BrainCircuit}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-fg-muted">
          <span className="font-semibold text-heading">Bloom levels (K1-K5).</span> Suggestions never change the
          answer key until you apply them and save a version.
        </p>
        <button
          type="button"
          onClick={() => void run()}
          disabled={disabled || state.kind === "loading"}
          className={buttonClass("secondary", "sm")}
        >
          {state.kind === "loading" ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
          {state.kind === "loading" ? "Analysing the questions (10 to 30 s)…" : "Suggest Bloom levels"}
        </button>
      </div>

      <div aria-live="polite">
        {state.kind === "error" ? (
          <Notice tone="bad" className="mt-2">
            {state.message}
          </Notice>
        ) : null}

        {state.kind === "ready" ? (
          <div className="mt-3 space-y-2">
            <p className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
              <Tag tone={state.fallback ? "warn" : "info"}>
                {state.fallback ? "Rule-based suggestion" : "Suggested"}
              </Tag>
              {state.data.warnings.map((w, i) => (
                <span key={i} className="text-warning">
                  {w}
                </span>
              ))}
            </p>
            <div className="relative overflow-x-auto rounded-control border border-border bg-surface">
              <table className="w-full min-w-[36rem] text-left text-sm">
                <caption className="sr-only">Suggested Bloom levels per question</caption>
                <thead className="bg-table-head text-xs font-bold text-table-head-foreground">
                  <tr>
                    <th scope="col" className="w-12 px-3 py-2">
                      <span className="sr-only">Apply</span>
                    </th>
                    <th scope="col" className="px-2 py-2">Q</th>
                    <th scope="col" className="px-2 py-2">Current</th>
                    <th scope="col" className="px-2 py-2">Suggested</th>
                    <th scope="col" className="px-3 py-2">Rationale</th>
                  </tr>
                </thead>
                <tbody>
                  {(showAll ? state.data.levels : state.data.levels.slice(0, 5)).map((tag) => {
                    const q = current.get(tag.question);
                    return (
                      <tr key={tag.question} className="border-t border-border-soft align-top">
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={state.selected.has(tag.question)}
                            onChange={() => toggle(tag.question)}
                            disabled={!q}
                            aria-label={`Apply ${tag.level} to Q${tag.question}`}
                            className="h-4 w-4 rounded-tag border-border-strong text-primary focus:ring-accent-600"
                          />
                        </td>
                        <td className="px-2 py-2 font-medium text-heading">Q{tag.question}</td>
                        <td className="px-2 py-2">
                          {q?.bloom_level ? (
                            <BloomBadge level={q.bloom_level} source={q.bloom_source} size="sm" />
                          ) : (
                            <span className="text-xs text-fg-muted">Auto</span>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <BloomBadge level={tag.level} source={tag.source} size="sm" />
                        </td>
                        <td className="px-3 py-2 text-xs text-fg-muted">{tag.rationale || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {state.data.levels.length > 5 ? <button type="button" className={buttonClass("secondary", "sm")} onClick={() => setShowAll((value) => !value)} aria-expanded={showAll}>{showAll ? "Show Fewer" : `View All ${state.data.levels.length}`}</button> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setState({ kind: "idle" })}
                className={buttonClass("secondary", "sm")}
              >
                <X className="h-4 w-4" aria-hidden />
                Dismiss
              </button>
              <button
                type="button"
                onClick={apply}
                disabled={state.selected.size === 0}
                className={buttonClass("primary", "sm")}
              >
                <Check className="h-4 w-4" aria-hidden />
                Apply selected ({state.selected.size})
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

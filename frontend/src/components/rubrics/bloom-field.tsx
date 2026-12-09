"use client";

import { BLOOM_LABELS, BLOOM_SOURCE_LABELS, BloomBadge } from "@/components/shared/bloom-badge";
import { field, label } from "@/components/ui";
import type { BloomLevel, RubricQuestion } from "@/lib/types";

const LEVELS: BloomLevel[] = ["K1", "K2", "K3", "K4", "K5"];

/** The shared field and label (components/ui): 44 px with 16 px text on phones. */
const fieldClass = field;
const labelClass = `${label} mb-1 block`;

/**
 * Bloom level (FR-3.9) and concept for one question. "Auto" leaves the level to the server's
 * verb heuristic; picking a level records it as set by faculty.
 */
export function BloomField({
  idPrefix,
  question: q,
  disabled,
  onChange,
}: {
  idPrefix: string;
  question: RubricQuestion;
  disabled?: boolean;
  onChange: (patch: Partial<RubricQuestion>) => void;
}) {
  return (
    <>
      <div className="min-w-0">
        <label htmlFor={`${idPrefix}-bloom`} className={labelClass}>
          Bloom level
        </label>
        <div className="flex items-center gap-2">
          <select
            id={`${idPrefix}-bloom`}
            className={fieldClass}
            value={q.bloom_level ?? ""}
            disabled={disabled}
            onChange={(e) =>
              onChange(
                e.target.value
                  ? { bloom_level: e.target.value as BloomLevel, bloom_source: "faculty" }
                  : { bloom_level: undefined, bloom_source: undefined },
              )
            }
          >
            <option value="">Automatic (from the question&apos;s wording)</option>
            {LEVELS.map((level) => (
              <option key={level} value={level}>
                {level} {BLOOM_LABELS[level]}
              </option>
            ))}
          </select>
          <BloomBadge level={q.bloom_level} source={q.bloom_source} size="sm" className="hidden sm:inline-flex" />
        </div>
        {q.bloom_level && q.bloom_source && q.bloom_source !== "faculty" ? (
          <p className="mt-0.5 text-xs text-fg-muted">{BLOOM_SOURCE_LABELS[q.bloom_source]}</p>
        ) : null}
      </div>
      <div className="min-w-0">
        <label htmlFor={`${idPrefix}-concept`} className={labelClass}>
          Concept <span className="normal-case text-fg-muted">(optional)</span>
        </label>
        <input
          id={`${idPrefix}-concept`}
          className={fieldClass}
          value={q.concept ?? ""}
          maxLength={200}
          disabled={disabled}
          onChange={(e) => onChange({ concept: e.target.value })}
          placeholder={(q.chapter ?? "").trim() || q.topic || "chapter or topic"}
        />
      </div>
    </>
  );
}

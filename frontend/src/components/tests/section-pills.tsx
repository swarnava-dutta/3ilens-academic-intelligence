import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Subject colours follow the entity: Physics 1, Chemistry 2, Botany or Biology 3, Zoology 4. */
const SERIES: Record<string, string> = {
  physics: "series-1",
  chemistry: "series-2",
  botany: "series-3",
  biology: "series-3",
  zoology: "series-4",
};

/** Literal classes, so Tailwind sees them. */
const DOT: Record<string, string> = {
  "series-1": "bg-series-1",
  "series-2": "bg-series-2",
  "series-3": "bg-series-3",
  "series-4": "bg-series-4",
  "series-context": "bg-series-context",
};

/** The theme colour name of a section's subject ("Physics" -> series-1); any other section gets the context colour. */
export function subjectColor(section: string): string {
  return SERIES[section.trim().toLowerCase().split(/[\s(,:-]/)[0]] ?? "series-context";
}

/** The background class of a section's subject ("Physics" -> bg-series-1). */
export function subjectDot(section: string): string {
  return DOT[subjectColor(section)];
}

/** A small round swatch in the section's subject colour (decorative: the name beside it says the subject). */
export function SubjectDot({ section, className }: { section: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-full", subjectDot(section), className)} />;
}

/** The paper's sections as pills: subject colour, name and question count ("Physics · 45 questions"). */
export function SectionPills({
  sections,
  label = "Sections",
  className,
}: {
  sections: [string, number[]][];
  label?: string;
  className?: string;
}) {
  return (
    <ul aria-label={label} className={cn("flex flex-wrap gap-2", className)}>
      {sections.map(([name, idx]) => (
        <li
          key={name}
          title={`${name} · ${plural(idx.length, "question")}`}
          className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-tag border border-line bg-surface px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-heading"
        >
          <SubjectDot section={name} />
          <span className="min-w-0 truncate">{name}</span>
          <span className="shrink-0 font-normal whitespace-nowrap tabular-nums text-fg-muted">· {plural(idx.length, "question")}</span>
        </li>
      ))}
    </ul>
  );
}

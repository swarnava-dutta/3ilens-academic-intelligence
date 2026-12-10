"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { renderIcon, type IconProp } from "./icon";

export type KpiChangeTone = "ok" | "warn" | "bad" | "neutral";

export interface KpiItem {
  /** Short plain label ("Students at risk"). */
  label: ReactNode;
  /** The figure itself, without its unit ("402"). */
  value: ReactNode;
  /** Short unit beside the figure ("/720", "%", "marks"); longer word units below it. */
  unit?: ReactNode;
  /** Signed change, e.g. "+3 since last test" (use a real minus sign: −). */
  change?: { text: ReactNode; tone?: KpiChangeTone };
  changeTone?: KpiChangeTone;
  caption?: ReactNode;
  captionTone?: KpiChangeTone;
  icon?: IconProp;
  /** Anchor of the panel that explains this figure ("#act-first"). */
  href?: string;
}

const CHANGE_TONE: Record<KpiChangeTone, string> = {
  ok: "text-ok-600",
  warn: "text-warn-700",
  bad: "text-bad-700",
  neutral: "text-fg-muted",
};

/** Word units longer than six characters get their own line; short words stay beside the figure. */
const wordUnit = (unit: ReactNode) => typeof unit === "string" && /^[A-Za-z]/.test(unit);

/** A word in place of a figure ("Pre-MVP"): smaller and allowed to wrap, so a phone card never clips it. */
const wordValue = (value: ReactNode) => typeof value === "string" && /[A-Za-z]/.test(value) && !/\d/.test(value);

function Figure({ item, size, labelId }: { item: KpiItem; size: "hero" | "figure"; labelId: string }) {
  const figureId = `${labelId}-figure`;
  const unitIsWord = wordUnit(item.unit);
  const unitOnOwnLine = unitIsWord && typeof item.unit === "string" && item.unit.length > 6;
  const word = wordValue(item.value);
  const body = (
    <>
      <span className={cn("tabular-nums", word ? "break-words" : "whitespace-nowrap")}>
        <span className={cn(word ? "text-xl" : size === "hero" ? "text-hero" : "text-figure", "font-extrabold tracking-[-0.04em]")}>{item.value}</span>
        {item.unit && !unitOnOwnLine ? <span className={unitIsWord ? "ml-1 text-base font-bold text-heading" : "ml-0.5 text-sm font-normal text-fg-muted"}>{item.unit}</span> : null}
      </span>
      {item.unit && unitOnOwnLine ? (
        <span className="block whitespace-nowrap text-xs font-normal text-fg-muted">{item.unit}</span>
      ) : null}
    </>
  );
  // The link is named by its label and figure ("Students at risk 3/3"), and stretches over the
  // whole item so the label and change line are part of one large target.
  return item.href ? (
    <a
      id={figureId}
      href={item.href}
      aria-labelledby={`${labelId} ${figureId}`}
      className="rounded-control text-heading decoration-kpi-icon/45 underline-offset-2 after:absolute after:inset-0 after:rounded-panel after:content-[''] hover:underline focus-visible:underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      {body}
    </a>
  ) : (
    body
  );
}

/**
 * A labelled KPI card with an optional icon and a short caption.
 */
function Item({ item, lead = false, compactIcons = false, className }: { item: KpiItem; lead?: boolean; compactIcons?: boolean; className?: string }) {
  const labelId = useId();
  const caption = item.caption ?? item.change?.text;
  const captionContent = typeof caption === "string" ? caption.replaceAll(" · ", "\u00a0· ") : caption;
  const tone = item.captionTone ?? item.change?.tone ?? item.changeTone ?? "neutral";
  return (
    <div
      data-surface="light"
      className={cn(
        "relative flex min-h-[84px] min-w-0 items-center justify-center gap-2 rounded-panel border border-accent-50 bg-kpi px-2 py-3 text-center text-heading min-[701px]:px-1.5 min-[1101px]:gap-1 min-[1361px]:gap-2",
        // Phones: a fixed-width card in the sideways row, so part of the next card shows.
        "max-sm:w-[clamp(160px,60%,15rem)] max-sm:shrink-0 max-sm:snap-start",
        compactIcons && "min-[1101px]:max-[1499px]:items-start",
        item.href && "min-h-11",
        className,
      )}
    >
      <dt id={labelId} className="sr-only">{item.label}</dt>
      <dd className={cn("flex min-w-0 items-center justify-center gap-2", compactIcons && "min-[1101px]:max-[1499px]:grid min-[1101px]:max-[1499px]:w-full min-[1101px]:max-[1499px]:gap-y-0", compactIcons && (item.icon ? "min-[1101px]:max-[1499px]:grid-cols-[auto_minmax(0,1fr)]" : "min-[1101px]:max-[1499px]:grid-cols-1"))}>
        {item.icon ? <span aria-hidden className={cn("flex size-[30px] shrink-0 items-center justify-center text-kpi-icon [&>svg]:size-[30px]", compactIcons && "min-[1101px]:max-[1499px]:row-start-2 min-[1101px]:max-[1499px]:size-6 min-[1101px]:max-[1499px]:self-center min-[1101px]:max-[1499px]:[&>svg]:size-6")}>{renderIcon(item.icon, "size-[30px] shrink-0")}</span> : null}
        <span className={cn("min-w-0", compactIcons && "min-[1101px]:max-[1499px]:contents")}>
          <span aria-hidden className={cn("mx-auto block max-w-[24ch] text-balance text-xs leading-tight font-bold", compactIcons && "min-[1101px]:max-[1499px]:col-span-full min-[1101px]:max-[1499px]:row-start-1 min-[1101px]:max-[1499px]:min-h-[2.5em] min-[1101px]:max-[1499px]:w-full min-[1101px]:max-[1499px]:max-w-none")}>{item.label}</span>
          <span className={cn("my-1 block", compactIcons && "min-[1101px]:max-[1499px]:row-start-2", compactIcons && (item.icon ? "min-[1101px]:max-[1499px]:col-start-2" : "min-[1101px]:max-[1499px]:col-start-1"))}>
            <Figure item={item} size={lead ? "hero" : "figure"} labelId={labelId} />
          </span>
          {caption !== undefined && caption !== null ? <span className={cn("mx-auto block max-w-[28ch] text-balance text-xs leading-snug", compactIcons && "min-[1101px]:max-[1499px]:col-span-full min-[1101px]:max-[1499px]:row-start-3 min-[1101px]:max-[1499px]:w-full min-[1101px]:max-[1499px]:max-w-none", CHANGE_TONE[tone])}>{captionContent}</span> : null}
        </span>
      </dd>
    </div>
  );
}

/**
 * Gradient summary band with an optional introduction, KPI cards and a line of basis. The existing
 * lead stays the first card; every supporting item is shown. Cards form three columns at tablet
 * widths, two from 640 px, and one row that scrolls sideways below 640 px.
 */
export function KpiBand({
  lead,
  items = [],
  basis,
  label = "Summary",
  intro,
  className,
}: {
  lead?: KpiItem;
  items?: KpiItem[];
  basis?: ReactNode;
  /** Accessible name of the band. */
  label?: string;
  intro?: { title: ReactNode; description?: ReactNode; note?: ReactNode };
  className?: string;
}) {
  const shown = lead ? [lead, ...items] : items;
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  // The row takes a tab stop (for arrow-key scrolling) only while it overflows, i.e. on phones.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setScrolls(el.scrollWidth > el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, [shown.length]);
  return (
    <section
      aria-label={label}
      data-surface="ink"
      className={cn("rounded-band bg-summary p-3.5 text-white [print-color-adjust:exact] max-[1360px]:p-2.5", className)}
    >
      <div className={cn("grid min-w-0 gap-2.5 min-[1101px]:grid-cols-[minmax(14rem,1.45fr)_minmax(0,6fr)] max-[1360px]:gap-1.5", !intro && "min-[1101px]:grid-cols-1")}>
        {intro ? <div className="flex min-w-0 flex-col justify-center px-1 py-1">
          <h2 className="max-w-[24ch] text-balance text-hero font-bold tracking-[-0.7px] text-white min-[1101px]:max-[1360px]:text-xl min-[1361px]:max-[1499px]:text-[22px]">{intro.title}</h2>
          {intro.description ? <p className="mt-1 text-pretty text-dense text-white">{intro.description}</p> : null}
          {intro.note ? <p className="mt-1 text-balance text-xs text-on-ink-muted">{intro.note}</p> : null}
        </div> : null}
        <div ref={scroller} role="group" aria-label={`${label} figures`} tabIndex={scrolls ? 0 : undefined} className="min-w-0 rounded-panel max-sm:snap-x max-sm:snap-mandatory max-sm:overflow-x-auto max-sm:overscroll-x-contain">
          <dl style={{ "--kpi-items": Math.max(shown.length, 1) } as CSSProperties} className="grid min-w-0 grid-cols-2 gap-2 max-sm:flex min-[701px]:grid-cols-3 min-[1101px]:grid-cols-[repeat(var(--kpi-items),minmax(0,1fr))] max-[700px]:[&>*:last-child:nth-child(odd)]:col-span-2">
            {shown.map((item, i) => <Item key={i} item={item} lead={Boolean(lead) && i === 0} compactIcons={shown.length >= 6} />)}
          </dl>
        </div>
      </div>
      {basis ? <p className="mt-2.5 text-xs text-on-ink-muted">{basis}</p> : null}
    </section>
  );
}

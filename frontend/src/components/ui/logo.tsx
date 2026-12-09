import { cn } from "@/lib/utils";

/**
 * Three rising bars with the 3iLens wordmark. `tone` describes the surrounding surface:
 * white text on ink, deep ink text on light. The full lockup includes a tagline on ink;
 * the compact lockup fits a 56 px top bar. Numeric sizes remain available for existing callers.
 */
export function Logo({
  size = "md",
  tone = "ink",
  wordmark = true,
  tagline,
  className,
}: {
  /** Compact top bar, full rail lockup, or a custom mark height in px. */
  size?: "sm" | "md" | number;
  tone?: "ink" | "light";
  wordmark?: boolean;
  tagline?: boolean;
  className?: string;
}) {
  const onInk = tone === "ink";
  const compact = size === "sm";
  const markHeight = typeof size === "number" ? size : compact ? 30 : 44;
  const scale = markHeight / 44;
  const showTagline = tagline ?? (size === "md" && onInk);
  const wordmarkSize = typeof size === "number" ? Math.max(12, Math.round(size * 0.64)) : compact ? 23 : 30;
  const barHeights = compact ? [15, 23, 30] : [20 * scale, 30 * scale, 43 * scale];
  return (
    <span
      role="img"
      aria-label="3iLens"
      className={cn("inline-flex shrink-0 items-center", className)}
      style={{ gap: compact ? 9 : 12 * scale }}
    >
      <span
        aria-hidden="true"
        className="inline-flex shrink-0 items-end"
        style={{ height: markHeight, gap: compact ? 3 : 4 * scale }}
      >
        {["bg-lime", "bg-mint", "bg-highlight"].map((colour, index) => (
          <span
            key={colour}
            className={cn("block shrink-0", colour)}
            style={{ width: compact ? 6 : 9 * scale, height: barHeights[index], borderRadius: 5 * scale }}
          />
        ))}
      </span>
      {wordmark ? (
        <span aria-hidden="true" className="flex min-w-0 flex-col">
          <span
            className={cn("font-bold whitespace-nowrap", onInk ? "text-white" : "text-heading")}
            style={{ fontSize: wordmarkSize, lineHeight: 1.1, letterSpacing: -1 }}
          >
            3iLens
          </span>
          {showTagline ? (
            <span
              className={cn("mt-1 whitespace-nowrap", onInk ? "text-logo-tagline" : "text-fg-muted")}
              style={{ fontSize: 10, lineHeight: 1.35, letterSpacing: -0.1 }}
            >
              Academic Intelligence Platform
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}

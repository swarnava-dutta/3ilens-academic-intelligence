"use client";

import { cn } from "@/lib/utils";
import { Detail } from "./key-insights";

/** The number to highlight in a line: "+62" in the next step, nothing elsewhere. */
function leadOf(line: string, index: number): string | null {
  if (index !== 2) return null;
  const m = /\+\d[\d,]*(?:\.\d+)?/.exec(line);
  return m ? m[0] : null;
}

/**
 * The server's plain summary for the student (score and band, strongest / weakest with the reason,
 * the next step) as a short list of sentences. The report page says each of these in its own panel,
 * so this is for places that need the three lines on their own.
 */
export function InShort({ lines, className }: { lines: string[]; className?: string }) {
  if (!lines.length) return null;
  return (
    <ul aria-label="In short" className={cn("min-w-0 space-y-1.5 print:break-inside-avoid", className)}>
      {lines.map((line, i) => (
        <li key={i} className={cn("text-sm text-fg", i === 2 && "font-medium")}>
          <Detail text={line} lead={leadOf(line, i)} />
        </li>
      ))}
    </ul>
  );
}

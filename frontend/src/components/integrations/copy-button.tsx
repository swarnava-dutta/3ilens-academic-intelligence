"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { btn } from "@/components/ui";
import { cn } from "@/lib/utils";

/** Copies `text` to the clipboard; the button says "Copied" for 2 s. Never logs the text. */
export function CopyButton({
  text,
  label = "Copy",
  className,
  ariaLabel,
}: {
  text: string;
  label?: string;
  className?: string;
  /** Accessible name when several copy buttons sit on one page ("Copy the curl line for /api/..."). */
  ariaLabel?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  async function copy() {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
    }
  }

  const Icon = copied ? Check : Copy;
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={ariaLabel && !copied && !failed ? ariaLabel : undefined}
      className={cn(btn.secondary, "h-auto min-h-11 min-w-11 max-w-full gap-1.5 whitespace-normal px-2.5 py-2 text-left text-xs sm:min-h-9", className)}
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
      <span className="min-w-0 break-words" aria-live="polite" title={copied ? "Copied" : failed ? "Copy failed, select and copy" : label}>{copied ? "Copied" : failed ? "Copy failed, select and copy" : label}</span>
    </button>
  );
}

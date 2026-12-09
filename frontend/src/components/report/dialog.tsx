"use client";

import type { ReactNode } from "react";
import { Dialog } from "@/components/ui/dialog";
import { Notice as BaseNotice } from "@/components/ui/notice";
import { btn, field } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

/**
 * Native <dialog> (showModal): Esc, focus trapping and the backdrop come from the browser.
 * "center" is a modal card; "drawer" is a side sheet on the right.
 * Clicking the backdrop closes it. Never printed. Same as `Dialog` in components/ui.
 */
export function Modal(props: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  variant?: "center" | "drawer";
  size?: "md" | "lg" | "xl";
  className?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return <Dialog {...props} />;
}

export const btnPrimary = btn.primary;
export const btnSecondary = btn.secondary;
/** Older amber button; now the secondary style (amber is reserved for state). */
export const btnAmber = btn.secondary;
/** Multi-line field (textarea or input without a fixed height). */
export const inputClass = cn(field, "h-auto py-2 sm:h-auto");

/** Inline error/notice box used by the action panels (see `Notice` in components/ui). */
export function Notice({
  tone = "error",
  children,
  className,
}: {
  tone?: "error" | "warn" | "info" | "ok";
  children: ReactNode;
  className?: string;
}) {
  return (
    <BaseNotice tone={tone === "error" ? "bad" : tone} className={className}>
      {children}
    </BaseNotice>
  );
}

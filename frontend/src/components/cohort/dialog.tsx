"use client";

import type { ReactNode } from "react";
import { Dialog as BaseDialog } from "@/components/ui/dialog";
import { btn, field } from "@/components/ui/styles";

export { Toast, type ToastMessage } from "@/components/ui/toast";

/**
 * Modal built on the native <dialog> (showModal): Esc, focus trapping and the backdrop come from
 * the browser. Clicking the backdrop closes it. Same as `Dialog` in components/ui.
 */
export function Dialog(props: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  size?: "md" | "lg";
  children: ReactNode;
  footer?: ReactNode;
}) {
  return <BaseDialog {...props} />;
}

export const btnPrimary = btn.primary;
export const btnSecondary = btn.secondary;
export const fieldClass = field;

"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { iconBtn } from "./styles";

/**
 * Modal on the native <dialog> (showModal): Esc, focus trapping and the backdrop come from the
 * browser, and globals.css locks the page scroll while it is open. "center" is a dialog that fades in
 * over 150 ms; "drawer" is a right-hand sheet that slides in over 200 ms (no motion with reduced
 * motion). Clicking the backdrop closes it. Never printed.
 *
 * `eyebrow` is a quiet context line drawn under the title (never above it). `dismissible={false}`
 * keeps it open on Esc and backdrop clicks (while a confirm is being saved).
 */
export function Dialog({
  open,
  onClose,
  title,
  eyebrow,
  description,
  variant = "center",
  size = "md",
  className,
  children,
  footer,
  dismissible = true,
}: {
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
  dismissible?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-surface="light"
      onClose={onClose}
      onCancel={(e) => {
        if (!dismissible) e.preventDefault();
      }}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
      className={cn(
        "bg-surface p-0 text-fg shadow-dialog backdrop:bg-ink-900/53 print:hidden",
        variant === "center"
          ? cn(
              "m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] rounded-[15px] border border-panel-border",
              "transition-opacity duration-150 ease-out starting:open:opacity-0",
              size === "md" ? "max-w-lg" : size === "lg" ? "max-w-2xl" : "max-w-5xl",
            )
          : cn(
              "fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-none w-full max-w-xl rounded-none border-l border-border",
              "transition-transform duration-200 ease-out starting:open:translate-x-full",
            ),
        className,
      )}
    >
      {open ? (
        <div className={cn("flex flex-col", variant === "drawer" ? "h-full" : "max-h-[calc(100dvh-2rem)]")}>
          <div className="flex items-start justify-between gap-3 border-b border-line bg-dialog-head px-[18px] py-[15px]">
            <div className="min-w-0">
              <h2 id={titleId} className="text-xl font-bold tracking-[-0.02em] text-heading">
                {title}
              </h2>
              {eyebrow ? <p className="mt-0.5 text-dense text-fg-muted">{eyebrow}</p> : null}
              {description ? <div className="mt-1 text-sm text-fg-muted">{description}</div> : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={!dismissible}
              className={cn(iconBtn, "-mt-1 -mr-2")}
              aria-label="Close"
            >
              <X className="size-4" strokeWidth={1.75} aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-[18px]">{children}</div>
          {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-line-soft px-[18px] py-3 [&>div]:w-full">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/**
 * A dialog that asks before an action: release, revoke, submit a test. The body says what will
 * happen (for a test: how many questions are answered, unanswered and marked); the confirm button
 * names the action ("Submit test", "Revoke release"). `tone="danger"` only for a destructive action.
 * While `busy` the confirm button shows a spinner and the dialog cannot be dismissed; `error` shows
 * what failed under the body, and the dialog stays open to try again.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  body,
  confirmLabel,
  cancelLabel = "Cancel",
  tone = "primary",
  onConfirm,
  busy = false,
  error,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  onConfirm: () => void;
  busy?: boolean;
  error?: ReactNode;
}) {
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onClose}
      dismissible={!busy}
      title={title}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button variant={tone === "danger" ? "danger" : "primary"} busy={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      {body ? <div className="text-sm text-fg">{body}</div> : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}

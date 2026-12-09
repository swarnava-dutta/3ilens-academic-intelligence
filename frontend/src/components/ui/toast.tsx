"use client";

import Link from "next/link";
import { CircleCheck, CircleX, Info, X } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

export type ToastMessage = {
  kind: "success" | "error";
  message: string;
  /** onClick runs as well (e.g. scroll the tab it opens into view). */
  action?: { label: string; href: string; onClick?: () => void };
};

export type ToastTone = "success" | "error" | "info";

export interface ToastOptions {
  tone?: ToastTone;
  message: ReactNode;
  /** A link ("Open report") or a button ("Undo"). */
  action?: { label: string; href?: string; onClick?: () => void };
  /** Milliseconds; defaults to 4 s (errors 7 s). */
  duration?: number;
}

/** How long a toast stays; errors stay longer to be read. */
const TOAST_MS: Record<ToastTone, number> = { success: 4_000, info: 4_000, error: 7_000 };

/** At most this many toasts show at once; a newer one pushes the oldest out. */
const MAX_TOASTS = 3;

const TONE_ICON = {
  success: <CircleCheck className="mt-0.5 size-4 shrink-0 text-success-on-ink" strokeWidth={1.75} aria-hidden />,
  error: <CircleX className="mt-0.5 size-4 shrink-0 text-danger-on-ink" strokeWidth={1.75} aria-hidden />,
  info: <Info className="mt-0.5 size-4 shrink-0 text-secondary-muted" strokeWidth={1.75} aria-hidden />,
} as const;

const actionCls = "inline-flex min-h-11 items-center rounded-control font-semibold text-white underline decoration-ring-on-ink/60 underline-offset-2 hover:no-underline focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-0";

/**
 * One navy toast card. It closes itself after `duration`; the countdown waits while the pointer is
 * over it or focus is inside it, so a keyboard user can reach its action.
 */
function ToastCard({
  tone,
  message,
  action,
  duration,
  onClose,
  live,
  restartOn,
}: {
  tone: ToastTone;
  message: ReactNode;
  action?: ToastOptions["action"];
  duration: number;
  onClose: () => void;
  /** The standalone Toast announces itself; inside the provider the stack's live region does. */
  live: boolean;
  /** A new value restarts the countdown (the standalone Toast handed a new message object). */
  restartOn?: unknown;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const held = hovered || focused;
  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(onClose, duration);
    return () => window.clearTimeout(timer);
  }, [held, duration, onClose, restartOn]);

  const ownRole = live ? (tone === "error" ? "alert" : "status") : tone === "error" ? "alert" : undefined;
  return (
    <div
      role={ownRole}
      data-surface="ink"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-[9px] bg-toast py-3 pr-2 pl-4 text-sm text-white shadow-overlay"
    >
      {TONE_ICON[tone]}
      <p className="min-w-0 flex-1">
        {message}
        {action ? (
          <>
            {" "}
            {action.href ? (
              <Link
                href={action.href}
                scroll={false}
                onClick={() => {
                  action.onClick?.();
                  onClose();
                }}
                className={actionCls}
              >
                {action.label}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  action.onClick?.();
                  onClose();
                }}
                className={actionCls}
              >
                {action.label}
              </button>
            )}
          </>
        ) : null}
      </p>
      <button
        type="button"
        onClick={onClose}
        className="-my-2.5 grid size-11 shrink-0 place-items-center rounded-control text-secondary-muted transition-colors duration-150 hover:bg-white/10 hover:text-white focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus sm:-my-2 sm:size-9"
        aria-label="Dismiss"
      >
        <X className="size-4" strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}

/** Bottom right on desktop, inset across the phone width with room for the safe area. */
const stackCls =
  "pointer-events-none fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md flex-col items-stretch gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:mx-0 sm:w-[min(28rem,calc(100vw-2.5rem))] print:hidden";

/**
 * A single controlled toast that a page keeps in its own state (older pages). New code calls
 * `useToast()` under a ToastProvider instead.
 */
export function Toast({ toast, onClose }: { toast: ToastMessage | null; onClose: () => void }) {
  if (!toast) return null;
  return (
    <div className={stackCls}>
      {/* Keyed by the message object, so a new toast restarts its countdown and hover state. */}
      <ToastCard
        key={`${toast.kind}:${toast.message}`}
        tone={toast.kind}
        message={toast.message}
        action={toast.action}
        duration={TOAST_MS[toast.kind]}
        onClose={onClose}
        live
        restartOn={toast}
      />
    </div>
  );
}

type ToastApi = {
  /** Shows a toast; returns its id. */
  toast: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
};

const ToastContext = createContext<ToastApi | null>(null);

/**
 * Holds the toasts for an area (the student and institute layouts mount it once). Up to three show
 * at a time, newest at the bottom, inside one polite live region; errors also carry role="alert".
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<(ToastOptions & { id: number })[]>([]);
  const next = useRef(0);

  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const toast = useCallback((options: ToastOptions) => {
    next.current += 1;
    const id = next.current;
    setItems((list) => [...list, { ...options, id }].slice(-MAX_TOASTS));
    return id;
  }, []);
  const api = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext value={api}>
      {children}
      <div aria-live="polite" aria-relevant="additions" className={stackCls}>
        {items.map((t) => {
          const tone = t.tone ?? "success";
          return (
            <ToastCard
              key={t.id}
              tone={tone}
              message={t.message}
              action={t.action}
              duration={t.duration ?? TOAST_MS[tone]}
              onClose={() => dismiss(t.id)}
              live={false}
            />
          );
        })}
      </div>
    </ToastContext>
  );
}

const noop: ToastApi = {
  toast: () => {
    if (process.env.NODE_ENV !== "production") console.warn("useToast() is outside a ToastProvider; the toast was not shown.");
    return 0;
  },
  dismiss: () => {},
};

/** `const { toast } = useToast(); toast({ tone: "success", message: "Report released." })`. */
export function useToast(): ToastApi {
  return useContext(ToastContext) ?? noop;
}

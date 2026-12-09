import { CircleCheck, CircleX, Info, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type NoticeTone = "info" | "ok" | "warn" | "bad";

const TONES: Record<NoticeTone, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: "border-l-notice-info bg-accent-50", icon: "text-accent-800", Icon: Info },
  ok: { box: "border-l-ok-500 bg-ok-50/50", icon: "text-ok-600", Icon: CircleCheck },
  warn: { box: "border-l-notice-warn bg-warn-50/60", icon: "text-warn-700", Icon: TriangleAlert },
  bad: { box: "border-l-bad-600 bg-bad-50", icon: "text-bad-700", Icon: CircleX },
};

/**
 * Tinted notice with a tone stripe, a state icon and an optional action.
 */
export function Notice({
  tone = "info",
  title,
  action,
  className,
  children,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const t = TONES[tone];
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={cn("flex flex-wrap items-start gap-2.5 rounded-control border-l-[3px] px-3 py-2.5 text-dense leading-[1.55] text-fg", t.box, className)}
    >
      <t.Icon className={cn("mt-0.5 size-4 shrink-0", t.icon)} strokeWidth={1.75} aria-hidden />
      <div className="min-w-0 flex-1 break-words">
        {title ? <p className="font-bold">{title}</p> : null}
        {children}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

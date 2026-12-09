import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { tag, type Tone } from "./styles";

/**
 * Compact status pill (tone-50 background, tone text). Use one only when it changes what the user
 * does; pass an icon (CircleCheck, TriangleAlert, CircleX) when the state must not rely on colour.
 */
export function Tag({
  tone = "neutral",
  icon: Icon,
  title,
  className,
  children,
}: {
  tone?: Tone;
  icon?: LucideIcon;
  title?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span title={title ?? (typeof children === "string" || typeof children === "number" ? String(children) : undefined)} className={cn(tag(tone), className)}>
      {Icon ? <Icon className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden /> : null}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

import type { ComponentProps, ReactNode } from "react";
import { ChartNoAxesColumn, type LucideIcon } from "lucide-react";
import { panel, td, th } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

/** Table cell classes shared by the cohort tables (`th` / `td` in components/ui). */
export const TH = th;
export const TD = cn(td, "align-top text-fg");

/** White panel with 16 px padding (prefer `Panel` from components/ui in new code). */
export function Card({ className, children, ...props }: ComponentProps<"section">) {
  return (
    <section className={cn(panel, "p-4", className)} {...props}>
      {children}
    </section>
  );
}

export function CardHeader({
  id,
  title,
  subtitle,
  action,
  icon: Icon = ChartNoAxesColumn,
  className,
}: {
  id: string;
  icon?: LucideIcon;
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-border-soft pb-1.5", className)}>
      <div className="min-w-0">
        <h2 id={id} className="flex items-center gap-2 text-base font-bold tracking-[-0.02em] text-heading">
          <Icon aria-hidden className="size-5 shrink-0 text-kpi-icon" />
          {title}
        </h2>
        {subtitle ? <p className="mt-0.5 text-dense text-fg-muted">{subtitle}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

import { isValidElement, useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { panel } from "./styles";
import { renderIcon, type IconProp } from "./icon";

/**
 * Gradient panel with an icon-titled header and optional actions. `flush` drops the body padding
 * for a table; `tone` selects the plan, warning or information surface.
 */
export function Panel({
  id,
  titleId,
  title,
  description,
  action,
  actions,
  icon,
  tone = "default",
  flush = false,
  className,
  bodyClassName,
  children,
}: {
  /** Id of the section (an anchor target). */
  id?: string;
  /** Id of the title; generated when omitted. */
  titleId?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  actions?: ReactNode;
  icon?: IconProp;
  tone?: "default" | "plan" | "warn" | "info";
  flush?: boolean;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}) {
  const generated = useId();
  const headingId = titleId ?? `${generated}-title`;
  const hasBody = children !== undefined && children !== null && children !== false;
  const bodyHidden = isValidElement<{ hidden?: boolean }>(children) && children.props.hidden === true;
  return (
    <section id={id} aria-labelledby={headingId} className={cn(panel, tone === "plan" && "bg-panel-plan", tone === "warn" && "border-panel-warn-border bg-none bg-panel-warn", tone === "info" && "bg-none bg-panel-info", className)}>
      <div className={cn("mx-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 pt-3 sm:mx-4 sm:pt-4 min-[1101px]:mx-[11px] min-[1101px]:pt-2.5", hasBody && !bodyHidden ? "mb-2.5 border-b border-line-soft pb-1.5" : "pb-3 sm:pb-4 min-[1101px]:pb-2.5")}>
        <div className="min-w-0">
          <h3 id={headingId} className="flex min-w-0 items-start gap-2 text-balance text-base font-bold tracking-[-0.02em] text-heading">
            {icon ? <span aria-hidden className="mt-0.5 flex size-5 shrink-0 self-start items-center justify-center text-kpi-icon [&>svg]:size-5">{renderIcon(icon, "size-5 shrink-0")}</span> : null}
            <span className="min-w-0 max-w-[56ch] text-balance">{title}</span>
          </h3>
          {description ? <div className="mt-0.5 text-dense text-fg-muted">{description}</div> : null}
        </div>
        {action || actions ? <div className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 self-start text-sm max-sm:basis-full max-sm:pt-1">{action}{actions}</div> : null}
      </div>
      {hasBody ? (
        <div hidden={bodyHidden || undefined} className={cn(flush ? "min-w-0 [--table-phone-inset:12px]" : "min-w-0 px-3 pb-3 sm:px-4 sm:pb-4 min-[1101px]:px-[11px] min-[1101px]:pb-2.5 [--table-phone-inset:0px]", bodyClassName)}>{children}</div>
      ) : null}
    </section>
  );
}

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { PageHeader, Panel, focusRing } from "@/components/ui";
import { cn } from "@/lib/utils";

export interface HelpSection {
  /** Anchor id ("#grade"). */
  id: string;
  title: string;
  /** Compact label for the jump link; the full title remains available. */
  short?: string;
  /** Icon beside the title and in the "On this page" list. */
  icon?: LucideIcon;
  /** One line under the title. */
  description?: ReactNode;
  children: ReactNode;
  /** Links to the pages the section is about ("Open Intake"), under the content. */
  actions?: ReactNode;
  /** Takes the full row of the grid (a long list such as the questions). */
  wide?: boolean;
}

/**
 * In-app help: the page title, an "On this page" row of jump links (each with its section's icon),
 * then one icon-titled panel per topic, two to a row from 1100 px and one on smaller screens, so
 * reading and tab order match the screen.
 */
export function HelpLayout({
  title = "Help",
  description,
  sections,
}: {
  title?: ReactNode;
  description: ReactNode;
  sections: readonly HelpSection[];
}) {
  // Two panels to a row: with an odd count of half-width panels, the last one takes the full row.
  const half = sections.filter((s) => !s.wide);
  const lastHalf = half.length % 2 === 1 ? half[half.length - 1].id : null;
  return (
    <div className="flex min-w-0 w-full flex-col">
      <PageHeader title={title} description={description} />
      <nav aria-label="On this page" className="mb-3">
        <h2 className="sr-only">On this page</h2>
        <ul className="flex flex-wrap gap-2">
          {sections.map((s) => {
            const Icon = s.icon;
            return (
              <li key={s.id} className="min-w-0 max-w-full shrink-0">
                <a
                  href={`#${s.id}`}
                  title={s.title}
                  className={cn(
                    "flex min-h-11 min-w-0 max-w-full items-center gap-2 whitespace-nowrap rounded-control border border-border bg-sunken px-3 py-2 text-dense font-semibold text-heading transition-colors duration-150 ease-out hover:border-info/50 hover:bg-primary-soft sm:min-h-10",
                    focusRing,
                  )}
                >
                  {Icon ? <Icon className="size-4 shrink-0 text-info" strokeWidth={1.75} aria-hidden /> : null}
                  <span className="min-w-0 truncate">{s.short ?? s.title}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="grid min-w-0 grid-cols-1 gap-3 min-[1101px]:grid-cols-2">
        {sections.map((s) => (
          <Panel
            key={s.id}
            id={s.id}
            titleId={`${s.id}-title`}
            title={<span className="min-w-0 max-w-[32ch] text-balance">{s.title}</span>}
            icon={s.icon}
            description={s.description}
            className={cn("flex scroll-mt-20 flex-col lg:scroll-mt-6", (s.wide || s.id === lastHalf) && "min-[1101px]:col-span-2")}
            bodyClassName="flex flex-1 flex-col gap-3"
          >
            <div className={cn("flex min-w-0 w-full flex-col gap-3 text-sm leading-relaxed text-fg [overflow-wrap:anywhere]", !s.wide && "max-w-[52rem]")}>
              {s.children}
            </div>
            {s.actions ? <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-border-soft pt-3">{s.actions}</div> : null}
          </Panel>
        ))}
      </div>
    </div>
  );
}

/** Numbered steps, each number in a small green badge (the demo's plan list). */
export function Steps({ children }: { children: ReactNode }) {
  return (
    <ol className="space-y-2.5 [counter-reset:help-step] [&>li]:relative [&>li]:pl-8 [&>li]:[counter-increment:help-step] [&>li]:before:absolute [&>li]:before:top-0 [&>li]:before:left-0 [&>li]:before:grid [&>li]:before:size-6 [&>li]:before:place-items-center [&>li]:before:rounded-full [&>li]:before:bg-ok-50 [&>li]:before:text-xs [&>li]:before:font-bold [&>li]:before:text-ok-600 [&>li]:before:content-[counter(help-step)]">
      {children}
    </ol>
  );
}

/** A plain bulleted list. */
export function Points({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn("list-disc space-y-2 pl-5 marker:text-kpi-icon", className)}>{children}</ul>;
}

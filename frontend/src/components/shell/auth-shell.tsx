import { Info } from "lucide-react";
import type { ReactNode } from "react";
import { RolePanel } from "@/components/auth/role-tabs";
import { REPORT_SLIDE, ShowcaseSlide } from "@/components/auth/showcase";
import { Brand } from "@/components/shell/brand";
import { cn } from "@/lib/utils";
import "@/components/auth/auth.css";

/**
 * Frame of the signed-out pages (sign in, demo sign-up, not found, errors), in the app's own frame.
 *
 * From 1024 px: the navy rail on the left (36% of the width, 380 to 540 px, sticky at full height)
 * holds the logo with its tagline, then `panel` (a headline, the illustration and three points) and a
 * quiet demo note at its foot. The page sits beside it on the canvas as one white panel on a 480 px
 * axis, with `corner` (the link to the other auth page) above it.
 * Below 1024 px the rail is a navy top bar with the logo (and, at 700 px and below, the headline), the
 * page follows, and `panel` comes last as a navy band. The logo comes first in the DOM at every width,
 * so the focus order follows the screen.
 *
 * `panel` is the rail's content (a ShowcaseSlide, or RoleShowcase on /login and /signup); it defaults
 * to the student slide. `tabs` (RoleTabs) sits at the top of the white panel, and the heading and
 * everything under it become the panel those tabs control (it needs the page's RoleProvider).
 */
export function AuthShell({
  title,
  description,
  corner,
  panel,
  tabs,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  corner?: ReactNode;
  panel?: ReactNode;
  tabs?: ReactNode;
  children?: ReactNode;
}) {
  const slide = panel ?? <ShowcaseSlide slide={REPORT_SLIDE} />;
  const body = (
    <>
      <h1 className="text-[1.625rem]/[1.2] font-bold tracking-[-0.025em] text-balance text-heading">{title}</h1>
      {description ? <div className="mt-1.5 text-sm text-pretty text-fg-muted">{description}</div> : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </>
  );
  return (
    <div className="auth-root flex min-h-dvh flex-1 flex-col bg-app lg:grid lg:grid-cols-[clamp(380px,36vw,540px)_minmax(0,1fr)]">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-control bg-surface px-3 py-2 text-sm font-medium text-primary-hover shadow-overlay focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* The rail from 1024 px; the top bar below it. */}
      <div
        data-surface="ink"
        className={cn(
          "min-w-0 bg-rail text-secondary-foreground print:hidden",
          "lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-y-auto lg:px-[22px] lg:pt-3 lg:pb-[22px]",
        )}
      >
        <div className="flex h-14 items-center px-4 sm:px-6 lg:hidden">
          <Brand href="/" size="sm" />
        </div>
        <div className="auth-compact px-4 pb-4 sm:px-6 min-[701px]:hidden">{slide}</div>
        <div className="mb-6 hidden shrink-0 lg:block">
          <Brand href="/" size="md" />
        </div>
        <aside aria-label="What 3iLens does" className="hidden min-h-0 min-w-0 lg:mb-6 lg:flex lg:flex-1 lg:flex-col">
          {slide}
        </aside>
        <DemoNote className="hidden shrink-0 lg:flex" />
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="mx-auto flex w-full max-w-[528px] flex-1 flex-col px-4 sm:px-6">
          <div className="flex min-h-14 items-center justify-end pt-1 lg:min-h-20 lg:pt-4">
            {corner ? <p className="flex items-center gap-1.5 text-sm text-fg-muted">{corner}</p> : null}
          </div>
          <main
            id="main-content"
            tabIndex={-1}
            className="mb-12 rounded-panel border border-panel-border bg-panel p-5 shadow-panel outline-none sm:p-7 lg:mb-16"
          >
            {tabs ? (
              <>
                {tabs}
                <RolePanel>{body}</RolePanel>
              </>
            ) : (
              body
            )}
          </main>
        </div>

        <aside
          aria-label="What 3iLens does"
          data-surface="ink"
          className="auth-band bg-rail px-4 pt-8 pb-10 text-secondary-foreground sm:px-6 lg:hidden print:hidden"
        >
          <div className="mx-auto max-w-[480px] min-[701px]:max-w-[720px]">
            {slide}
            <DemoNote className="mt-7 flex" />
          </div>
        </aside>
      </div>
    </div>
  );
}

/** The quiet note under the showcase: this is a demo, with demo accounts. */
function DemoNote({ className }: { className?: string }) {
  return (
    <p className={cn("items-start gap-2 border-t border-white/10 pt-4 text-xs text-secondary-muted", className)}>
      <Info className="mt-px size-3.5 shrink-0" strokeWidth={2} aria-hidden />
      Demo version: demo accounts, local data, WhatsApp delivery simulated.
    </p>
  );
}

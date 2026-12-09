import { Menu } from "lucide-react";
import { PanelSkeleton } from "@/components/ui";
import { Brand } from "./brand";
import type { StaffBase } from "@/lib/staff-routes";

/**
 * What an area shows while its session is read (the static shell under cacheComponents): the navy
 * rail at 1024 px and wider or the top bar below, and a loading panel. Same geometry as AppShell, so
 * nothing moves when the page arrives.
 */
export function ShellSkeleton({ base }: { base?: StaffBase } = {}) {
  return (
    <>
      <div data-surface="ink" aria-hidden className="fixed inset-y-0 left-0 z-40 hidden w-[clamp(190px,14.6vw,242px)] bg-rail lg:block print:hidden">
        <div className="flex h-full min-h-0 flex-col px-[11px] pt-3 pb-[22px]">
          <div className="mb-6 flex shrink-0 items-center px-1">
            <Brand href={base} size="md" />
          </div>
          <div className="mb-6 flex shrink-0 items-center gap-2.5 rounded-panel border border-profile-border bg-white/5 px-2.5 py-[13px]">
            <span className="size-[46px] shrink-0 rounded-full border-2 border-accent-50 bg-avatar" />
            <div className="grid flex-1 gap-2">
              <span className="h-4 w-24 rounded-control bg-white/15" />
              <span className="h-3 w-full rounded-control bg-white/10" />
            </div>
          </div>
          <div className="mb-6 -mx-1.5 min-h-0 flex-1 overflow-hidden p-1.5">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="flex min-h-12 items-center gap-[15px] border-b border-white/12 px-3.5 py-[13px]">
                <span className="size-[22px] rounded-control bg-white/10" />
                <span className="h-3 w-28 rounded-control bg-white/10" />
              </div>
            ))}
          </div>
          <div className="mt-auto grid shrink-0 gap-[9px] rounded-panel border border-target-border bg-white/4 p-3.5">
            <span className="h-4 w-36 rounded-control bg-white/15" />
            <span className="h-3 w-28 rounded-control bg-white/10" />
            <span className="h-3 w-20 rounded-control bg-white/10" />
            <p className="text-xs text-pretty text-secondary-muted">Proof of concept: demo <span className="whitespace-nowrap">sign-in</span>, local data, WhatsApp delivery simulated.</p>
          </div>
        </div>
      </div>
      <div data-surface="ink" aria-hidden className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between gap-3 bg-rail px-3 text-white lg:hidden print:hidden">
        <Brand href={base} size="sm" />
        <span className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-control border border-white/30 bg-white/8 px-2.5 text-sm font-semibold">
          <Menu className="size-5" strokeWidth={1.75} />Menu
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col bg-app lg:pl-[var(--shell-left)] print:pl-0">
        <div className="mx-auto w-full max-w-app flex-1 px-gutter py-3">
          <div aria-hidden className="mb-[18px] flex min-h-[54px] items-center justify-between gap-3 max-[700px]:flex-col max-[700px]:items-stretch">
            <div className="grid gap-2">
              <span className="h-7 w-48 rounded-control bg-line" />
              <span className="h-4 w-60 rounded-control bg-line-soft" />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="h-11 w-28 rounded-panel border border-line bg-surface/60" />
              <span className="size-11 rounded-full border border-line bg-surface/60" />
              <span className="size-11 rounded-full border border-line bg-surface/60" />
            </div>
          </div>
          <PanelSkeleton rows={6} label="Loading your page" />
        </div>
      </div>
    </>
  );
}


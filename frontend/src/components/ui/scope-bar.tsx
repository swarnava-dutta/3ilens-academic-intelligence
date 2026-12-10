"use client";

import { Download, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Menu, type MenuEntry } from "./menu";

/** Page scope controls. Branch is provided once by the owner shell. */
export function ScopeBar({
  batch,
  paper,
  children,
  onRefresh,
  refreshing = false,
  updatedAt,
  exports,
  exportDisabled = false,
  className,
}: {
  /** Existing ui Select controls; their options and handlers remain owned by the page. */
  batch?: ReactNode;
  paper?: ReactNode;
  children?: ReactNode;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  /** ISO timestamp, or an already formatted hh:mm from the page's last successful fetch. */
  updatedAt?: string | null;
  /** Existing CSV, print and share actions, plus any page-specific exports. */
  exports?: readonly MenuEntry[];
  exportDisabled?: boolean;
  className?: string;
}) {
  const date = updatedAt ? new Date(updatedAt) : null;
  const time = date && !Number.isNaN(date.getTime())
    ? date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : updatedAt;
  return (
    <div role="group" aria-label="Scope and exports" className={cn("mb-3 flex min-w-0 flex-wrap items-end gap-3 rounded-panel border border-border bg-surface p-3 shadow-panel print:hidden", className)}>
      {batch ? <label className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1 sm:max-w-60"><span className="text-xs font-semibold text-heading">Batch</span>{batch}</label> : null}
      {paper ? <label className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1 sm:max-w-80"><span className="text-xs font-semibold text-heading">Paper</span>{paper}</label> : null}
      {children}
      <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
        {onRefresh ? <Button variant="quiet" icon={RefreshCw} className="min-h-11" onClick={() => void onRefresh()} busy={refreshing} aria-label={time ? `Refresh data, last updated ${time}` : "Refresh data"} title="Refresh data">
          {time ? `Updated ${time}` : "Refresh"}
        </Button> : time ? <span className="py-3 text-xs text-fg-muted">Updated {time}</span> : null}
        {exports?.length ? <Menu label="Export" icon={Download} items={exports} disabled={exportDisabled} align="end" buttonClassName="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-control border border-border bg-control px-3 text-sm font-medium text-heading transition-colors hover:border-border-strong hover:bg-surface focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:cursor-not-allowed disabled:opacity-50" /> : null}
      </div>
    </div>
  );
}

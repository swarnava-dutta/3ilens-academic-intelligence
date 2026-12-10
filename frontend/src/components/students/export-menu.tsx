"use client";

import { Download, FileArchive, FileDown, FileSpreadsheet, MessageCircle } from "lucide-react";
import { menuItem, Popover } from "@/components/shared/popover";
import { useOwnerScope } from "@/components/shell/branch-scope";
import { btn } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

/** An export: a download link or a click, with an optional count; a string says why it is off on this page. */
export type ExportItem = { href: string; note?: string } | { onClick: () => void; note?: string } | string;
export type ExportItems = Record<(typeof ITEMS)[number][0], ExportItem>;

/** One order on every page. */
const ITEMS = [
  ["csv", "Cohort CSV", FileSpreadsheet],
  ["pdf", "Cohort PDF", FileDown],
  ["zip", "Student reports (ZIP)", FileArchive],
  ["whatsapp", "Share on WhatsApp (simulated)", MessageCircle],
] as const;

/** What the exports cover, in plain words: "NEET-A · latest papers", "Salt Lake · all batches · all papers". */
export function useExportScope(batch: string | null, paper: string, branchId: number | null): string {
  const { branches } = useOwnerScope();
  const branch = batch === null && branchId !== null ? (branches.find((b) => b.id === branchId)?.name ?? `Branch ${branchId}`) : null;
  return [branch, batch ?? (branch ? "all batches" : "All batches"), paper].filter(Boolean).join(" · ");
}

/** The export rows, each with its scope (or why it is off); also used inside a page's own More menu. */
export function ExportList({ scope, items, close }: { scope: string; items: ExportItems; close: () => void }) {
  return ITEMS.map(([key, label, Icon]) => {
    const item = items[key];
    const off = typeof item === "string";
    const body = (
      <>
        <Icon className="size-4 shrink-0 text-fg-muted" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0">
          {label}
          <span className="block text-xs text-fg-muted">{off ? item : [scope, item.note].filter(Boolean).join(" · ")}</span>
        </span>
      </>
    );
    // aria-disabled, not disabled: the row stays focusable so the reason is read out.
    if (off) {
      return (
        <button key={key} type="button" aria-disabled className={cn(menuItem, "cursor-not-allowed text-fg-muted hover:bg-transparent hover:text-fg-muted")}>
          {body}
        </button>
      );
    }
    if ("href" in item) {
      return (
        <a key={key} href={item.href} download onClick={close} className={menuItem}>
          {body}
        </a>
      );
    }
    return (
      <button key={key} type="button" className={menuItem} onClick={() => { close(); item.onClick(); }}>
        {body}
      </button>
    );
  });
}

/** The Export button and menu of the Cohort and Students pages. */
export function ExportMenu({ scope, items }: { scope: string; items: ExportItems }) {
  return (
    <Popover label="Export" icon={<Download className="size-4" strokeWidth={1.75} aria-hidden />} buttonClassName={btn.secondary}>
      {(close) => <ExportList scope={scope} items={items} close={close} />}
    </Popover>
  );
}

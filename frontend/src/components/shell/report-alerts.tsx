"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { sheetName } from "@/components/student/format";
import { useMe, useSheets } from "@/components/student/use-student";
import { useToast } from "@/components/ui";
import { routes } from "@/lib/routes";
import { getMyHistory, seenReports } from "@/lib/student-api";
import type { Submission } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Graded and released: the sheets the Dashboard's "New report ready" notice counts. */
const isReady = (sheet: Submission) => sheet.status === "COMPLETED" && !sheet.withheld;

/** Pages that announce their own uploads when graded, so the shell stays quiet there. */
const OWN_TOASTS = /^\/student\/(intake|upload|tests\/[^/]+\/upload)\/?$/;

const UnseenReports = createContext(0);
const SINCE_KEY = "3ilens:reports-since:";

/** Released reports the student has not opened or dismissed yet (0 outside the student area). */
export function useUnseenReports(): number {
  return useContext(UnseenReports);
}

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

/**
 * Student area only: counts unseen reports for the "My Results" badge, and toasts when a sheet the
 * student was waiting on (grading, or held for release) becomes a report. Sheets are re-read on each
 * page change and polled only while one is being graded.
 */
export function ReportAlerts({ children }: { children: ReactNode }) {
  const me = useMe();
  const { toast } = useToast();
  const pathname = usePathname() ?? "";
  const sheets = useSheets(me);
  const { reload } = sheets;
  const studentKey = me.studentKey;
  // The report on screen counts as opened: its page marks it seen once it loads.
  const viewing = Number(/^\/student\/reports\/(\d+)/.exec(pathname)?.[1] ?? NaN);

  // The badge counts reports that became ready after this device first opened the student area, so a
  // returning student on a new device does not see every old report as new.
  useEffect(() => {
    if (!studentKey) return;
    try {
      const key = `${SINCE_KEY}${studentKey}`;
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, new Date().toISOString());
        window.dispatchEvent(new StorageEvent("storage", { key }));
      }
    } catch {
      // Storage may be unavailable in a private window: no badge then.
    }
  }, [studentKey]);

  const unseen = useSyncExternalStore(subscribe, () => {
    if (!studentKey) return 0;
    let since: string | null = null;
    try {
      since = window.localStorage.getItem(`${SINCE_KEY}${studentKey}`);
    } catch {
      return 0;
    }
    if (!since) return 0;
    const seen = seenReports(studentKey);
    return (sheets.data ?? []).filter((sheet) => isReady(sheet) && sheet.updated_at > since && !seen.has(sheet.id) && sheet.id !== viewing).length;
  }, () => 0);

  useEffect(() => {
    void reload();
  }, [pathname, reload]);

  const ready = useRef(new Map<number, boolean>());
  useEffect(() => {
    for (const sheet of sheets.data ?? []) {
      const before = ready.current.get(sheet.id);
      ready.current.set(sheet.id, isReady(sheet));
      if (before !== false || !isReady(sheet) || !studentKey || seenReports(studentKey).has(sheet.id)) continue;
      if (sheet.id === viewing || OWN_TOASTS.test(pathname)) continue;
      void getMyHistory(me).catch(() => []).then((history) => toast({
        message: `Your report is ready: ${sheetName(sheet, history)}`,
        action: { label: "Open report", href: routes.student.report(sheet.id) },
        duration: 8_000,
      }));
    }
  }, [sheets.data, studentKey, me, viewing, pathname, toast]);

  return <UnseenReports value={unseen}>{children}</UnseenReports>;
}

/** The count on "My Results"; the link's accessible name carries it ("My Results, 2 new"). */
export function NewCount({ count, className }: { count: number; className?: string }) {
  if (!count) return null;
  return (
    <span aria-hidden className={cn("grid h-5 min-w-5 place-items-center rounded-full bg-danger px-1.5 text-xs leading-none font-bold text-white tabular-nums", className)}>
      {count > 9 ? "9+" : count}
    </span>
  );
}

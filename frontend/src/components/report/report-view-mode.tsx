"use client";

import { Eye, GraduationCap } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { FOLD, OPEN_FOLD_EVENT, currentHash } from "./report-events";

type ReportViewMode = "student" | "teacher";

/** Which area the report is open in: a student's own report, or staff reading any report. */
export type ReportArea = "student" | "institute";

const FACULTY_FOLDS: string[] = [FOLD.review, FOLD.teaching, FOLD.reading, FOLD.audit, FOLD.plan, FOLD.lab];

type Ctx = {
  area: ReportArea;
  mode: ReportViewMode;
  /** The teacher view: review, re-grade, reading quality, the study time planner. */
  teacher: boolean;
  /** Staff looking at the student view ("Preview as student"). */
  preview: boolean;
  setMode: (mode: ReportViewMode) => void;
};

const ReportViewContext = createContext<Ctx>({
  area: "student",
  mode: "student",
  teacher: false,
  preview: false,
  setMode: () => {},
});

/** The area and the view: "teacher" shows the faculty material, "student" hides it. */
export function useReportView(): Ctx {
  return useContext(ReportViewContext);
}

/**
 * Staff open a report in the teacher view; `?view=student` opens the student preview. A deep link to
 * a faculty fold always opens the teacher view.
 */
function staffMode(): ReportViewMode {
  if (FACULTY_FOLDS.includes(currentHash())) return "teacher";
  return new URLSearchParams(window.location.search).get("view") === "student" ? "student" : "teacher";
}

/**
 * The area decides the view. In the student area the report is always the student view (`?view=`
 * is ignored and there is no switch). In the institute area it opens in the teacher view, with a
 * "Preview as student" switch. The mode is mirrored on <html data-report-view> while the report is
 * open: the report sets its own scroll margins, so the page-wide scroll padding steps aside. It no
 * longer hides or moves the rail.
 */
export function ReportViewProvider({ area, children }: { area: ReportArea; children: ReactNode }) {
  const [staff, setStaff] = useState<ReportViewMode>(() =>
    area === "institute" && typeof window !== "undefined" ? staffMode() : "teacher",
  );
  const mode: ReportViewMode = area === "student" ? "student" : staff;

  useEffect(() => {
    if (area !== "institute") return;
    // A faculty fold opened from anywhere (a "Re-grade" link, #faculty-review) needs the teacher view.
    const onOpen = (e: Event) => {
      if (FACULTY_FOLDS.includes((e as CustomEvent<string>).detail)) setStaff("teacher");
    };
    window.addEventListener(OPEN_FOLD_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_FOLD_EVENT, onOpen);
  }, [area]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.reportView = mode;
    return () => {
      delete root.dataset.reportView;
    };
  }, [mode]);

  const value: Ctx = {
    area,
    mode,
    teacher: mode === "teacher",
    preview: area === "institute" && mode === "student",
    setMode: (next) => {
      if (area === "institute") setStaff(next);
    },
  };
  return <ReportViewContext value={value}>{children}</ReportViewContext>;
}

/** Content only the teacher view shows. */
export function TeacherOnly({ children }: { children: ReactNode }) {
  return useReportView().teacher ? <>{children}</> : null;
}

/**
 * Staff only: "Teacher view | Preview as student" for the report header, in the tab look: a pale
 * track, the selected segment navy with a cyan underline; 44 px tall on phones, 36 px from 640 px.
 * Renders nothing in the student area.
 */
export function ViewSwitch({ className }: { className?: string }) {
  const { area, mode, setMode } = useReportView();
  if (area !== "institute") return null;
  const options: { key: ReportViewMode; label: string; short: string; Icon: typeof Eye }[] = [
    { key: "teacher", label: "Teacher view", short: "Teacher", Icon: GraduationCap },
    { key: "student", label: "Preview as student", short: "Student", Icon: Eye },
  ];
  return (
    <div
      role="group"
      aria-label="Report view"
      className={cn("inline-flex h-11 items-stretch gap-1 rounded-control border border-tab-border bg-tab p-0.5 sm:h-9", className)}
    >
      {options.map(({ key, label, short, Icon }) => {
        const active = mode === key;
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            aria-label={label}
            onClick={() => setMode(key)}
            className={cn(
              "relative inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-3 text-dense font-semibold transition-colors duration-150 ease-out",
              // The hit area reaches the track's outer edge (44 px below 640 px), as in ui Segmented.
              "after:absolute after:inset-x-0 after:-inset-y-[3px] after:content-['']",
              "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
              active
                ? "border-transparent bg-tab-active text-white shadow-[inset_0_-3px_0_var(--color-tab-underline)]"
                : "border-transparent text-heading hover:border-tab-border hover:bg-accent-50",
            )}
          >
            <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
            <span className="hidden sm:inline">{label}</span>
            <span className="sm:hidden" aria-hidden>
              {short}
            </span>
          </button>
        );
      })}
    </div>
  );
}

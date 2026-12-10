"use client";

import { BookOpen, FolderOpen, Grid3x3, LayoutDashboard, ListTree, Target, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { TabLabel, tab } from "@/components/ui";
import { cn } from "@/lib/utils";
import {
  FOLD,
  currentHash,
  focusQuestion,
  foldForHash,
  openFoldAndScroll,
  openSourcePage,
  pageFromHash,
  replaceHash,
  scrollToId,
} from "./report-events";
import { Menu } from "./summary/menu";
import { sectionTitle } from "./summary/tokens";

/** The report's five anchors: the summary band, three panels, then the folds. */
const REPORT_SECTIONS: readonly { id: "summary" | "focus" | "subjects" | "questions" | "more"; label: string; Icon: LucideIcon }[] = [
  { id: "summary", label: "Summary", Icon: LayoutDashboard },
  { id: "focus", label: "Priorities", Icon: Target },
  { id: "subjects", label: "Subjects", Icon: BookOpen },
  { id: "questions", label: "Questions", Icon: Grid3x3 },
  { id: "more", label: "Details", Icon: FolderOpen },
];

/**
 * Scroll margin of anything the report scrolls to: below the shell's bar (--shell-top) and, from
 * 768 px, below the sticky tab row (42 px plus 16 px of padding), with 16 px to spare.
 */
export const scrollMargin = "scroll-mt-[calc(var(--shell-top)+1rem)] md:scroll-mt-[calc(var(--shell-top)+4.75rem)]";

type ReportSectionId = (typeof REPORT_SECTIONS)[number]["id"];

const SECTION_IDS: string[] = REPORT_SECTIONS.map((s) => s.id);

/** Section that holds the element the URL hash points at (#q-3 and #more-plan live in "more"). */
function sectionForHash(hash: string): ReportSectionId {
  if (foldForHash(hash) === FOLD.review) return "summary";
  if (SECTION_IDS.includes(hash)) return hash as ReportSectionId;
  if (foldForHash(hash)) return "more";
  if (/^(subject|focus)-/.test(hash)) return hash.startsWith("subject") ? "subjects" : "focus";
  return "summary";
}

function go(id: ReportSectionId) {
  scrollToId(id);
  replaceHash(id);
}

/**
 * Section navigation as the tab grid: five equal tabs with icons, the one in view highlighted (navy
 * with a cyan underline) and kept in the URL hash (a deep link inside a section, #q-51 or #more-plan,
 * is left alone). From 768 px the row sticks under the shell's bar; on phones it is three columns in
 * place, plus a floating "Jump to" button once the summary has scrolled away. Deep links that arrive before the client-rendered
 * report exists (#q-51, #page-3, #more-plan) are applied once it has mounted.
 */
export function SectionNav() {
  const [active, setActive] = useState<ReportSectionId>(() => sectionForHash(currentHash()));
  // Phones: the floating "Sections" button appears only once the summary has scrolled away, so it never
  // covers the score or the first insights.
  const [pastSummary, setPastSummary] = useState(false);

  useEffect(() => {
    const summary = document.getElementById("summary");
    if (!summary) return;
    const observer = new IntersectionObserver(([e]) => setPastSummary(!e.isIntersecting && e.boundingClientRect.top < 0));
    observer.observe(summary);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const hash = currentHash();
    if (!hash) return;
    const timer = window.setTimeout(() => {
      const q = /^q-(\d+)$/.exec(hash);
      const page = pageFromHash(hash);
      if (q) focusQuestion(Number(q[1]));
      else if (page !== null) openSourcePage(page);
      else if (foldForHash(hash)) openFoldAndScroll(hash);
      else if (document.getElementById(hash)) scrollToId(hash);
    }, 150);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const sections = SECTION_IDS.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    if (sections.length === 0) return;

    const activate = (id: ReportSectionId) => {
      setActive(id);
      const hash = currentHash();
      if (hash === id) return;
      if (id === "summary" && foldForHash(hash) === FOLD.review) return;
      const target = hash ? document.getElementById(hash) : null;
      const section = document.getElementById(id);
      // Keep #q-3 / #more-plan / #subject-physics while their own section is the one in view.
      if (target && section && section !== target && section.contains(target)) return;
      // A fold, question or page link (#more-plan, #q-51, #page-3) whose content is still mounting.
      if (id === "more" && foldForHash(hash)) return;
      if (!hash && id === "summary" && window.scrollY < 200) return;
      replaceHash(id);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        // Near the top of the page the summary is the section in view, whatever the band holds.
        if (window.scrollY < 120) activate("summary");
        else if (hit) activate(hit.target.id as ReportSectionId);
      },
      { rootMargin: "-30% 0px -65% 0px" },
    );
    sections.forEach((el) => observer.observe(el));

    // A short last section never reaches the band: activate it at the bottom of the page.
    const onScroll = () => {
      const bottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8;
      if (bottom) activate(sections[sections.length - 1].id as ReportSectionId);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <>
      <nav
        aria-label="Report sections"
        className="sair-section-nav z-30 -mx-1 bg-canvas/95 px-1 py-2 backdrop-blur-sm md:sticky md:top-0 print:hidden"
      >
        <ol className="grid grid-cols-6 gap-2.5 sm:grid-cols-5 [&>li]:col-span-2 [&>li:nth-child(n+4)]:col-span-3 sm:[&>li]:col-span-1 sm:[&>li:nth-child(n+4)]:col-span-1">
          {REPORT_SECTIONS.map((s) => {
            const isActive = active === s.id;
            return (
              <li key={s.id} className="min-w-0">
                <a
                  href={`#${s.id}`}
                  aria-current={isActive ? "location" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    setActive(s.id);
                    go(s.id);
                  }}
                  className={cn(
                    tab,
                    "min-h-11 w-full whitespace-nowrap [&>span]:whitespace-nowrap",
                    isActive && "border-transparent bg-tab-active text-white shadow-[inset_0_-3px_0_var(--color-tab-underline)] hover:border-transparent",
                  )}
                >
                  <s.Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
                  <TabLabel><span className="whitespace-nowrap">{s.label}</span></TabLabel>
                </a>
              </li>
            );
          })}
        </ol>
      </nav>
      <div
        className={cn(
          "fixed right-4 bottom-4 z-40 transition-opacity duration-150 ease-out md:hidden print:hidden",
          pastSummary ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        inert={!pastSummary}
      >
        <Menu
          label="Jump to a section"
          placement="above"
          buttonClassName="size-11 border-transparent bg-primary-gradient px-0 text-white shadow-overlay hover:border-transparent hover:brightness-95"
          button={<ListTree className="size-5" strokeWidth={1.75} aria-hidden />}
          items={REPORT_SECTIONS.map((s) => ({ key: s.id, label: s.label, onSelect: () => go(s.id) }))}
        />
      </div>
    </>
  );
}

/**
 * One report section: an anchor for the nav with an h2 (visually hidden with `hideTitle`, when the
 * panels inside carry their own titles) and an optional one-line description.
 */
export function ReportSection({
  id,
  title,
  description,
  hideTitle = false,
  className,
  children,
}: {
  id: ReportSectionId;
  title?: string;
  description?: ReactNode;
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const meta = REPORT_SECTIONS.find((s) => s.id === id)!;
  return (
    <section
      id={id}
      data-report-section
      aria-labelledby={`${id}-heading`}
      className={cn("min-w-0 space-y-3 print:space-y-3", scrollMargin, className)}
    >
      <header
        className={cn(
          hideTitle ? "sr-only" : "flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 print:break-after-avoid",
        )}
      >
        <h2 id={`${id}-heading`} className={sectionTitle}>
          {title ?? meta.label}
        </h2>
        {description ? <p className="text-dense text-fg-muted">{description}</p> : null}
      </header>
      {children}
    </section>
  );
}

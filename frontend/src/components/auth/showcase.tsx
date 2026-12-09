import {
  ChartColumn,
  Coins,
  Library,
  ListOrdered,
  ScanLine,
  TrendingUp,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { ComponentType, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { FacultyIllustration } from "./faculty-illustration";
import { HeroIllustration } from "./hero-illustration";
import { OwnerIllustration } from "./owner-illustration";
import type { RoleId } from "./roles";

/** One value point beside the illustration: an icon and a single line. */
interface Point {
  icon: LucideIcon;
  text: string;
}

/** What the navy rail shows: one headline, three one-line value points and the scene. */
export interface Slide {
  title: ReactNode;
  points: readonly [Point, Point, Point];
  art: ComponentType<{ className?: string }>;
}

/** The point icons take the logo's three colours, in order. */
const POINT_TONES = ["text-lime", "text-mint", "text-highlight"] as const;

/** Students (and the signed-out pages with no role): answer sheet, report, study plan. */
export const REPORT_SLIDE: Slide = {
  title: (
    <>
      <span className="inline-block">From answer sheet to</span>{" "}
      <span className="inline-block text-mint">a personal study plan.</span>
    </>
  ),
  points: [
    { icon: ScanLine, text: "Printed or typed answer sheets, graded" },
    { icon: Library, text: "Mock tests from NEET past papers" },
    { icon: ListOrdered, text: "A ranked study plan for every student" },
  ],
  art: HeroIllustration,
};

/** Faculty: a batch of sheets, the grading queue, the class's chapters and what to re-teach. */
export const FACULTY_SLIDE: Slide = {
  title: (
    <>
      <span className="inline-block">Grade a whole batch,</span>{" "}
      <span className="inline-block text-mint">see what to re-teach.</span>
    </>
  ),
  points: [
    { icon: ScanLine, text: "Answer sheets graded against your key" },
    { icon: ChartColumn, text: "Chapter accuracy and common errors by class" },
    { icon: ListOrdered, text: "A re-teach list for each test" },
  ],
  art: FacultyIllustration,
};

/** Institute owners: the institute summary, each teacher's turnaround and the batches. */
export const OWNER_SLIDE: Slide = {
  title: (
    <>
      <span className="inline-block">Every batch and teacher,</span>{" "}
      <span className="inline-block text-mint">in one clear view.</span>
    </>
  ),
  points: [
    { icon: TrendingUp, text: "Batch progress, test by test" },
    { icon: UsersRound, text: "Each teacher's reports and turnaround" },
    { icon: Coins, text: "Interventions and cost at a glance" },
  ],
  art: OwnerIllustration,
};

export const ROLE_SLIDES: Record<RoleId, Slide> = {
  student: REPORT_SLIDE,
  faculty: FACULTY_SLIDE,
  owner: OWNER_SLIDE,
};

/**
 * One slide of the navy rail: headline, points, illustration. From 1024 px it fills the rail's column
 * with the illustration taking the free height; from 701 px it is a band with the text beside a
 * smaller illustration; at 700 px and below the band keeps only the points (the headline moves to the
 * compact header, auth.css). `leaving` lays it over the slide that replaces it while it fades out
 * (role-showcase.tsx); `onLeft` runs when that fade ends.
 */
export function ShowcaseSlide({
  slide,
  className,
  leaving = false,
  onLeft,
}: {
  slide: Slide;
  className?: string;
  leaving?: boolean;
  onLeft?: () => void;
}) {
  const Art = slide.art;
  return (
    <div
      inert={leaving || undefined}
      aria-hidden={leaving || undefined}
      onAnimationEnd={leaving ? onLeft : undefined}
      className={cn(
        "auth-showcase flex min-w-0 flex-col",
        "min-[701px]:max-lg:grid min-[701px]:max-lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)] min-[701px]:max-lg:items-center min-[701px]:max-lg:gap-x-8",
        "lg:min-h-0 lg:flex-1",
        leaving && "auth-fade-out pointer-events-none absolute inset-0",
        className,
      )}
    >
      <h2 className="auth-showcase-title text-[1.125rem]/[1.3] font-bold tracking-[-0.02em] text-balance text-white min-[701px]:text-[1.5rem]/[1.2] min-[701px]:tracking-[-0.025em] lg:max-w-[30rem] xl:text-[1.75rem]/[1.2] min-[701px]:max-lg:self-end">
        {slide.title}
      </h2>
      <ul className="auth-showcase-points grid gap-3 min-[701px]:max-lg:mt-5 min-[701px]:max-lg:self-start lg:mt-6">
        {slide.points.map((point, index) => {
          const Icon = point.icon;
          return (
            <li key={point.text} className="flex items-center gap-3 text-sm/[1.4] text-white">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/8 ring-1 ring-white/12">
                <Icon className={cn("size-4", POINT_TONES[index])} strokeWidth={2} aria-hidden />
              </span>
              {point.text}
            </li>
          );
        })}
      </ul>
      <div
        aria-hidden="true"
        className="auth-showcase-art relative max-[700px]:hidden min-[701px]:max-lg:col-start-2 min-[701px]:max-lg:row-span-2 min-[701px]:max-lg:row-start-1 lg:-mx-[22px] lg:mt-4 lg:min-h-[220px] lg:flex-1"
      >
        <Art className="h-auto w-full lg:absolute lg:inset-0 lg:size-full" />
      </div>
    </div>
  );
}

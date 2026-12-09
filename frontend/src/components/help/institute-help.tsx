"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import { Building2, CircleHelp, ClipboardCheck, FileChartColumn, LifeBuoy, ListChecks, UsersRound } from "lucide-react";
import Link from "next/link";
import { useSession } from "@/components/shell/session-context";
import { LinkButton, Notice, link } from "@/components/ui";
import { Faq } from "./faq";
import { HelpLayout, Points, Steps, type HelpSection } from "./help-layout";
import { ReviewThreshold, UploadLimits } from "./live-facts";

const SUPPORT_REQUEST_TYPES = [
  "Scoring dispute",
  "Topic mapping",
  "Technical issue",
  "Roster / membership",
  "Data access / export",
  "Data correction",
  "Deletion / consent withdrawal",
  "Security incident",
] as const;

const SUPPORT: HelpSection = {
  id: "support",
  title: "Support and data-rights requests",
  short: "Support requests",
  icon: LifeBuoy,
  wide: true,
  children: (
    <>
      <Points className="grid grid-cols-2 gap-x-6 gap-y-2 space-y-0 lg:grid-cols-4">
        {SUPPORT_REQUEST_TYPES.map((type) => <li key={type}>{type}</li>)}
      </Points>
      <Notice tone="info">
        Tickets are not in this demo. Raise these with your 3iLens contact; no request is executed automatically.
      </Notice>
    </>
  ),
};

const gradeSection = (staff: ReturnType<typeof staffRoutes>): HelpSection => ({
  id: "grade",
  title: "Grade Answer Sheets",
  short: "Grading",
  icon: ClipboardCheck,
  description: "At Intake & review, each set of sheets brings its own key. There is no saved rubric to pick and no default key.",
  children: (
    <Steps>
      <li>
        Add the question paper, the answer key, or both, as files or pasted text. The key is drafted on the spot from what
        you add. Check it, fix anything it flags, then use it.
      </li>
      <li>
        Add answer sheets one at a time, as a batch or as a folder. Accepted: <UploadLimits voice />
      </li>
      <li>Printed papers with ticked or bubbled answers go to the tick reader, which reads the marks on each page.</li>
      <li>
        A sheet read below <ReviewThreshold /> confidence, one that looks blank, or one that seems to be a different paper
        stops for review. Approve or correct the reading, rescan it, or re-run it with another key.
      </li>
      <li>Follow each sheet in the queue. A failed sheet shows why, with Retry.</li>
    </Steps>
  ),
  actions: (
    <LinkButton href={staff.intake()} variant="secondary">
      Open Intake &amp; review
    </LinkButton>
  ),
});

const testsSection = (staff: ReturnType<typeof staffRoutes>): HelpSection => ({
  id: "tests",
  title: "Build and Assign Tests",
  short: "Tests",
  icon: ListChecks,
  description: "From the bank of official NEET and AIPMT past papers, 1988 to 2026.",
  children: (
    <Steps>
      <li>Create a full NEET mock, or a practice test by subject, chapter, difficulty and year.</li>
      <li>Check the questions and the answer key on the test&apos;s page before you assign it.</li>
      <li>
        Download the question paper, which ends with a bubble answer sheet, and the answer key. Only staff can open the key.
      </li>
      <li>
        Assign the test to a batch with a due date. Students take it online; it is marked on the server and filed as a
        graded sheet with a full report.
      </li>
      <li>For printed copies, scan the filled answer sheets and grade them at Intake &amp; review with the test&apos;s key.</li>
    </Steps>
  ),
  actions: (
    <>
      <LinkButton href={staff.tests} variant="secondary">
        Open Assessment planning
      </LinkButton>
      <LinkButton href={staff.newTest} variant="secondary">
        Generate candidate paper
      </LinkButton>
    </>
  ),
});

const reportsSection = (staff: ReturnType<typeof staffRoutes>): HelpSection => ({
  id: "reports",
  title: "Reports and Release",
  short: "Reports",
  icon: FileChartColumn,
  description: "One report per graded sheet or online test.",
  children: (
    <>
      <Points>
        <li>A report opens in the teacher view. Preview it as the student sees it before you release it.</li>
        <li>Reports stay provisional until released. Release or revoke a report with your name; re-grading keeps the earlier versions.</li>
        <li>Download a report as a PDF.</li>
      </Points>
      <Notice tone="warn">Sending a report by WhatsApp is simulated in this demo: nothing is sent.</Notice>
    </>
  ),
  actions: (
    <LinkButton href={staff.reports} variant="secondary">
      Open Review &amp; release
    </LinkButton>
  ),
});

const batchSection = (staff: ReturnType<typeof staffRoutes>): HelpSection => ({
  id: "batch",
  title: "Students and Cohort intelligence",
  short: "Students & cohort",
  icon: UsersRound,
  description: "From one student to the whole batch.",
  children: (
    <Points>
      <li>Students lists everyone with their latest result and who to act on first. Open a student for their history.</li>
      <li>
        Cohort intelligence shows one batch and one test: students, chapters, questions, exam behaviour and progress, with release and
        intervention tools.
      </li>
      <li>Chapters a test did not cover show as not assessed, never as weak.</li>
      <li>Log what you did for a student or a chapter, then retest to see whether it moved.</li>
    </Points>
  ),
  actions: (
    <>
      <LinkButton href={staff.students()} variant="secondary">
        Open Students
      </LinkButton>
      <LinkButton href={staff.cohort()} variant="secondary">
        Open Cohort intelligence
      </LinkButton>
    </>
  ),
});

const adminSection = (staff: ReturnType<typeof staffRoutes>): HelpSection => ({
  id: "admin",
  title: "Institute dashboard and Data & integration",
  short: "Owner tools",
  icon: Building2,
  description: "For the institute owner.",
  children: (
    <Points>
      <li>The Institute dashboard shows what needs attention, each batch, progress and running cost.</li>
      <li>Data &amp; integration holds the keys for exporting results to an LMS and the status of the reading service.</li>
    </Points>
  ),
  actions: (
    <>
      <LinkButton href={staff.owner} variant="secondary">
        Open Institute dashboard
      </LinkButton>
      <LinkButton href={staff.integrations} variant="secondary">
        Open Data &amp; integration
      </LinkButton>
    </>
  ),
});

const QUESTIONS: HelpSection = {
  id: "questions",
  title: "Questions",
  short: "Questions",
  icon: CircleHelp,
  wide: true,
  children: (
    <Faq
      items={[
        {
          q: "Why is there no list of rubrics?",
          a: "Each intake drafts its key from the paper or key you bring, so every sheet is graded against its own paper. A saved test uses that test's key.",
        },
        {
          q: "Can I change a key after grading?",
          a: "Yes. Editing the key makes a new version; you see how many sheets it affects, then re-grade them. Earlier report versions are kept.",
        },
        {
          q: "What if the official key accepted more than one option?",
          a: "A student who picked any accepted option gets the marks for that question.",
        },
        {
          q: "Who wrote the solutions in tests?",
          a: "They were produced automatically from the past papers and are labelled as generated. A teacher has not checked them.",
        },
        {
          q: "What is simulated in this demo?",
          a: "Sign-in uses public demo accounts, and WhatsApp delivery is simulated. No email or SMS is sent.",
        },
        {
          q: "Where does the data live?",
          a: "In the demo server's local database. Pages you upload are sent to an outside reading service; the institute owner can see which one on Data & integration.",
        },
      ]}
    />
  ),
};

/**
 * /institute/help: support and data rights, grading at Intake & review, tests, reports, Students and
 * Cohort intelligence, Institute dashboard and Data & integration (for the owner), then questions.
 */
export function InstituteHelp() {
  const staff = useStaffRoutes();
  const { role } = useSession();
  const sections = role === "admin"
    ? [SUPPORT, gradeSection(staff), testsSection(staff), reportsSection(staff), batchSection(staff), adminSection(staff), QUESTIONS]
    : [SUPPORT, gradeSection(staff), testsSection(staff), reportsSection(staff), batchSection(staff), QUESTIONS];
  return (
    <HelpLayout
      title="Support & data rights"
      description={
        <>
          How grading, tests, reports and the batch views work in this demo. For the walkthrough, open{" "}
          <Link href={staff.journey} className={link}>
            How 3iLens works
          </Link>
          .
        </>
      }
      sections={sections}
    />
  );
}

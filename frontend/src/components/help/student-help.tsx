import { CalendarCheck, CircleHelp, FileChartColumn, ListChecks, TrendingUp, Upload } from "lucide-react";
import { LinkButton, Notice } from "@/components/ui";
import { routes } from "@/lib/routes";
import { Faq } from "./faq";
import { HelpLayout, Points, Steps, type HelpSection } from "./help-layout";
import { UploadLimits } from "./live-facts";

const SECTIONS: HelpSection[] = [
  {
    id: "tests",
    title: "Take an Assessment",
    icon: ListChecks,
    description: "Questions come from official NEET and AIPMT past papers, 1988 to 2026.",
    children: (
      <Steps>
        <li>
          Open Assessments. Tests your teacher assigned are listed with their due date. You can also make your own: a full NEET
          mock, or a practice test on the subjects and chapters you choose.
        </li>
        <li>
          Take it online. The timer runs, you can mark a question to come back to, and your answers are kept as you go,
          so a refresh picks up where you left off.
        </li>
        <li>
          Submit when you are done. You see how many questions are still unanswered first. Once you submit, your answers
          are locked and marked, and the answers and solutions open.
        </li>
        <li>
          Or print the question paper. It ends with a bubble answer sheet: fill it in, then upload it under Upload a
          paper.
        </li>
      </Steps>
    ),
    actions: (
      <LinkButton href={routes.student.tests} variant="secondary">
        Open Assessments
      </LinkButton>
    ),
  },
  {
    id: "upload",
    title: "Upload a Solved Paper",
    icon: Upload,
    description: "For a paper you solved outside 3iLens, such as a coaching test or a printed past paper.",
    children: (
      <>
        <Steps>
          <li>
            Add the question paper, its answer key, or both. The key is read from what you add and shown to you to check
            before anything is marked.
          </li>
          <li>
            Add your answer sheet. Accepted: <UploadLimits />
          </li>
          <li>
            Your sheet is read and marked against that key. If part of it is hard to read, it waits for a teacher to check
            the reading before your report is ready.
          </li>
        </Steps>
        <Notice tone="info">A flat scan or photo in good light, one page per image, reads best.</Notice>
      </>
    ),
    actions: (
      <LinkButton href={`${routes.student.upload}#upload`} variant="secondary">
        Upload a paper
      </LinkButton>
    ),
  },
  {
    id: "report",
    title: "My Results",
    icon: FileChartColumn,
    description: "Every test and every uploaded paper gets one.",
    children: (
      <>
        <Points>
          <li>Your score out of the maximum, how each subject went, and every question with your answer and the key.</li>
          <li>
            What to study first: the chapters that would add the most marks for the exam, each with the reason it is on the
            list.
          </li>
          <li>Chapters a test did not cover are shown as not assessed. They are not counted as weak.</li>
        </Points>
        <Notice tone="warn">
          A report is provisional until your teacher releases it, so its marks can still change. 3iLens does not predict
          your rank or whether you will qualify.
        </Notice>
      </>
    ),
    actions: (
      <LinkButton href={routes.student.reports} variant="secondary">
        Open My Results
      </LinkButton>
    ),
  },
  {
    id: "plan",
    title: "Study Plan and Pending Actions",
    icon: CalendarCheck,
    description: "Turn what to study first into practice.",
    children: (
      <Points>
        <li>
          Each chapter in what to study first offers two choices. Do it now starts a <span className="whitespace-nowrap tabular-nums">10-question</span> practice test on that
          chapter. Do it later keeps it as a pending action on a date you pick.
        </li>
        <li>Pending actions are grouped by date: overdue, today, upcoming and done. You can change a date at any time.</li>
        <li>A practice action counts as done when you finish its test, because the test is the evidence.</li>
      </Points>
    ),
    actions: (
      <LinkButton href={routes.student.plan} variant="secondary">
        Open Study Plan
      </LinkButton>
    ),
  },
  {
    id: "progress",
    title: "Performance Trend",
    icon: TrendingUp,
    description: "See whether the chapters you worked on moved.",
    children: (
      <Points>
        <li>Your score over time, comparing tests of the same kind, so a short practice test is never set against a full mock.</li>
        <li>Chapters that moved since your last comparable test, and when each was last assessed.</li>
      </Points>
    ),
    actions: (
      <LinkButton href={routes.student.progress} variant="secondary">
        Open Performance Trend
      </LinkButton>
    ),
  },
  {
    id: "demo-account",
    title: "Demo account & preferences",
    icon: CircleHelp,
    children: <>
      <Points>
        <li>Account details are fixed. Name, exam, exam year, password recovery and mobile verification cannot be changed here.</li>
        <li>Reminders appear in the app on your dashboard and study plan. Email, SMS, WhatsApp reminders and parent accounts are available in the MVP.</li>
        <li>The interface is in English and follows your device’s reduce-motion setting.</li>
        <li>Payments, receipts, data-copy requests and deletion requests are available in the MVP.</li>
      </Points>
    </>,
  },
  {
    id: "questions",
    title: "Questions",
    icon: CircleHelp,
    wide: true,
    children: (
      <Faq
        items={[
          {
            q: "How is a test marked?",
            a: "As in NEET: 4 marks for a correct answer, minus 1 for a wrong one, and 0 for a question left blank.",
          },
          {
            q: "Why does a question say more than one option is accepted?",
            a: "For a few questions the official answer key accepted more than one option. You choose one, and it is marked correct if it is any of the accepted options. The note shows after you submit.",
          },
          {
            q: "Who wrote the solutions?",
            a: "They were produced automatically from the past papers and are labelled as generated. A teacher has not checked them, so if one looks wrong, ask your teacher.",
          },
          {
            q: "What if my answer sheet is hard to read?",
            a: "A sheet read with low confidence waits for a teacher, who checks the reading before the marks count. You can also upload a clearer copy.",
          },
          {
            q: "Does 3iLens teach chapters?",
            a: "No. It finds what to study first and tests you on it. Learning each chapter stays with you and your teachers.",
          },
          {
            q: "Who sees my reports?",
            a: "You and the teachers at your institute. Your teacher releases a report once they have checked it.",
          },
          {
            q: "Is my data private in this demo?",
            a: "This is a proof of concept with sample data. Uploaded pages are sent to an outside reading service, and signing in only controls which pages you see. Use sample papers, not personal ones.",
          },
          {
            q: "Who do I ask when something looks wrong?",
            a: "Your teacher. There is no support inbox in this demo.",
          },
        ]}
      />
    ),
  },
];

/** /student/help: how tests, uploads, reports, the plan and progress work, then common questions. */
export function StudentHelp() {
  return <HelpLayout description="How tests, uploads, reports and your plan work in this demo." sections={SECTIONS} />;
}

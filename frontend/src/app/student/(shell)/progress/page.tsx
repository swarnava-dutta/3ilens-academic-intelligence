import type { Metadata } from "next";
import { StudentProgressView } from "@/components/student/progress-view";

export const metadata: Metadata = {
  title: "Performance Trend",
  description: "Your score over comparable tests, the chapters that moved, and when each subject was last assessed.",
};

// Built in the browser from the signed-in student's graded tests.
export default function StudentProgressPage() {
  return <StudentProgressView />;
}

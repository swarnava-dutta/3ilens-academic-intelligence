import type { Metadata } from "next";
import { StudentTestsView } from "@/components/student/tests-view";

export const metadata: Metadata = {
  title: "Assessments",
  description: "Tests from your teacher with their due dates, and the practice tests you made.",
};

export default function StudentTestsPage() {
  return <StudentTestsView />;
}

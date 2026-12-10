import type { Metadata } from "next";
import { StudentTestBuilder } from "@/components/student/test-builder";
import { LABELS } from "@/components/student/format";

export const metadata: Metadata = {
  title: LABELS.newTest,
  description: "A full NEET mock or a practice test by subject, chapter and difficulty, from official past papers.",
};

export default function StudentNewTestPage() {
  return <StudentTestBuilder />;
}

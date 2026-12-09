import type { Metadata } from "next";
import { StudentTestBuilder } from "@/components/student/test-builder";

export const metadata: Metadata = {
  title: "Generate a test",
  description: "A full NEET mock or a practice test by subject, chapter and difficulty, from official past papers.",
};

export default function StudentNewTestPage() {
  return <StudentTestBuilder />;
}

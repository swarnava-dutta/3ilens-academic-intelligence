import type { Metadata } from "next";
import { StudentUploadView } from "@/components/student/upload-view";
import { LABELS } from "@/components/student/format";

export const metadata: Metadata = {
  title: LABELS.intake,
  description: "Upload your solved answer sheets and follow their grading here.",
};

export default function StudentIntakePage() {
  return <StudentUploadView />;
}

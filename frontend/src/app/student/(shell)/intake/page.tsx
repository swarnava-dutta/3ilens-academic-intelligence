import type { Metadata } from "next";
import { StudentUploadView } from "@/components/student/upload-view";
import { LABELS } from "@/components/student/format";

export const metadata: Metadata = {
  title: LABELS.intake,
  description: "Upload a solved answer sheet with its paper or key, then follow its checks, grading and release.",
};

export default function StudentIntakePage() {
  return <StudentUploadView />;
}

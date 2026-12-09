import type { Metadata } from "next";
import { StudentUploadView } from "@/components/student/upload-view";

export const metadata: Metadata = {
  title: "Assessment intake",
  description: "Add the question paper or its answer key, check the key, then upload your answer sheet and get your report.",
};

export default function StudentUploadPage() {
  return <StudentUploadView />;
}

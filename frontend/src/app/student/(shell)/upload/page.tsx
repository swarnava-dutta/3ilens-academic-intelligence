import type { Metadata } from "next";
import { StudentUploadView } from "@/components/student/upload-view";
import { LABELS } from "@/components/student/format";

export const metadata: Metadata = {
  title: LABELS.upload,
  description: "Add the question paper or its answer key, check the key, then upload your answer sheet and get your report.",
};

export default function StudentUploadPage() {
  return <StudentUploadView />;
}

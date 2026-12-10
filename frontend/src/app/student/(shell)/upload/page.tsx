import { redirect } from "next/navigation";

/** Older links: the upload page is now Intake & review. */
export default function StudentUploadRedirect() {
  redirect("/student/intake");
}

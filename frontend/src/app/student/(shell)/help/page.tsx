import type { Metadata } from "next";
import { StudentHelp } from "@/components/help/student-help";

export const metadata: Metadata = { title: "Help" };

export default function Page() {
  return <StudentHelp />;
}

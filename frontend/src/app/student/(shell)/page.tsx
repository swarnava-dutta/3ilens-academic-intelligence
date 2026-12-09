import type { Metadata } from "next";
import { StudentDashboard } from "@/components/student/student-dashboard";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Your latest result, what to study first, what is due and how to take your next test.",
};

export default function StudentHomePage() {
  return <StudentDashboard />;
}

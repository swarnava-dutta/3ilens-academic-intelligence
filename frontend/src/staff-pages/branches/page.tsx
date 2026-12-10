import type { Metadata } from "next";
import { BranchesView } from "@/components/owner/branches-view";

export const metadata: Metadata = { title: "Branches", description: "Manage institute branches, batches and faculty across cities." };

export default function BranchesPage() {
  return <BranchesView />;
}

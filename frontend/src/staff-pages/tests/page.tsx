import type { Metadata } from "next";
import { TestsListView } from "@/components/tests/tests-list-view";

export const metadata: Metadata = {
  title: "Assessment planning",
  description:
    "Saved question papers: take them online, print them with an answer key, or assign them to a batch with a date.",
};

export default function TestsPage() {
  return <TestsListView />;
}

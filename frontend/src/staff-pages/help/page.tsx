import type { Metadata } from "next";
import { InstituteHelp } from "@/components/help/institute-help";

export const metadata: Metadata = { title: "Support & data rights" };

export default function Page() {
  return <InstituteHelp />;
}

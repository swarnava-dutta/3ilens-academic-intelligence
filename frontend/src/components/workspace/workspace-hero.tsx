import { PageHeader } from "@/components/ui";

/** Sheet counts and status filters live together in the processing and review queue. */
export function WorkspaceHero() {
  return (
    <PageHeader
      title="Intake & review"
      description="Check each graded answer sheet, then release it to the student."
    />
  );
}

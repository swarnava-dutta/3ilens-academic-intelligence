import { Plus } from "lucide-react";
import { Button, PageHeader } from "@/components/ui";

/** Sheet counts and status filters live together in the processing and review queue. */
export function WorkspaceHero({ onAdd }: { onAdd: () => void }) {
  return (
    <PageHeader
      title="Intake & review"
      description="Check each graded answer sheet, then release it to the student."
      primary={
        <Button variant="primary" icon={Plus} onClick={onAdd}>
          Add answer sheets
        </Button>
      }
    />
  );
}

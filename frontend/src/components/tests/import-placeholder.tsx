import { FileSpreadsheet } from "lucide-react";
import type { ReactNode } from "react";
import { Panel, Tag } from "@/components/ui";

export function ImportPlaceholder({
  title = "Response Import",
  note = "For now, upload a scanned answer sheet under Grade printed sheets so it counts with this test.",
}: { title?: string; note?: ReactNode } = {}) {
  return (
    <Panel title={title} icon={FileSpreadsheet} description="OMR or CSV responses" action={<Tag>Not in this demo</Tag>}>
      <p className="max-w-reading text-sm text-fg">
        One row per question: roll number, paper code, question number and marked option (blank for no answer).
      </p>
      <p className="mt-2 max-w-reading text-dense text-fg-muted">
        An import would grade those responses against the saved key without reading images. {note}
      </p>
    </Panel>
  );
}

import { CircleCheck, CircleX, Clock, LoaderCircle, TriangleAlert } from "lucide-react";
import type { SubmissionStatus } from "@/lib/types";
import { Tag } from "@/components/ui/tag";
import type { Tone } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

/** Each status as a tag: state colour plus an icon, so the state never relies on colour alone. */
const STYLES: Record<SubmissionStatus, { label: string; tone: Tone; Icon: typeof Clock; spin?: boolean }> = {
  PENDING: { label: "Pending", tone: "neutral", Icon: Clock },
  PROCESSING: { label: "Processing", tone: "info", Icon: LoaderCircle, spin: true },
  COMPLETED: { label: "Completed", tone: "ok", Icon: CircleCheck },
  FAILED: { label: "Failed", tone: "bad", Icon: CircleX },
  HUMAN_REVIEW_REQUIRED: { label: "Human review required", tone: "warn", Icon: TriangleAlert },
};

export function StatusBadge({ status, className }: { status: SubmissionStatus; className?: string }) {
  const s = STYLES[status] ?? STYLES.PENDING;
  const { Icon } = s;
  return (
    <Tag tone={s.tone} icon={Icon} title={s.label} className={cn(s.spin && "[&>svg]:animate-spin motion-reduce:[&>svg]:animate-none", className)}>
      {s.label}
    </Tag>
  );
}

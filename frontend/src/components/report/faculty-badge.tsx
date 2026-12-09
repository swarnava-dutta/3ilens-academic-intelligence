import { Lock } from "lucide-react";
import { tag } from "@/components/ui";
import { cn } from "@/lib/utils";

/** "For faculty" tag (Lock icon + text) for a teacher-only action that sits among student content. */
export function FacultyBadge({ className, label = "For faculty" }: { className?: string; label?: string }) {
  return (
    <span className={cn(tag("neutral"), "shrink-0", className)}>
      <Lock className="size-3" strokeWidth={1.75} aria-hidden />
      {label}
    </span>
  );
}

import { tag } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

const DEFAULT_TITLE =
  "Sample/illustrative content: coefficients, effort estimates and projections are not calibrated against real NEET outcomes.";

/**
 * Marks sample or illustrative content (ROI projections, effort estimates,
 * the mixed NEET demo rubric, simulated WhatsApp delivery) so it is never mistaken for
 * a calibrated or real result.
 */
export function IllustrativePill({
  label = "Illustrative, not calibrated",
  title = DEFAULT_TITLE,
  className,
}: {
  label?: string;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={cn(tag("neutral"), className)}
    >
      {label}
      <span className="sr-only"> ({title})</span>
    </span>
  );
}

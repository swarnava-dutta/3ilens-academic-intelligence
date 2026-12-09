import { CircleCheck, TriangleAlert } from "lucide-react";
import { Tag, type Tone } from "@/components/ui";
import type { Urgency } from "@/lib/types";

const BAND_LOOK: Record<Urgency, { tone: Tone; Icon: typeof TriangleAlert }> = {
  at_risk: { tone: "bad", Icon: TriangleAlert },
  needs_attention: { tone: "warn", Icon: TriangleAlert },
  on_track: { tone: "ok", Icon: CircleCheck },
};

/** The tone of a band, for figures that carry it (the summary band's change line). */
export function bandTone(band: Urgency): "bad" | "warn" | "ok" {
  return (BAND_LOOK[band] ?? BAND_LOOK.needs_attention).tone as "bad" | "warn" | "ok";
}

/** The one band (urgency rule) as a tag: icon + text, never colour alone. */
export function BandChip({ band, label, className }: { band: Urgency; label: string; className?: string }) {
  const look = BAND_LOOK[band] ?? BAND_LOOK.needs_attention;
  return (
    <Tag tone={look.tone} icon={look.Icon} className={className}>
      {label}
    </Tag>
  );
}

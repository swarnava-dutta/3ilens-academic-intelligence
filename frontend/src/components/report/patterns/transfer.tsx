import { AlertOctagon, AlertTriangle, CheckCircle2, CircleDot, Shuffle, Waypoints } from "lucide-react";
import { DetailTag } from "../analytics/shared";
import { DetailItems } from "../analytics/shared";
import type { LucideIcon } from "lucide-react";
import type { ConceptTransfer, TransferClass, TransferProfile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { fmtNumber } from "../format";
import { MeterBar } from "../primitives";
import { DetailPanel as FoldSection } from "../analytics/shared";
import { NullProfile } from "./shared";

const TRANSFER_LOOK: Record<TransferClass, { label: string; Icon: LucideIcon; chip: string; fill: string }> = {
  memorisation: {
    label: "Memorisation",
    Icon: AlertTriangle,
    chip: "bg-warn-50 text-warn-700",
    fill: "bg-warn-500",
  },
  transferable: {
    label: "Transferable",
    Icon: CheckCircle2,
    chip: "bg-ok-50 text-ok-600",
    fill: "bg-ok-600",
  },
  foundational_gap: {
    label: "Foundational gap",
    Icon: AlertOctagon,
    chip: "bg-bad-50 text-bad-600",
    fill: "bg-bad-600",
  },
  inconsistent: {
    label: "Inconsistent",
    Icon: Shuffle,
    chip: "bg-sunken text-fg",
    fill: "bg-canvas0",
  },
  developing: {
    label: "Developing",
    Icon: CircleDot,
    chip: "bg-sunken text-fg",
    fill: "bg-line-strong",
  },
};

function TransferChip({ value, className }: { value: TransferClass; className?: string }) {
  const look = TRANSFER_LOOK[value] ?? TRANSFER_LOOK.developing;
  return (
    <DetailTag
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-1.5 py-0.5 text-xs font-medium",
        look.chip,
        className,
      )}
    >
      <look.Icon className="size-3" aria-hidden />
      {look.label}
    </DetailTag>
  );
}

function SideBar({ label, questions, value }: { label: string; questions: number[]; value: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium text-fg">
          {label} <span className="font-normal text-fg-muted">{questions.length ? `Q${questions.join(", Q")}` : "—"}</span>
        </span>
        <span className="font-semibold tabular-nums text-heading">{fmtNumber(value)}%</span>
      </div>
      <MeterBar
        className="mt-1"
        size="sm"
        percent={value}
        label={`${label} accuracy`}
        valueText={`${fmtNumber(value)}% on ${questions.length} question${questions.length === 1 ? "" : "s"}`}
        fillClass="bg-series-1"
        trackClass="bg-sunken"
      />
    </div>
  );
}

function ConceptRow({ c }: { c: ConceptTransfer }) {
  return (
    <li className="border-t border-line-soft pt-3 first:border-t-0 first:pt-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-heading">{c.concept}</p>
        <TransferChip value={c.classification} />
      </div>
      <div className="mt-2 space-y-2">
        <SideBar label="Recall (K1-K2)" questions={c.recall_questions} value={c.recall_accuracy} />
        <SideBar label="Application (K3-K5)" questions={c.transfer_questions} value={c.transfer_accuracy} />
      </div>
      <p className="mt-2 text-xs text-fg-muted">
        Gap {fmtNumber(c.gap_pts)} pts (recall minus application). {c.advice}
      </p>
    </li>
  );
}

/** FR-4.11: per concept, recall (K1-K2) vs application (K3-K5) accuracy. */
export function TransferCard({ profile, note, className }: { profile: TransferProfile | null; note: string; className?: string }) {
  return (
    <FoldSection
      id="pattern-transfer"
      title="Concept Transfer"
      description="Does recall of a concept carry over to applying it?"
      icon={Waypoints}
      className={className}
    >
      {!profile || profile.concepts.length === 0 ? (
        <NullProfile text={note} />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-fg">{profile.summary}</p>
          <ul className="space-y-2">
            <DetailItems>{profile.concepts.map((c) => (
              <ConceptRow key={c.concept} c={c} />
            ))}
          </DetailItems></ul>
        </div>
      )}
    </FoldSection>
  );
}

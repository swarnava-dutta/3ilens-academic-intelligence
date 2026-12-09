import type { ReactNode } from "react";
import { ChevronRight, ListOrdered, ShieldCheck, Workflow } from "lucide-react";
import { Notice, Panel } from "@/components/ui";

/**
 * Short OCR caption from Health.ocr_adapter, e.g. "anthropic vision (claude-sonnet-5-5) - PoC
 * stand-in for Google Vision DOCUMENT_TEXT_DETECTION" -> "Claude vision (stand-in for Google Vision)".
 */
function ocrAdapterCaption(adapter: string | null | undefined): string {
  const text = (adapter ?? "").trim();
  if (!text) return "Vision model (stand-in for Google Vision)";
  const standIn = /google vision/i.test(text) ? " (stand-in for Google Vision)" : "";
  if (/anthropic|claude/i.test(text)) return `Claude vision${standIn}`;
  if (/openai|gpt/i.test(text)) return `GPT-4o vision${standIn}`;
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

/**
 * "Technical details" disclosure at the foot of the Intake page, closed by default: the eight
 * pipeline stages, the reader in use, the review gate, the OCR cache, voice transcription and the
 * sample low-quality-scan file name. Kept off the faculty view until someone opens it.
 */
export function PipelineStrip({
  ocrAdapter,
  voiceModel,
  threshold,
  cacheEnabled = false,
  children,
}: {
  ocrAdapter?: string | null;
  /** Health.transcription_model when voice answers are on (null = voice off). */
  voiceModel?: string | null;
  /** Health.ocr_confidence_threshold (0-1). */
  threshold?: number | null;
  /** Health.ocr_cache_enabled. */
  cacheEnabled?: boolean;
  /** More sections shown first inside the disclosure (how clearly the latest sheets were read). */
  children?: ReactNode;
}) {
  const gate = Math.round((threshold ?? 0.7) * 100);
  const steps: { title: string; caption: string }[] = [
    { title: "Ingest", caption: "File type checked by its bytes, SHA-256 custody hash, stored locally (S3 in production)" },
    { title: "Queue", caption: "Background task (SQS in production), retried 3 times, then dead-lettered" },
    { title: "Pre-process", caption: "200 DPI, deskew, contrast and sharpen" },
    { title: "OCR", caption: ocrAdapterCaption(ocrAdapter) },
    { title: "Evaluate", caption: "Rubric grading with the intake's answer key" },
    { title: "Insights", caption: "Deterministic engine: topic mastery and study priorities" },
    { title: "Persist", caption: "SQLite (RDS in production), versioned results" },
    { title: "Report and delivery", caption: "PDF report; WhatsApp delivery is simulated" },
  ];

  return (
    <Panel title="Technical Details" icon={Workflow}>
    <details className="group text-dense text-fg-muted">
      <summary className="inline-flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 rounded-control py-1 pr-2 text-sm sm:min-h-0 font-medium text-fg-muted hover:text-heading focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none"
          strokeWidth={1.75}
          aria-hidden
        />
        View Pipeline and Rules
      </summary>
      <div className="mt-3 grid gap-4 pb-2 min-[701px]:grid-cols-2">
        {children ? <div className="space-y-4 min-[701px]:col-span-2">{children}</div> : null}
        <Panel titleId="pipeline-title" title="Processing Steps" icon={ListOrdered}>
          <ol className="mt-2 space-y-1.5">
            {steps.map(({ title, caption }, index) => (
              <li key={title} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-1" title={index === 3 ? (ocrAdapter ?? caption) : undefined}>
                <span className="tabular-nums text-fg-muted">{index + 1}.</span>
                <span>
                  <span className="font-medium text-heading">{title}</span>
                  <span className="text-fg-muted">: {caption}</span>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel titleId="pipeline-rules-title" title="Pipeline Rules" icon={ShieldCheck}>
          <Notice tone="warn">Any page below {gate}% read confidence needs faculty review before grading.</Notice>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 text-fg-muted">
            <li>
              A sheet with any page read below {gate}% confidence stops before grading (step 5) and waits for faculty
              review.
            </li>
            <li>Editing the answer key re-runs steps 5 to 8 from the stored OCR text, with no new vision calls.</li>
            {cacheEnabled ? <li>The OCR cache reuses the reading of a file uploaded before (same bytes, Rs 0.00).</li> : null}
            {voiceModel ? (
              <li>
                Voice answers skip step 3; step 4 is transcription by OpenAI {voiceModel}, a stand-in for Whisper
                large-v3 or Sarvam that is not residency-approved.
              </li>
            ) : null}
            {ocrAdapter ? (
              <li>
                OCR adapter: <span className="break-words">{ocrAdapter}</span>.
              </li>
            ) : null}
            <li>
              Answer language: Hindi, Tamil, Kannada and Telugu help the reader with those scripts. Accuracy for
              Indian scripts is not yet measured.
            </li>
            <li>
              Sample path without provider keys: a file name containing &ldquo;blurry&rdquo; is read at 65% and held
              for review.
            </li>
          </ul>
        </Panel>
      </div>
    </details>
    </Panel>
  );
}

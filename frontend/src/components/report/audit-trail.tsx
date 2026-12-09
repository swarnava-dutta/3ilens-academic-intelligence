import { formatDateTime } from "@/lib/format";
import { DetailDisclosure } from "./analytics/shared";
import { DetailItems } from "./analytics/shared";
import type { ProcessingLogEntry } from "@/lib/types";
import { fmtDuration, fmtSeconds, fmtTime, humanizeStep } from "./format";
import { DetailTag as Pill } from "./analytics/shared";
import { DetailPanel as FoldSection } from "./analytics/shared";

/** Flag for steps that failed or were routed to a human; everything else is plain. */
function flagFor(entry: ProcessingLogEntry): { label: string; className: string } | null {
  const s = `${entry.step} ${entry.message}`.toLowerCase();
  if (/fail|error|dead.?letter|dlq|exception/.test(s)) return { label: "Error", className: "bg-bad-50 text-bad-600" };
  if (/human|manual review|low.confidence|below.{0,24}threshold/.test(s))
    return { label: "Review", className: "bg-warn-50 text-warn-700" };
  return null;
}

export function AuditTrailCard({
  log,
  className,
  emptyText = "No processing events have been recorded yet.",
  seconds,
}: {
  log: ProcessingLogEntry[];
  className?: string;
  emptyText?: string;
  /** The run's measured queue-to-result time (result.latency.seconds): the one timing figure. */
  seconds?: number | null;
}) {
  const duration =
    typeof seconds === "number" && Number.isFinite(seconds)
      ? fmtSeconds(seconds)
      : log.length > 1
        ? fmtDuration(log[0]?.timestamp, log[log.length - 1]?.timestamp)
        : null;

  return (
    <FoldSection
      id="audit-trail"
      title="Audit Trail"
      description="Every pipeline step, as recorded by the processing worker."
      className={className}
      action={
        duration ? <span className="text-xs tabular-nums text-fg-muted">Pipeline time {duration}</span> : null
      }
    >
      {log.length === 0 ? (
        <p className="py-6 text-center text-sm text-fg-muted">{emptyText}</p>
      ) : (
        <ol className="divide-y divide-line-soft">
          <DetailItems>{log.map((entry, i) => {
            const flag = flagFor(entry);
            return (
              <li
                key={`${entry.step}-${entry.timestamp}-${i}`}
                className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3 py-2 first:pt-0 last:pb-0 print:break-inside-avoid"
              >
                <time
                  dateTime={entry.timestamp}
                  title={formatDateTime(entry.timestamp)}
                  className="whitespace-nowrap pt-0.5 font-mono text-xs tabular-nums text-fg-muted"
                >
                  {fmtTime(entry.timestamp)}
                </time>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-heading">
                    {humanizeStep(entry.step)}
                    {flag ? <Pill className={`ml-2 ${flag.className}`}>{flag.label}</Pill> : null}
                  </p>
                  {entry.message ? (
                    <DetailDisclosure className="mt-1" summary={entry.message.split(/(?<=[.!?])\s/)[0] ?? "Event Details"}>{entry.message}</DetailDisclosure>
                  ) : null}
                </div>
              </li>
            );
          })}
        </DetailItems></ol>
      )}
    </FoldSection>
  );
}

"use client";

import { useCallback, useState } from "react";
import { Ban, CircleX, ExternalLink, LoaderCircle, MessageCircle } from "lucide-react";
import { label as labelCls, link, Notice, Tag, type Tone } from "@/components/ui";
import { createDeliveries, downloadUrl, errorCode, errorMessage, errorStatus, getSubmissions } from "@/lib/api";
import { useAsync } from "@/lib/use-async";
import { plural } from "@/lib/format";
import type { Delivery, DeliveryStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { btnPrimary, btnSecondary, Dialog, fieldClass } from "./dialog";

/** The API accepts at most this many submission ids per POST /api/deliveries. */
const MAX_DELIVERY_IDS = 200;

function useReleaseCheck(open: boolean, idsKey: string) {
  return useAsync(useCallback(async () => {
    if (!open) return null;
    const rows = await getSubmissions();
    const released = new Set(rows.filter((row) => row.release_status === "RELEASED").map((row) => row.id));
    return idsKey.split(",").filter(Boolean).map(Number).filter((id) => !released.has(id));
  }, [open, idsKey]));
}

const STATUS_LOOK: Record<DeliveryStatus, { label: string; tone: Tone }> = {
  BLOCKED_TEMPLATE_PENDING: { label: "Blocked, template pending", tone: "bad" },
  SIMULATED_NOT_SENT: { label: "Simulated, not sent", tone: "warn" },
};

function statusLook(status: string): { label: string; tone: Tone } {
  return STATUS_LOOK[status as DeliveryStatus] ?? { label: status, tone: "neutral" };
}

function formatExpiry(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

/**
 * "Send batch via WhatsApp" - SIMULATED. Calls POST /api/deliveries for the completed students;
 * the API never sends a message (no approved WhatsApp Business template) and answers with
 * BLOCKED / NOT sent rows plus signed, time-limited PDF links.
 */
export function WhatsAppDialog({
  open,
  onClose,
  submissionIds,
  names,
  whatsappMode,
}: {
  open: boolean;
  onClose: () => void;
  /** COMPLETED submissions in the current (filtered) view. */
  submissionIds: number[];
  names: Map<number, string>;
  whatsappMode: string | null;
}) {
  const [recipient, setRecipient] = useState("");
  const [sending, setSending] = useState(false);
  const [results, setResults] = useState<Delivery[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ids = submissionIds.slice(0, MAX_DELIVERY_IDS);
  const truncated = submissionIds.length > ids.length;
  const idsKey = ids.join(",");
  const releaseCheck = useReleaseCheck(open, idsKey);
  const canSend = !!releaseCheck.data && releaseCheck.data.length === 0;

  function close() {
    onClose();
    setResults(null);
    setError(null);
  }

  async function simulate() {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      const rows = await createDeliveries({
        submission_ids: ids,
        channel: "whatsapp",
        recipient: recipient.trim() || null,
      });
      setResults(rows);
    } catch (err) {
      const status = errorStatus(err);
      setError(
        !errorCode(err) && (status === 404 || status === 405)
          ? "Simulated delivery is not available on this API build yet."
          : errorMessage(err),
      );
    } finally {
      setSending(false);
    }
  }

  const counts = new Map<string, number>();
  for (const r of results ?? []) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);

  return (
    <Dialog
      open={open}
      onClose={close}
      size="lg"
      eyebrow="Simulated delivery"
      title="Send batch via WhatsApp (simulated)"
      description="No WhatsApp message is ever sent from this proof of concept."
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={close} className={btnSecondary}>
            {results ? "Close" : "Cancel"}
          </button>
          {!results ? (
            <button type="button" onClick={() => void simulate()} disabled={sending || ids.length === 0 || !canSend} className={btnPrimary}>
              {sending ? (
                <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" strokeWidth={1.75} aria-hidden />
              ) : (
                <MessageCircle className="size-4" strokeWidth={1.75} aria-hidden />
              )}
              Simulate for {plural(ids.length, "student")}
            </button>
          ) : null}
        </div>
      }
    >
      {!results ? (
        <div className="space-y-4 text-sm">
          {releaseCheck.loading ? <p role="status" className="text-sm text-fg-muted">Checking released reports...</p> : null}
          {releaseCheck.data?.length ? <Notice tone="warn">Release the report first: {releaseCheck.data.map((id) => names.get(id) ?? String(id)).join(", ")}.</Notice> : null}
          {releaseCheck.error ? <Notice tone="bad">{errorMessage(releaseCheck.error)}</Notice> : null}
          <Notice tone="warn">
            WhatsApp Business delivery needs an approved message template, guardian consent and a data-residency decision;
            none is approved yet (mode: {whatsappMode || "blocked"}). This records a delivery attempt per student and creates a
            signed, time-limited PDF link instead.
          </Notice>
          <p className="text-fg-muted">
            {ids.length > 0
              ? `${plural(ids.length, "report")} in the current view must be released before delivery.`
              : "No completed reports in the current view."}
            {truncated ? ` Only the first ${MAX_DELIVERY_IDS} are sent per request.` : ""}
          </p>
          <div className="space-y-1.5">
            <label htmlFor="wa-recipient" className={cn(labelCls, "block")}>
              Test recipient <span className="font-normal">(optional, stored masked)</span>
            </label>
            <input
              id="wa-recipient"
              value={recipient}
              onChange={(e) => setRecipient(e.target.value)}
              maxLength={20}
              inputMode="tel"
              placeholder="+91 98xxxxxx10"
              className={fieldClass}
            />
          </div>
          {error ? (
            <p role="alert" className="flex items-start gap-2 text-heading">
              <CircleX className="mt-0.5 size-4 shrink-0 text-bad-600" strokeWidth={1.75} aria-hidden />
              {error}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-medium text-heading">
            <Ban className="size-4 text-bad-600" strokeWidth={1.75} aria-hidden />
            {plural(results.length, "delivery", "deliveries")} recorded, none sent.
            {[...counts.entries()].map(([status, n]) => (
              <Tag key={status} tone={statusLook(status).tone}>
                {n} {statusLook(status).label.toLowerCase()}
              </Tag>
            ))}
          </p>
          <ul className="divide-y divide-line-soft rounded-control border border-line">
            {results.map((d) => {
              const look = statusLook(d.status);
              const expires = formatExpiry(d.link_expires_at);
              return (
                <li key={d.id} className="space-y-1 px-3 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-heading">
                      {names.get(d.submission_id) ?? `Submission #${d.submission_id}`}
                    </span>
                    <Tag tone={look.tone}>{look.label}</Tag>
                  </div>
                  <p className="text-xs text-fg-muted">
                    {[d.detail, d.recipient_masked ? `to ${d.recipient_masked}` : "", d.template_name ? `template ${d.template_name}` : ""]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                  {d.download_url ? (
                    <a
                      href={downloadUrl(d.download_url)}
                      target="_blank"
                      rel="noreferrer"
                      className={cn(link, "inline-flex items-center gap-1 text-xs")}
                    >
                      Signed PDF link{expires ? ` (expires ${expires})` : ""}
                      <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden />
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Dialog>
  );
}

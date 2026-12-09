"use client";

import type { ReactNode } from "react";
import { Building2 } from "lucide-react";
import { IllustrativePill } from "@/components/shared/illustrative-pill";
import { PageHeader as UiPageHeader } from "@/components/ui/page-header";
import { Panel as UiPanel } from "@/components/ui/panel";
import type { IconProp } from "@/components/ui/icon";
import { Tag } from "@/components/ui/tag";
import { ErrorState, PanelSkeleton } from "@/components/ui/states";
import { btn, focusRing as uiFocusRing, th } from "@/components/ui/styles";
import { errorCode, errorMessage, errorStatus } from "@/lib/api";

/** Focus ring shared by every control on the owner / integrations / journey pages (accent-600, 6.1:1 on white). */
export const focusRing = uiFocusRing;

/** Secondary button (white, line-strong border). */
export const btnQuiet = btn.secondary;

/** Table header cell and thead row. */
export const thCls = th;
export const theadCls = "border-b border-border bg-table-head text-table-head-foreground";

/** Small rectangular status tag; pair with a tone such as "bg-warn-50 text-warning" (or use tag(tone)). */
export const tagCls = "inline-flex items-center gap-1 whitespace-nowrap rounded-tag px-2 py-0.5 text-xs font-medium";

/** Page header: title, one-line description, actions on the right (the `PageHeader` in components/ui). */
export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  return <UiPageHeader title={title} description={description} controls={actions} />;
}

/** White panel with a header row (`Panel` in components/ui); `id` is the heading id. */
export function Panel({
  id,
  title,
  subtitle,
  action,
  icon = Building2,
  tone,
  className,
  children,
}: {
  id: string;
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  icon?: IconProp;
  tone?: "default" | "plan" | "warn" | "info";
  className?: string;
  children?: ReactNode;
}) {
  return (
    <UiPanel titleId={id} title={title} description={subtitle} action={action} icon={icon} tone={tone} className={className}>
      <div className="min-w-0 space-y-3">{children}</div>
    </UiPanel>
  );
}

/** Empty-state line inside a panel (left-aligned). */
export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="py-2 text-sm text-fg-muted">{children}</p>;
}

/** Plain-language next step for the coded API errors. */
const CODE_HINTS: Record<string, string> = {
  ai_not_configured: "Add ANTHROPIC_API_KEY to .env and restart the API.",
  fallback_unavailable: "Set OPENAI_API_KEY and LLM_FALLBACK=1 in .env, then restart the API.",
  ai_failed: "The provider call failed. Try again in a minute.",
  lms_disabled: "LMS export is switched off (LMS_API=0 in .env). Set LMS_API=1 and restart the API.",
  missing_api_key: "Send the key in the X-API-Key header.",
  invalid_api_key: "The key is wrong or has been revoked (HTTP 403).",
  invalid_since: "Use an ISO date such as 2026-11-01.",
  unknown_topic: "That topic has no results in this batch. Pick another topic.",
  no_results: "No graded sheets in this batch yet. Grade sheets on the Intake page or pick another batch.",
  unknown_batch: "That batch no longer exists. Reload the page.",
  unknown_institution: "That institution no longer exists. Reload the page.",
  unknown_key: "That key no longer exists. Reload the list.",
};

/** errorMessage() plus a hint for coded errors, and a clear note when a route is missing on an older API. */
function describeError(err: unknown): { message: string; hint: string | null; code: string | null } {
  const code = errorCode(err);
  if (code === null && errorStatus(err) === 404) {
    return {
      message: "Could not load this section: the server does not offer it yet.",
      hint: "Try again in a moment.",
      code: "not_offered",
    };
  }
  return { message: errorMessage(err), hint: code ? (CODE_HINTS[code] ?? null) : null, code };
}

/** Inline error: what failed, the next step and a "Try again" button (`ErrorState` in components/ui). */
export function ErrorNote({
  error,
  onRetry,
  retrying = false,
  className,
  prefix,
}: {
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
  prefix?: string;
}) {
  const { message, hint, code } = describeError(error);
  // A coded API error reads as plain words, so it leads. A network failure or a server error does
  // not: the headline says what failed and the raw text goes under "Details".
  const plain = code !== null;
  const what = plain
    ? `${prefix ? `${prefix}: ` : ""}${message}`
    : `${prefix ?? "Could not load this section"}. The server did not answer.`;
  return (
    <ErrorState
      what={what}
      hint={hint ?? (plain ? null : "Check that the server is running, then try again.")}
      detail={plain ? undefined : message}
      onRetry={onRetry}
      retrying={retrying}
      className={className}
    />
  );
}

/** Card-shaped loading placeholder (static blocks, no pulse). */
export function CardSkeleton({ rows = 4, className, label }: { rows?: number; className?: string; label: string }) {
  return <PanelSkeleton rows={rows} label={label} className={className} />;
}

/** "Sample data" pill for is_demo rows (IllustrativePill with the sample label). */
export function SamplePill({ className, title }: { className?: string; title?: string }) {
  return (
    <IllustrativePill
      label="Sample data"
      title={title ?? "Synthetic sample records (is_demo), generated locally without AI calls - not real students."}
      className={className}
    />
  );
}

/** Quiet "sample" tag for a single sample row in a table. */
export function DemoTag() {
  return (
    <Tag title="Sample batch (is_demo) - synthetic records" tone="neutral">
      Sample
    </Tag>
  );
}

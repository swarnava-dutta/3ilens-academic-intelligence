"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { useSession } from "@/components/shell/session-context";
import Link from "next/link";
import { useState } from "react";
import { ChevronDown, Server } from "lucide-react";
import type { HealthState } from "@/components/app-shell";
import { ErrorState, focusRing, link, Notice, Panel, Tag } from "@/components/ui";
import { API_BASE_URL } from "@/lib/api";
import { cn } from "@/lib/utils";

function apiPort(): string {
  const match = /:(\d+)\/?$/.exec(API_BASE_URL.trim());
  return match ? match[1] : "8000";
}

const BACKEND_COMMAND = String.raw`cd backend && .venv\Scripts\python -m uvicorn main:app --reload --port ` + apiPort();

/**
 * Server unreachable (an error with "Try again") or grading switched off (a warning notice);
 * renders nothing when all is well. Provider names, keys and commands stay under "Details".
 */
export function AiReadinessBanner({ health, error, loading, refresh }: HealthState) {
  const staff = useStaffRoutes();
  const { role } = useSession();
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    setRetrying(true);
    try {
      await refresh();
    } finally {
      setRetrying(false);
    }
  }

  if (error) {
    return (
      <Panel title="Grading service status" icon={Server} action={<Tag tone="bad">Unavailable</Tag>}>
        <ErrorState
          what="Could not reach the grading server."
          hint={
            health
              ? "The figures below are from the last answer; the page reconnects on its own."
              : "Sheets cannot be uploaded or listed until it answers. Check that the server is running, then try again."
          }
          onRetry={() => void retry()}
          retrying={retrying}
          detail={`${error}\n\nStart everything with start.bat in the project folder, or the backend on its own with:\n${BACKEND_COMMAND}`}
        />
      </Panel>
    );
  }

  if (loading || !health || health.ai_ready) return null;

  const missing = health.missing_configuration.length ? health.missing_configuration : ["AI provider configuration"];

  return (
    <Panel title="Grading service status" icon={Server} tone="warn" action={<Tag tone="warn">Grading paused</Tag>}>
      <Notice
        tone="warn"
        title="Reading and grading are switched off on this server."
        action={
          role === "admin" ? (
            <Link href={staff.integrations} className={cn(link, "inline-flex min-h-11 max-w-full items-center sm:min-h-9")}>
              Open technical settings
            </Link>
          ) : undefined
        }
      >
        <p>
          Sheets can be uploaded, but they are not read or graded until the provider keys are added.{" "}
          {role === "admin" ? "Add the keys in Settings." : "The institute owner can add the keys in Settings."}
        </p>
        <details className="group mt-1 min-w-0 text-xs text-fg-muted">
          <summary className={cn("flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-control font-semibold hover:text-heading sm:min-h-9 [&::-webkit-details-marker]:hidden", focusRing)}>
            Details
            <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden />
          </summary>
          <p className="mt-1 break-words">
            Missing:{" "}
            {missing.map((item, i) => (
              <span key={item}>
                {i > 0 ? ", " : null}
                <code className="break-all font-mono">{item}</code>
              </span>
            ))}
            .
          </p>
        </details>
      </Notice>
    </Panel>
  );
}

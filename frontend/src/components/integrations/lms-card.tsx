"use client";

import { useCallback, useState, type ReactNode } from "react";
import { ChevronDown, CircleCheck, CircleMinus, ExternalLink, Plug, Share2 } from "lucide-react";
import { ErrorNote } from "@/components/owner/states";
import { Notice, Panel, PanelSkeleton, Tag, btn, focusRing, link } from "@/components/ui";
import { API_BASE_URL, getLmsInfo, lmsUrl } from "@/lib/api";
import type { LmsEndpoint } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";
import { CopyButton } from "./copy-button";

/** Endpoints whose rows are results (they accept include_provisional). */
function takesResultFilters(path: string): boolean {
  return /results|topic-mastery/.test(path);
}

/** curl example for an endpoint, e.g. curl -H "X-API-Key: $KEY" "<url>" -o results.csv */
function curlFor(endpoint: LmsEndpoint, headerName: string): string {
  const url = lmsUrl(endpoint.path, takesResultFilters(endpoint.path) ? { include_provisional: true } : undefined);
  const file = endpoint.path.split("/").pop() || "export";
  const isCsv = /csv/i.test(endpoint.format) || file.endsWith(".csv");
  return `curl -H "${headerName}: $KEY" \\\n  "${url}"${isCsv ? ` -o ${file}` : ""}`;
}

function Setting({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="border-b border-line-soft py-2 last:border-b-0">
      <dt className="text-xs text-fg-muted">{term}</dt>
      <dd className="mt-0.5 min-w-0 text-dense text-fg">{children}</dd>
    </div>
  );
}

/**
 * LMS export (FR-5.10) as two panels: the settings (on or off, header, keys, filters, docs) and the
 * endpoint list with a curl line for each. They share one request.
 */
export function LmsCard({
  settingsClassName,
  endpointsClassName,
}: {
  /** Grid placement of the settings panel. */
  settingsClassName?: string;
  /** Grid placement of the endpoints panel. */
  endpointsClassName?: string;
} = {}) {
  const fetcher = useCallback(() => getLmsInfo(), []);
  const [allEndpoints, setAllEndpoints] = useState(false);
  const { data, error, loading, reload } = useAsync(fetcher);

  if (!data && loading) {
    return (
      <>
        <PanelSkeleton rows={4} label="Loading the LMS export settings" className={settingsClassName} />
        <PanelSkeleton rows={5} label="Loading the export endpoints" className={endpointsClassName} />
      </>
    );
  }

  const docsHref = data ? `${API_BASE_URL.replace(/\/+$/, "")}${data.docs_path}` : null;
  const header = data?.header_name || "X-API-Key";

  return (
    <>
      <Panel
        id="lms"
        titleId="lms-title"
        title="LMS export"
        icon={Plug}
        tone="info"
        description="Read-only results for an LMS or school ERP."
        className={cn("h-full", settingsClassName)}
        action={
          data ? (
            data.enabled ? (
              <Tag tone="ok" icon={CircleCheck}>
                On
              </Tag>
            ) : (
              <Tag tone="neutral" icon={CircleMinus}>
                Off
              </Tag>
            )
          ) : null
        }
      >
        {error ? <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Could not load the LMS export settings" /> : null}
        {data ? (
          <>
            {!data.enabled ? (
              <Notice tone="warn" className="mb-2">
                <span className="min-w-0">
                  Export is switched off (<code className="font-mono whitespace-nowrap">LMS_API=0</code> in .env), so every call
                  answers 503 until you set <code className="font-mono whitespace-nowrap">LMS_API=1</code> and restart the API.
                  Keys can still be managed.
                </span>
              </Notice>
            ) : null}
            <dl>
              <Setting term="Header">
                <div className={cn("flex min-h-11 max-w-full items-center overflow-x-auto overscroll-x-contain rounded-control sm:min-h-0", focusRing)} role="region" aria-label="API key header format" tabIndex={0}>
                  <code className="shrink-0 font-mono whitespace-nowrap text-heading">{header}: &lt;key&gt;</code>
                </div>
              </Setting>
              <Setting term="Active keys">
                <span className="tabular-nums">
                  {data.active_keys} created here
                  {data.env_key_configured ? ", and 1 from LMS_API_KEY in .env" : ""}
                </span>
              </Setting>
              <Setting term="Result scope">
                <code className="font-mono text-xs whitespace-nowrap">include_provisional=true</code>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Released results only by default. Add this flag to include provisional results.
                </p>
              </Setting>
              <Setting term="Sample rows">
                <code className="font-mono text-xs whitespace-nowrap">include_demo=false</code>
                <p className="mt-0.5 text-xs text-fg-muted">
                  Included by default. Add this flag to exclude sample rows.
                </p>
              </Setting>
              <Setting term="Documentation">
                {docsHref ? (
                  <a href={docsHref} target="_blank" rel="noreferrer" className={cn(link, "inline-flex min-h-11 items-center gap-1 sm:min-h-0")}>
                    Open the API docs
                    <ExternalLink className="size-3.5" strokeWidth={1.75} aria-hidden />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : (
                  "—"
                )}
              </Setting>
            </dl>
          </>
        ) : null}
      </Panel>

      {data ? (
        <Panel
          id="lms-endpoints"
          title="Export endpoints"
          icon={Share2}
          description={
            <>
              Replace <code className="font-mono">$KEY</code> with a key from the list. Keep it in an environment variable,
              never in a shared document.
            </>
          }
          flush
          className={endpointsClassName}
        >
          <ul className="grid min-w-0 grid-cols-1 gap-2.5 px-3 pb-3 min-[701px]:grid-cols-2 min-[1101px]:grid-cols-3 sm:px-4">
            {(allEndpoints ? data.endpoints : data.endpoints.slice(0, 3)).map((e) => {
              const curl = curlFor(e, header);
              return (
                <li
                  key={`${e.method}-${e.path}`}
                  className="grid min-w-0 content-start gap-2 rounded-panel border border-border bg-surface p-[13px] text-left"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <code className="min-w-0 max-w-full break-all font-mono text-dense text-heading" title={`${e.method} ${e.path}`}>
                        <span className="text-fg-muted">{e.method}</span> {e.path}
                      </code>
                      <Tag tone="info">{e.format.toUpperCase()}</Tag>
                    </p>
                    <p className="mt-1 text-dense text-fg-muted">{e.description}</p>
                  </div>
                  <details className="group min-w-0">
                    <summary className={cn("inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-control text-xs font-semibold text-primary sm:min-h-6", focusRing)}>
                      <ChevronDown className="size-3.5 shrink-0 group-open:rotate-180" strokeWidth={1.75} aria-hidden />
                      Request example
                    </summary>
                    <pre
                      className={cn("my-2 min-w-0 max-w-full overflow-x-auto overscroll-x-contain whitespace-pre break-normal rounded-control bg-sunken px-2.5 py-2 font-mono text-xs leading-relaxed text-fg", focusRing)}
                      role="region"
                      aria-label={`curl command for ${e.path}`}
                      tabIndex={0}
                    >
                      <code>{curl}</code>
                    </pre>
                    <CopyButton text={curl} ariaLabel={`Copy the curl line for ${e.path}`} className="justify-self-start" />
                  </details>
                </li>
              );
            })}
          </ul>
          {data.endpoints.length > 3 ? <div className="px-4 pb-3"><button type="button" className={btn.quiet} aria-expanded={allEndpoints} onClick={() => setAllEndpoints((v) => !v)}>{allEndpoints ? "Show fewer" : `View all ${data.endpoints.length} endpoints`}</button></div> : null}
        </Panel>
      ) : null}
    </>
  );
}

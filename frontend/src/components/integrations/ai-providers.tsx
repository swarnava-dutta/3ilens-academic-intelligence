"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import Link from "next/link";
import { useCallback, useId, useState, type ReactNode } from "react";
import { ChevronDown, CircleCheck, CircleMinus, CircleX, FlaskConical, History, LoaderCircle, Network, Settings2, TriangleAlert } from "lucide-react";
import { fmtDateTime } from "@/components/owner/format";
import { ErrorNote } from "@/components/owner/states";
import { stageLabel } from "@/components/report/llm-route";
import { Button, DataTable, Disclosure, ErrorState, Notice, Panel, PanelSkeleton, Tag, btn, focusRing, link, type DataTableColumn } from "@/components/ui";
import { errorMessage, errorStatus, getLlmChain, runLlmDrill } from "@/lib/api";
import { inr } from "@/lib/format";
import type { LlmDrillResult, LlmProvider, LlmRoute, ModelInvocation } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { cn } from "@/lib/utils";

const cap = (text: string) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

/** "anthropic" + "claude-sonnet-5-5" -> "Claude"; "openai" + "gpt-4o" -> "GPT-4o". */
function providerLabel(provider: string | null, model: string | null): string {
  const p = (provider ?? "").toLowerCase();
  const m = model ?? "";
  if (p.includes("anthropic") || /^claude/i.test(m)) return "Claude";
  if (/^gpt-4o/i.test(m)) return `GPT-4o${m.length > 6 ? ` (${m})` : ""}`;
  if (p.includes("openai")) return m || "OpenAI";
  if (p.includes("gemini") || p.includes("google")) return "Gemini";
  return m || provider || "unknown";
}

/** Route line, e.g. "Claude, then GPT-4o (simulated_outage)". */
function RouteTag({ route }: { route: LlmRoute }) {
  const primary = providerLabel(route.primary_provider, route.primary_model);
  const served = route.served_provider ? providerLabel(route.served_provider, route.served_model) : "no answer";
  return (
    <Tag
      tone={route.fell_back ? "warn" : "ok"}
      icon={route.fell_back ? TriangleAlert : CircleCheck}
      className="whitespace-normal [&>span]:overflow-visible [&>span]:whitespace-normal"
      title={`${route.attempts} attempt${route.attempts === 1 ? "" : "s"}${route.cross_vendor ? ", cross-vendor fallback (not residency-approved)" : ""}`}
    >
      {route.fell_back ? (
        <>
          {primary} failed, served by {served}
          {route.reason ? <span className="font-normal"> ({route.reason})</span> : null}
        </>
      ) : (
        <>Served by {primary}</>
      )}
    </Tag>
  );
}

function CallsTable({ calls }: { calls: ModelInvocation[] }) {
  const [all, setAll] = useState(false);
  if (!calls.length) return null;
  const shown = all ? calls : calls.slice(0, 5);
  const ok = (c: ModelInvocation) => c.status === "ok" || c.status === "cache_hit";
  const columns: readonly DataTableColumn<ModelInvocation>[] = [
    {
      key: "provider",
      header: "Provider / model",
      cell: (c) => (
        <span className="block min-w-0">
          <span className="break-words">{c.provider}</span>
          <span className="block break-all font-mono text-xs font-normal text-fg-muted">{c.model_served ?? c.model_requested}</span>
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      cell: (c) => (
        <span className="block min-w-0">
          <Tag tone={ok(c) ? "ok" : "bad"} icon={ok(c) ? CircleCheck : CircleX}>{c.status}</Tag>
          {c.error_code ? <span className="block break-all font-mono text-xs text-fg-muted">{c.error_code}</span> : null}
        </span>
      ),
    },
    { key: "latency", header: "Latency", align: "right", cell: (c) => <span>{c.latency_ms} ms</span> },
    { key: "tokens", header: "Tokens in / out", align: "right", cell: (c) => <span>{c.input_tokens} / {c.output_tokens}</span> },
    { key: "cost", header: "Cost", align: "right", cell: (c) => <span>{c.cost_inr === null ? "Unknown" : inr(c.cost_inr, 3)}</span> },
  ];
  return (
    <>
      <DataTable columns={columns} rows={shown} rowKey={(c) => c.id} caption="Provider calls made by the drill" />
      {calls.length > 5 ? (
        <Button variant="quiet" size="sm" className="mt-2" aria-expanded={all} onClick={() => setAll((value) => !value)}>
          {all ? "Show fewer calls" : `View all ${calls.length} calls`}
        </Button>
      ) : null}
    </>
  );
}

function Drill({ onDone }: { onDone: () => void }) {
  const [simulate, setSimulate] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<LlmDrillResult | null>(null);
  const [error, setError] = useState<unknown>(null);

  async function run() {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      setResult(await runLlmDrill({ simulate_outage: simulate }));
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setRunning(false);
    }
  }

  return (
    <Panel title="Fallback drill" icon={FlaskConical} className="h-full">
      <p className="mt-0.5 text-dense text-fg-muted">
        Grades one built-in sample answer through the chain. It makes real provider calls, about Rs 1 to 2 a run.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="inline-flex min-h-11 items-center gap-2 text-sm text-fg">
          <input
            type="checkbox"
            checked={simulate}
            onChange={(e) => setSimulate(e.target.checked)}
            className={cn("size-4 accent-primary", focusRing)}
          />
          Simulate a Claude outage
        </label>
        <button type="button" className={btn.secondary} onClick={() => void run()} disabled={running}>
          {running ? <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden /> : null}
          {running ? "Running the drill" : "Run fallback drill"}
        </button>
      </div>
      <div className="mt-3 space-y-3" aria-live="polite">
        {error ? <ErrorNote error={error} prefix="The drill failed" /> : null}
        {result ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <RouteTag route={result.route} />
              <Tag tone={result.ok ? "ok" : "bad"}>
                {result.ok ? "Answer graded" : "No answer"}
              </Tag>
              <span className="text-xs tabular-nums text-fg-muted">
                {result.sample_marks === null ? "—" : result.sample_marks}/{result.sample_max_marks} marks,{" "}
                {(result.latency_ms / 1000).toFixed(1)} s in all
              </span>
            </div>
            <p className="text-sm text-fg">{result.message}</p>
            <CallsTable calls={result.calls ?? []} />
          </>
        ) : null}
      </div>
    </Panel>
  );
}

/** What happened to one call in the fallback log: served by the fallback, skipped (simulated outage) or failed. */
function FallbackOutcome({ call }: { call: ModelInvocation }) {
  if (call.status === "ok") {
    return call.fell_back ? (
      <Tag tone="warn" icon={TriangleAlert}>
        Served by the fallback
      </Tag>
    ) : (
      <Tag tone="ok" icon={CircleCheck}>
        Served
      </Tag>
    );
  }
  if (call.error_code === "simulated_outage") {
    return (
      <Tag tone="neutral" icon={CircleMinus}>
        Primary skipped, simulated outage
      </Tag>
    );
  }
  return (
    <Tag tone="bad" icon={CircleX}>
      Failed{call.error_code ? `: ${call.error_code}` : ""}
    </Tag>
  );
}

const FALLBACKS_SHOWN = 5;

/** The latest fallbacks: the first five, the rest behind "Show all". */
function FallbackList({ calls }: { calls: ModelInvocation[] }) {
  const staff = useStaffRoutes();
  const [all, setAll] = useState(false);
  const shown = all ? calls : calls.slice(0, FALLBACKS_SHOWN);
  return (
    <>
      <ul className="mt-2 divide-y divide-line-soft border-y border-line-soft">
        {shown.map((c) => (
          <li key={c.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2 text-dense">
            <span className="text-xs whitespace-nowrap tabular-nums text-fg-muted">{fmtDateTime(c.created_at)}</span>
            <span className="text-fg">{stageLabel(c.purpose)}</span>
            <span className="min-w-0 break-all font-mono text-xs text-fg-muted">
              {c.provider}, {c.model_served ?? c.model_requested}
            </span>
            <FallbackOutcome call={c} />
            {c.submission_id ? (
              <Link href={staff.report(c.submission_id)} className={cn(link, "inline-flex min-h-11 items-center text-xs sm:min-h-0")}>
                Sheet {c.submission_id}
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {calls.length > FALLBACKS_SHOWN ? (
        <button type="button" onClick={() => setAll((v) => !v)} aria-expanded={all} className={cn(btn.secondary, "mt-3")}>
          {all ? "Show fewer" : `Show all ${calls.length}`}
        </button>
      ) : null}
    </>
  );
}

function Configured({ p }: { p: LlmProvider }) {
  return p.configured ? (
    <Tag tone="ok" icon={CircleCheck}>
      Configured
    </Tag>
  ) : (
    <Tag tone="neutral" icon={CircleMinus}>
      Not configured
    </Tag>
  );
}

function Notes({ p }: { p: LlmProvider }) {
  return (
    <>
      {p.deprecation ? (
        <Notice tone="warn" className="mb-1">
          <span>
            {p.model}: {p.deprecation}
            {p.role === "fallback" ? ". Set LLM_FALLBACK_MODEL in .env before then." : ""}
          </span>
        </Notice>
      ) : null}
      <p className="mt-1 text-fg-muted">{p.residency_note}</p>
    </>
  );
}

function Setting({ term, children }: { term: ReactNode; children: ReactNode }) {
  return (
    <div className="border-b border-line-soft py-2 last:border-b-0">
      <dt className="text-xs text-fg-muted">{term}</dt>
      <dd className="mt-0.5 text-dense text-fg">{children}</dd>
    </div>
  );
}

/** AI provider chain (FR-3.10): providers, fallback switches, trigger codes, drill and recent fallbacks. */
export function AiProvidersCard({ className }: { className?: string } = {}) {
  const [allProviders, setAllProviders] = useState(false);
  const [showNote, setShowNote] = useState(false);
  const noteId = useId();
  const fetcher = useCallback(() => getLlmChain(), []);
  const { data, error, loading, reload } = useAsync(fetcher);

  if (!data && loading) return <PanelSkeleton rows={4} label="Loading the AI provider status" className={className} />;

  return (
    <Panel
      id="ai-chain"
      titleId="ai-chain-title"
      title="AI providers"
      icon={Network}
      description="Claude is the primary provider. When a call fails with a trigger code, reading, grading and voice mapping retry on the fallback model."
      flush={Boolean(data)}
      className={className}
    >
      {error && !data ? (
        <ErrorState
          what="Could not load the AI provider status."
          hint="Grading is not affected; this only reads the provider settings. Try again in a minute."
          onRetry={() => void reload()}
          retrying={loading}
          detail={`${errorStatus(error) ? `HTTP ${errorStatus(error)}: ` : ""}${errorMessage(error)}`}
        />
      ) : null}
      {data ? (
        <>
          {error ? (
            <div className="px-4 pb-3">
              <ErrorNote error={error} onRetry={() => void reload()} retrying={loading} prefix="Refresh failed, showing the last status" />
            </div>
          ) : null}
          <ul className="grid min-w-0 grid-cols-1 gap-2.5 px-3 pb-3 min-[701px]:grid-cols-2 min-[1101px]:grid-cols-3 sm:px-4">
            {(allProviders ? data.providers : data.providers.slice(0, 3)).map((p) => (
              <li key={`${p.role}-${p.provider}-${p.model}`} className="min-w-0 rounded-panel border border-border bg-surface p-[13px] text-left">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Tag tone={p.role === "primary" ? "info" : "neutral"}>{cap(p.role)}</Tag>
                  <Configured p={p} />
                </div>
                <h4 className="mt-2 text-base font-bold text-heading">{providerLabel(p.provider, p.model)}</h4>
                {providerLabel(p.provider, p.model) !== p.model ? (
                  <p className="mt-1 break-all font-mono text-xs text-fg-muted">{p.model}</p>
                ) : null}
                <p className="mt-1 break-words text-xs text-fg-muted">{p.provider} · {p.stages.length ? p.stages.join(" · ") : "No stages"}</p>
                <details className="group mt-1 text-xs">
                  <summary className={cn("flex min-h-11 cursor-pointer items-center gap-1 rounded-control font-semibold text-primary sm:min-h-6", focusRing)}><ChevronDown className="size-4 shrink-0 group-open:rotate-180" strokeWidth={1.75} aria-hidden />Provider details</summary>
                  <Notes p={p} />
                </details>
              </li>
            ))}
          </ul>
          {data.providers.length > 3 ? <div className="px-4 pb-3"><button type="button" className={btn.quiet} aria-expanded={allProviders} onClick={() => setAllProviders((v) => !v)}>{allProviders ? "Show fewer" : `View all ${data.providers.length} providers`}</button></div> : null}

          <div className="min-w-0 px-3 pb-3 sm:px-4">
            <Panel title="Provider settings" icon={Settings2}>
              <dl className="mt-1">
                <Setting term={<>Fallback (<code className="font-mono">LLM_FALLBACK</code>)</>}>
                  <Tag tone={data.fallback_enabled ? "ok" : "neutral"}>
                    {data.fallback_enabled ? "On" : "Off"}
                  </Tag>
                </Setting>
                <Setting term={<>Simulated outage (<code className="inline-block max-w-full truncate align-bottom font-mono" title="LLM_SIMULATE_PRIMARY_OUTAGE">LLM_SIMULATE_PRIMARY_OUTAGE</code>), read-only</>}>
                  <Tag tone={data.simulate_outage ? "warn" : "neutral"} className="whitespace-nowrap">
                    {data.simulate_outage ? "On: every Claude call is skipped" : "Off"}
                  </Tag>
                </Setting>
                <Setting term="Trigger codes">
                  {data.trigger_codes.length ? (
                    <span className="flex flex-wrap gap-2">
                      {data.trigger_codes.map((c) => (
                        <code key={c} title={c} className="min-w-0 max-w-full truncate whitespace-nowrap rounded-tag bg-sunken px-1.5 py-0.5 font-mono text-xs text-fg">
                          {c}
                        </code>
                      ))}
                    </span>
                  ) : (
                    "—"
                  )}
                </Setting>
              </dl>
              {data.note ? (
                <Notice className="mt-2">
                  <p id={noteId} className={cn(!showNote && "line-clamp-2")}>{data.note}</p>
                  <button
                    type="button"
                    className={cn(btn.quiet, "mt-1 text-xs")}
                    aria-expanded={showNote}
                    aria-controls={noteId}
                    aria-label={showNote ? "Show less of the provider settings note" : "Show more of the provider settings note"}
                    onClick={() => setShowNote((value) => !value)}
                  >
                    {showNote ? "Less" : "More"}
                  </button>
                </Notice>
              ) : null}
            </Panel>
          </div>

          <Disclosure summary="Diagnostics: recent fallbacks and a fallback drill" className="px-3 pb-3 sm:px-4">
            <div className="mt-2 grid min-w-0 items-stretch gap-3 min-[701px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
              <Panel title="Recent fallbacks" icon={History} className="h-full">
                {data.recent_fallbacks.length === 0 ? (
                  <p className="mt-1 text-dense text-fg-muted">No call has fallen back yet.</p>
                ) : (
                  <FallbackList calls={data.recent_fallbacks} />
                )}
              </Panel>
              <Drill onDone={() => void reload()} />
            </div>
          </Disclosure>
        </>
      ) : null}
    </Panel>
  );
}

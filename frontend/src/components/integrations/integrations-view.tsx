"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { dayText } from "@/components/owner/owner-ui";
import { Disclosure } from "@/components/ui";
import { getLlmChain, getLmsInfo } from "@/lib/api";
import { plural } from "@/lib/format";
import { useAsync } from "@/lib/use-async";
import { AiProvidersCard } from "./ai-providers";
import { ApiKeysCard } from "./api-keys";
import { LmsCard } from "./lms-card";

const subscribeHash = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

/** "LMS export on · 0 active API keys · AI providers configured · last fallback 9 Dec" (parts that failed to load are left out). */
function useStatusLine(): string {
  const fetcher = useCallback(() => Promise.allSettled([getLmsInfo(), getLlmChain()]), []);
  const { data } = useAsync(fetcher);
  if (!data) return "Checking status";
  const lms = data[0].status === "fulfilled" ? data[0].value : null;
  const chain = data[1].status === "fulfilled" ? data[1].value : null;
  const parts: string[] = [];
  if (lms) parts.push(`LMS export ${lms.enabled ? "on" : "off"}`, plural(lms.active_keys, "active API key"));
  if (chain) {
    const ready = chain.providers.filter((p) => p.configured).length;
    parts.push(ready === chain.providers.length ? "AI providers configured" : `${ready} of ${chain.providers.length} AI providers configured`);
    const last = chain.recent_fallbacks[0]?.created_at;
    parts.push(last ? `last fallback ${dayText(last)}` : "no fallbacks yet");
  }
  return parts.join(" · ") || "Status unavailable";
}

/**
 * API keys, LMS and AI providers: the owner's technical settings, folded on Settings behind one
 * status line. Opens on its own for the #technical link (the old Integrations page redirects there).
 */
export function TechnicalSettings() {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const [toggled, setToggled] = useState<boolean | null>(null);
  const open = toggled ?? hash === "#technical";
  const status = useStatusLine();
  return (
    <section id="technical" aria-label="Integrations and AI" className="min-w-0 scroll-mt-20">
      <Disclosure
        open={open}
        onToggle={setToggled}
        className="rounded-panel border border-panel-border bg-panel px-3 shadow-panel sm:px-4"
        summaryClassName="py-3"
        summary={<>
          <span className="block text-base font-bold text-heading">Integrations &amp; AI (for your IT team)</span>
          <span className="mt-0.5 block text-xs font-normal text-fg-muted">{status}</span>
        </>}
      >
        {open ? (
          <div className="grid min-w-0 items-stretch gap-3 pb-3 sm:pb-4 min-[1101px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
            <ApiKeysCard />
            <LmsCard endpointsClassName="min-[1101px]:col-span-2" />
            <AiProvidersCard className="min-[1101px]:col-span-2" />
          </div>
        ) : null}
      </Disclosure>
    </section>
  );
}

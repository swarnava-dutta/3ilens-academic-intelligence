"use client";

import { AiProvidersCard } from "./ai-providers";
import { ApiKeysCard } from "./api-keys";
import { LmsCard } from "./lms-card";

/** API keys, LMS and AI providers: the owner's technical settings, shown as sections on Settings. */
export function TechnicalSettings() {
  return (
    <section id="technical" aria-labelledby="technical-title" className="min-w-0 scroll-mt-20 space-y-3">
      <h2 id="technical-title" className="text-lg font-bold text-heading">Technical settings</h2>
      <div className="grid min-w-0 items-stretch gap-3 min-[1101px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <ApiKeysCard />
        <LmsCard endpointsClassName="min-[1101px]:col-span-2" />
        <AiProvidersCard className="min-[1101px]:col-span-2" />
      </div>
    </section>
  );
}

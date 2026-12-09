"use client";

import { PageHeader } from "@/components/ui";
import { AiProvidersCard } from "./ai-providers";
import { ApiKeysCard } from "./api-keys";
import { LmsCard } from "./lms-card";

/**
 * /integrations: API keys beside the LMS export settings, the export endpoints with curl lines
 * (FR-5.10), then the AI provider chain with its fallback drill (FR-3.10).
 */
export function IntegrationsView() {
  return (
    <div className="min-w-0 space-y-3">
      <PageHeader
        title="Data & integration"
        description="Export results to an LMS or school ERP with an API key, and check which AI providers grade the sheets."
      />
      <div className="grid min-w-0 items-stretch gap-3 min-[1101px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <ApiKeysCard />
        <LmsCard endpointsClassName="min-[1101px]:col-span-2" />
        <AiProvidersCard className="min-[1101px]:col-span-2" />
      </div>
    </div>
  );
}

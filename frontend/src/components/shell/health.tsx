"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage, getFilters, getHealth } from "@/lib/api";
import type { Batch, Health } from "@/lib/types";

/* ------------------------------------------------------------------ */
/* Health context: one GET /api/health poller shared by each area      */
/* ------------------------------------------------------------------ */

export interface HealthState {
  /** Last good /api/health payload (kept while the API is briefly unreachable). */
  health: Health | null;
  /** errorMessage() text of the most recent failed health check, null when healthy. */
  error: string | null;
  /** True until the first health check settles. */
  loading: boolean;
  /** Every batch (GET /api/filters): null while loading, [] when unavailable. */
  batches: Batch[] | null;
  /** Re-read health and the batch list now (e.g. after saving a batch's exam date). */
  refresh: () => Promise<void>;
}

const HealthContext = createContext<HealthState>({
  health: null,
  error: null,
  loading: true,
  batches: null,
  refresh: async () => {},
});

/** Read the shared API health (AI readiness, institution, batches) from any client component. */
export function useHealth(): HealthState {
  return useContext(HealthContext);
}

/** Used until GET /api/health answers (or when it is unreachable); the backend default (BRD FR-2.4). */
const DEFAULT_OCR_THRESHOLD = 0.7;

/** Auto-grade OCR confidence threshold (0-1): below it a sheet goes to human review. */
export function useOcrThreshold(): number {
  const value = useHealth().health?.ocr_confidence_threshold;
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 1 ? value : DEFAULT_OCR_THRESHOLD;
}

const HEALTH_POLL_MS = 10_000;

function useHealthPolling(): HealthState {
  const [state, setState] = useState<Omit<HealthState, "batches" | "refresh">>({
    health: null,
    error: null,
    loading: true,
  });
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const inFlight = useRef(false);

  // Loaded once and on refresh(), not on every poll (GET /api/filters also scans the results).
  const loadBatches = useCallback(async () => {
    try {
      setBatches((await getFilters()).batches ?? []);
    } catch {
      setBatches((prev) => prev ?? []);
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const health = await getHealth();
      setState({ health, error: null, loading: false });
    } catch (err) {
      setState((prev) => ({ ...prev, error: errorMessage(err), loading: false }));
    } finally {
      inFlight.current = false;
    }
  }, []);

  useEffect(() => {
    void refreshHealth();
    void loadBatches();
    const id = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void refreshHealth();
    }, HEALTH_POLL_MS);
    return () => window.clearInterval(id);
  }, [refreshHealth, loadBatches]);

  const refresh = useCallback(async () => {
    await Promise.all([refreshHealth(), loadBatches()]);
  }, [refreshHealth, loadBatches]);

  return { ...state, batches, refresh };
}

/** Wraps a whole area, so report, cohort and intake components can call useHealth(). */
export function HealthProvider({ children }: { children: ReactNode }) {
  return <HealthContext value={useHealthPolling()}>{children}</HealthContext>;
}


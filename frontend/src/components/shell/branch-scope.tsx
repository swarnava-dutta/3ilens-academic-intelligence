"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { parseBranchId } from "@/components/owner/scope";
import { getBranches } from "@/lib/org-api";
import { useAsync } from "@/lib/use-async";
import type { BranchOut } from "@/lib/types";
import { useSession } from "./session-context";

/** Preserve an explicit destination scope; an empty value means All branches. */
export function withBranchScope(href: string, branchId: number | null): string {
  const url = new URL(href, "https://3ilens.local");
  if (url.origin !== "https://3ilens.local" || !(url.pathname === "/institute" || url.pathname.startsWith("/institute/"))) return href;
  if (!url.searchParams.has("branch_id")) url.searchParams.set("branch_id", branchId === null ? "" : String(branchId));
  return `${url.pathname}${url.search}${url.hash}`;
}

const OwnerScopeContext = createContext<{
  enabled: boolean;
  branchId: number | null;
  branches: BranchOut[];
  loading: boolean;
  error: unknown;
  reload: () => Promise<void>;
}>({ enabled: false, branchId: null, branches: [], loading: false, error: null, reload: async () => {} });

export function useOwnerScope() {
  const scope = useContext(OwnerScopeContext);
  const branch = scope.branches.find((b) => b.id === scope.branchId);
  return { ...scope, label: branch ? `${branch.name}, ${branch.city}` : scope.branchId === null ? "All branches" : `Branch ${scope.branchId}` };
}

function BranchUrlSync({ storageKey, onScope }: { storageKey: string; onScope: (id: number | null) => void }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const previous = useRef<{ pathname: string; explicit: boolean } | null>(null);
  useEffect(() => {
    let saved: number | null = null;
    try { saved = parseBranchId(sessionStorage.getItem(storageKey)); } catch {}
    const explicit = params.has("branch_id");
    const cleared = !explicit && previous.current?.pathname === pathname && previous.current.explicit;
    const branchId = explicit ? parseBranchId(params.get("branch_id")) : cleared ? null : saved;
    previous.current = { pathname, explicit };
    onScope(branchId);
    try { sessionStorage.setItem(storageKey, branchId === null ? "" : String(branchId)); } catch {}
    if (!explicit && branchId !== null) {
      router.replace(withBranchScope(`${pathname}${params.size ? `?${params}` : ""}${window.location.hash}`, branchId), { scroll: false });
    }
  }, [pathname, params, router, storageKey, onScope]);
  return null;
}

export function OwnerScopeProvider({ children }: { children: ReactNode }) {
  const user = useSession();
  const enabled = user.role === "admin";
  const [branchId, setBranchId] = useState<number | null>(null);
  const { data, loading, error, reload } = useAsync(useCallback(
    () => enabled ? getBranches(user.institutionId) : Promise.resolve([]),
    [enabled, user.institutionId],
  ));
  return (
    <OwnerScopeContext value={{ enabled, branchId, branches: data ?? [], loading, error, reload }}>
      {enabled ? <Suspense fallback={null}><BranchUrlSync storageKey={`3ilens:branch:${user.institutionId}:${user.name}`} onScope={setBranchId} /></Suspense> : null}
      {children}
    </OwnerScopeContext>
  );
}

/** Called by the one shell control; page filters remain in the URL. */
export function BranchSelect({ children }: { children: (value: number | null, change: (value: string) => void) => ReactNode }) {
  const params = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const scope = useOwnerScope();
  const value = params.has("branch_id") ? parseBranchId(params.get("branch_id")) : scope.branchId;
  function change(value: string) {
    const next = new URLSearchParams(params.toString());
    next.set("branch_id", value);
    for (const key of ["batch_id", "rubric_id", "test", "view", "chapter", "topic"]) next.delete(key);
    router.replace(`${pathname}?${next}${window.location.hash}`, { scroll: false });
  }
  return children(value, change);
}

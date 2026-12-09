"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { getRubrics } from "@/lib/api";
import type { Rubric, RubricRef } from "@/lib/types";

/**
 * Looks up a rubric (name, version, question prompts) by id. Optional enrichment only:
 * returns null until loaded and stays null on any error, so callers must render without it.
 */
export function useRubric(rubricId: number | null | undefined): Rubric | null {
  const staff = useStaffRoutes();
  const pathname = usePathname();
  const inStaffArea = pathname === staff.home || pathname.startsWith(`${staff.home}/`);
  const [rubric, setRubric] = useState<Rubric | null>(null);
  useEffect(() => {
    if (!inStaffArea || rubricId === null || rubricId === undefined) return;
    let cancelled = false;
    getRubrics()
      .then((rubrics) => {
        if (cancelled || !Array.isArray(rubrics)) return;
        setRubric(rubrics.find((r) => r.id === rubricId) ?? null);
      })
      .catch(() => {
        /* enrichment is optional */
      });
    return () => {
      cancelled = true;
    };
  }, [rubricId, inStaffArea]);
  return inStaffArea && rubric && rubric.id === rubricId ? rubric : null;
}

/**
 * "Physics (v2)" for a numeric version (with or without its "v"). The internal codes of a first key
 * ("custom-3", "Mock-07") are never shown: they mean nothing to a reader, so only the name is.
 */
export function rubricLabel(rubric: { name: string; version?: string | null }): string {
  const version = String(rubric.version ?? "").trim();
  const numeric = /^v?\d+(?:\.\d+)*$/i.test(version);
  return numeric ? `${rubric.name} (v${version.replace(/^v/i, "")})` : rubric.name;
}

/**
 * The key was drafted from an uploaded paper and no teacher has approved it yet. A saved test's key is
 * never a draft: it holds the question bank's answers, read from the past papers' printed keys.
 */
export function keyIsDraft(rubric: Pick<RubricRef, "status" | "source">): boolean {
  return rubric.status === "AUTHOR_DRAFT" && rubric.source !== "saved_test";
}

/** Where the key came from, for a mid-sentence clause ("..., drafted from the paper"). */
export function keyOrigin(rubric: Pick<RubricRef, "status" | "source">): string {
  if (rubric.source === "saved_test") return "a verified bank key (the past papers' printed answers)";
  return rubric.status === "AUTHOR_DRAFT" ? "drafted from the paper" : "approved by faculty";
}

/** Question number -> prompt text from the rubric content. */
export function rubricPrompts(rubric: Rubric | null): Record<number, string> {
  const map: Record<number, string> = {};
  for (const q of rubric?.content?.questions ?? []) {
    if (q?.prompt) map[q.question] = q.prompt;
  }
  return map;
}

/** Joins aria-describedby ids, dropping empty ones (undefined when none are left). */
export function describedBy(...ids: (string | undefined | null | false)[]): string | undefined {
  const joined = ids.filter(Boolean).join(" ");
  return joined || undefined;
}

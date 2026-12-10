export function parseBranchId(value: string | null | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function scopedRosterRows<T extends { batch: { id: number } }>(rows: T[], batchIds: number[]): T[] {
  const ids = new Set(batchIds);
  return rows.filter((row) => ids.has(row.batch.id));
}

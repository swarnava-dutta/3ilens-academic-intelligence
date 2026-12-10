import type { Batch, FacultyStats, TrendPoint } from "@/lib/types";

export function parseBranchId(value: string | null | undefined): number | null {
  if (!value || !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function scopedRosterRows<T extends { batch: { id: number } }>(rows: T[], batchIds: number[]): T[] {
  const ids = new Set(batchIds);
  return rows.filter((row) => ids.has(row.batch.id));
}

const norm = (text: string | null | undefined) => (text ?? "").split(/\s+/).filter(Boolean).join(" ").toLowerCase();

/** The batches a faculty row covers, as the backend counts them: a staff record's own batches in any branch, plus name-only leads (in its branch when it has one). */
export function leadsBatch(b: Batch, f: FacultyStats): boolean {
  if (f.staff_id !== null && b.faculty_id === f.staff_id) return true;
  return b.faculty_id == null && norm(b.faculty_lead) === norm(f.name) && (f.branch_id === null || b.branch_id === f.branch_id);
}

/** A batch's group on the trend chart (its branch). */
export type TrendGroup = { id: number; name: string };

/** One point per group and day: the student-weighted mean of that day's sittings in the group's batches. */
export function trendByGroup(points: TrendPoint[], groups: Map<number, TrendGroup>): TrendPoint[] {
  const out = new Map<string, TrendPoint>();
  for (const p of points) {
    const g = groups.get(p.batch_id) ?? { id: 0, name: "No branch" };
    const key = `${g.id}|${p.date.slice(0, 10)}`;
    const prev = out.get(key);
    const students = (prev?.students ?? 0) + p.students;
    out.set(key, prev ? {
      ...prev,
      test_name: prev.test_name.split(", ").includes(p.test_name) ? prev.test_name : `${prev.test_name}, ${p.test_name}`,
      average_pct: students ? (prev.average_pct * prev.students + p.average_pct * p.students) / students : prev.average_pct,
      students, max_marks: null, main: prev.main !== false || p.main !== false,
    } : { date: p.date, batch_id: g.id, batch_name: g.name, test_name: p.test_name, average_pct: p.average_pct, students, max_marks: p.max_marks, main: p.main !== false });
  }
  return Array.from(out.values());
}

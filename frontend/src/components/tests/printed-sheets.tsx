"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { Check, ScanLine, Upload } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { StatusBadge } from "@/components/status-badge";
import { Button, DataTable, EmptyState, ErrorState, Field, FileDropzone, Input, Notice, Panel, Select, Tag, link, tapTarget, type DataTableColumn, type ToastMessage } from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { onlineTestId } from "@/lib/student-api";
import { getTestSheets, uploadPrintedSheet } from "@/lib/tests-admin-api";
import type { AssignmentOut, Submission, TestOut } from "@/lib/types";
import { useAsync } from "@/lib/use-async";
import { DELIVERY_SHORT_LABEL, assignmentTargetLabel, assignmentTargetTitle, fmtDate } from "./format";

export function PrintedSheets({ test, assignments, onToast, onCountsChanged }: {
  test: TestOut;
  assignments: AssignmentOut[] | null;
  onToast: (toast: ToastMessage) => void;
  onCountsChanged: () => Promise<void>;
}) {
  const staff = useStaffRoutes();
  const sheets = useAsync(useCallback(() => getTestSheets(test.id), [test.id]));
  const draft = test.status === "draft";
  const [studentName, setStudentName] = useState("");
  const [rollNo, setRollNo] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<{ field: "name" | "file" | "assignment" | "form"; text: string } | null>(null);
  const rows = sheets.data?.filter((row) => row.origin !== "assignment" && row.input_kind !== "voice" && onlineTestId(row) === null) ?? null;
  const pending = Boolean(rows?.some((row) => row.status === "PENDING" || row.status === "PROCESSING"));
  const reloadSheets = sheets.reload;

  useEffect(() => {
    if (!pending) return;
    let refreshing = false;
    const timer = setInterval(() => {
      if (refreshing) return;
      refreshing = true;
      void reloadSheets().then(onCountsChanged).finally(() => { refreshing = false; });
    }, 10_000);
    return () => clearInterval(timer);
  }, [pending, reloadSheets, onCountsChanged]);

  const orderedAssignments = [...(assignments ?? [])].sort((a, b) =>
    Number(b.delivery_mode === "offline") - Number(a.delivery_mode === "offline") || assignmentTargetLabel(a).localeCompare(assignmentTargetLabel(b)));
  const targetOf = new Map((assignments ?? []).map((a) => [a.id, assignmentTargetLabel(a)]));
  const targetTitleOf = new Map((assignments ?? []).map((a) => [a.id, assignmentTargetTitle(a)]));

  async function upload(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!studentName.trim()) return setError({ field: "name", text: "Enter the student's name." });
    if (!file) return setError({ field: "file", text: "Choose a scanned answer sheet." });
    if (assignmentId && !assignments?.some((a) => String(a.id) === assignmentId)) return setError({ field: "assignment", text: "Choose an assignment for this test, or leave it unassigned." });
    setBusy(true);
    setProgress(0);
    setError(null);
    try {
      const row = await uploadPrintedSheet(test.id, {
        file, studentName: studentName.trim(), rollNo: rollNo.trim() || undefined,
        assignmentId: assignmentId ? Number(assignmentId) : undefined,
      }, setProgress);
      sheets.setData((prev) => [row, ...(prev ?? []).filter((s) => s.id !== row.id)]);
      setFile(null);
      setStudentName("");
      setRollNo("");
      onToast({ kind: "success", message: "Printed sheet received. Its grading status is shown below." });
      await sheets.reload();
      await onCountsChanged();
    } catch (err) {
      setError({ field: "form", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const columns: DataTableColumn<Submission>[] = [
    { key: "student", header: "Student", cell: (row) => <span className="font-medium text-heading [overflow-wrap:anywhere]">{row.student_name}</span>, sortValue: (row) => row.student_name },
    { key: "target", header: "Assigned to", cell: (row) => row.assignment_id ? <Tag tone="info" className="min-w-0 max-w-full" title={targetTitleOf.get(row.assignment_id) ?? "Assigned"}><span className="min-w-0 truncate">{targetOf.get(row.assignment_id) ?? "Assigned"}</span></Tag> : <span className="text-fg-muted">Not assigned</span>, hideBelow: "sm" },
    {
      key: "status", header: "Status", cell: (row) => <div className="space-y-1">
        <StatusBadge status={row.status} />
        {row.error_message ? <p className="text-xs text-danger [overflow-wrap:anywhere]">{row.error_message}</p> : null}
      </div>,
    },
    { key: "date", header: "Received", cell: (row) => <span className="whitespace-nowrap tabular-nums">{fmtDate(row.created_at)}</span>, sortValue: (row) => row.created_at, hideBelow: "md" },
    { key: "report", header: "Report", align: "right", cell: (row) => <Link href={staff.report(row.id)} className={`${link} ${tapTarget} whitespace-nowrap`}>Open report</Link> },
  ];

  return (
    <Panel
      id="printed-sheets"
      title="Grade Printed Copies"
      icon={ScanLine}
      description="Uses the same key as online attempts · printed and online sittings count together."
      flush
    >
      <div className="min-w-0 space-y-4 px-3 pb-4 sm:px-4">
        <ul className="grid gap-1.5 text-dense text-fg sm:grid-cols-2">
          {[
            <>Use <span className="whitespace-nowrap">paper code <span className="font-semibold text-heading tabular-nums">{test.id}</span></span> and the included answer sheet.</>,
            "Mark one bubble per question.",
            "Check the question order if using another set.",
            "Upload one sheet here at a time · Intake uses a separate key and does not count with this test.",
          ].map((item, i) => (
            <li key={i} className="flex gap-2">
              <Check className="mt-0.5 size-4 shrink-0 text-ok-500" strokeWidth={2} aria-hidden />
              <span className="min-w-0">{item}</span>
            </li>
          ))}
        </ul>
        {draft ? <Notice tone="warn">Approve this test above before grading printed copies of it.</Notice> : null}
        <form onSubmit={upload} noValidate className="min-w-0 space-y-3">
          <fieldset disabled={busy || draft} className="grid min-w-0 gap-3 sm:grid-cols-2">
            <legend className="sr-only">Printed answer sheet</legend>
            <Field label="Student name" required error={error?.field === "name" ? error.text : undefined}>
              <Input value={studentName} maxLength={200} onChange={(e) => setStudentName(e.target.value)} />
            </Field>
            <Field label="Roll number" optional helper="Use the student's existing roll number to keep their results together.">
              <Input value={rollNo} maxLength={100} onChange={(e) => setRollNo(e.target.value)} />
            </Field>
            <Field label="Assignment" optional className="sm:col-span-2" error={error?.field === "assignment" ? error.text : undefined} helper={assignments === null ? "Loading assignments. You can also upload without an assignment." : "On-paper assignments are listed first. Choose one to include this sheet in its counts."}>
              <Select value={assignmentId} disabled={assignments === null} onChange={(e) => setAssignmentId(e.target.value)}>
                <option value="">No assignment</option>
                {orderedAssignments.map((a) => <option key={a.id} value={a.id}>{assignmentTargetLabel(a)}, {DELIVERY_SHORT_LABEL[a.delivery_mode ?? "online"]}, due {fmtDate(a.due_date)}</option>)}
              </Select>
            </Field>
          </fieldset>
          <FileDropzone
            accept=".pdf,.png,.jpg,.jpeg,.webp"
            disabled={busy || draft}
            onFiles={(picked) => { setFile(picked[0]?.file ?? null); setError(null); }}
            prompt="Choose a scanned answer sheet"
            hint="PDF, JPG, PNG or WebP · include every page of this paper's answer sheet."
            error={error?.field === "file" ? error.text : undefined}
          >
            {file ? <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-dense">
              <span className="min-w-0 flex-1 truncate" title={file.name}>{file.name}</span>
              <Button size="sm" variant="quiet" disabled={busy} onClick={() => setFile(null)}>Remove file</Button>
            </div> : null}
          </FileDropzone>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Button type="submit" variant="primary" icon={Upload} busy={busy} disabled={draft}>Upload and grade</Button>
            {busy ? <span role="status" className="text-dense text-fg-muted tabular-nums">{progress < 100 ? <span className="whitespace-nowrap">Uploading, {progress}%</span> : "Upload complete. Waiting for the grading receipt."}</span> : null}
          </div>
          {error ? <p role="alert" className="text-sm font-medium text-danger [overflow-wrap:anywhere]">Could not upload the sheet. {error.text}</p> : null}
        </form>
        {sheets.error ? <ErrorState what="Could not refresh printed sheets." onRetry={sheets.reload} retrying={sheets.loading} detail={errorMessage(sheets.error)} /> : null}
      </div>
      <DataTable caption="Printed answer sheets for this test, newest first" columns={columns} rows={rows} rowKey={(row) => row.id}
        defaultSort={{ key: "date", dir: "desc" }} loading={!sheets.data && sheets.loading}
        empty={<EmptyState title="No printed sheets for this test yet." body="Upload a scanned answer sheet above to grade it against the saved key." />} />
    </Panel>
  );
}

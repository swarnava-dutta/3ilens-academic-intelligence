"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import { ClipboardList, FilePen, Plus, Send, UserPen } from "lucide-react";
import { useCallback, useState } from "react";
import { useSession } from "@/components/shell/session-context";
import {
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  KpiBand,
  LinkButton,
  PageHeader,
  Panel,
  Tag,
  type DataTableColumn,
  type KpiItem,
  type Tone,
} from "@/components/ui";
import { errorMessage } from "@/lib/api";
import { plural } from "@/lib/format";
import { getTests, type TestSummary } from "@/lib/tests-api";
import { useAsync } from "@/lib/use-async";
import { DELIVERY_SHORT_LABEL, KIND_LABEL, OBJECTIVE_LABEL, STATUS_LABEL, assignmentTargetLabel, assignmentTargetTitle, dueText, fmtDate, objectiveOf } from "./format";
import { AssignmentRegister } from "./assignment-register";

const keepHyphen = (s: string) => s.replace(/(\d)-(?=\p{L})/gu, "$1\u2011");

/** One status pill: a draft waits for approval; an approved test reads "Assigned" once assigned. */
function statusOf(t: TestSummary): { label: string; tone: Tone; title?: string } {
  if (t.status !== "approved") return { label: STATUS_LABEL[t.status ?? "draft"], tone: "warn" };
  const batches = t.assignments.filter((a) => a.batch_id !== null).length;
  const students = new Set(t.assignments.filter((a) => a.target === "students").flatMap((a) => a.student_emails ?? [])).size;
  const audience = [batches ? plural(batches, "batch", "batches") : "", students ? plural(students, "student", "students") : ""].filter(Boolean).join(" and ");
  return t.assignments.length
    ? { label: "Assigned", tone: "info", title: `Approved and assigned to ${audience || "students"}` }
    : { label: STATUS_LABEL.approved, tone: "ok" };
}

function paperColumns(staff: ReturnType<typeof staffRoutes>, exam: string): DataTableColumn<TestSummary>[] {
  return [
    {
      key: "title",
      header: "Paper / version",
      className: "[&_a]:no-underline",
      cell: (t) => (
        <span className="block min-w-0 max-w-[36ch] [overflow-wrap:anywhere]">
          <span title={t.title} className="line-clamp-2 text-balance font-semibold text-heading underline decoration-kpi-icon/45 underline-offset-2">{keepHyphen(t.title)}</span>
          <span className="mt-0.5 block text-xs text-fg-muted">
            {t.content_version && t.content_version.length <= 24 && !/^[0-9a-f]{8,}$/i.test(t.content_version)
              ? `Version ${t.content_version}`
              : `Paper code ${t.id}`}
          </span>
        </span>
      ),
      sortValue: (t) => t.title,
    },
    {
      key: "kind",
      header: "Track / format",
      cell: (t) => {
        const objective = OBJECTIVE_LABEL[objectiveOf(t)];
        return (
          <span className="block text-dense">
            <span className="block whitespace-nowrap">{exam} / {KIND_LABEL[t.kind] ?? t.kind} · <span className="tabular-nums">{t.total} items</span></span>
            {objective !== KIND_LABEL[t.kind] ? <span className="mt-0.5 block text-xs text-fg-muted">{objective}</span> : null}
          </span>
        );
      },
      sortValue: (t) => t.total,
    },
    {
      key: "status",
      header: "Status",
      cell: (t) => {
        const s = statusOf(t);
        return <Tag tone={s.tone} title={s.title}>{s.label}</Tag>;
      },
      sortValue: (t) => statusOf(t).label,
    },
    {
      key: "assigned",
      header: "Assigned to",
      cell: (t) =>
        t.assignments.length ? (
          <span className="flex min-w-0 flex-col gap-2">
            {t.assignments.slice(0, 3).map((a) => (
              <span key={a.id} className="flex min-w-0 flex-col items-start gap-1">
                <Tag tone="info" className="min-w-0 max-w-full" title={`${assignmentTargetTitle(a)} · ${DELIVERY_SHORT_LABEL[a.delivery_mode ?? "online"]}`}>
                  <span className="min-w-0 truncate">{assignmentTargetLabel(a)} · {DELIVERY_SHORT_LABEL[a.delivery_mode ?? "online"]}</span>
                </Tag>
                <span className="whitespace-nowrap text-xs text-fg-muted tabular-nums">{dueText(a.due_date)}</span>
              </span>
            ))}
            {t.assignments.length > 3 ? (
              <details className="relative z-10 text-xs">
                <summary className="min-h-11 cursor-pointer content-center rounded-control text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:min-h-0">
                  View all {t.assignments.length} assignments
                </summary>
                <span className="mt-2 flex min-w-0 flex-col gap-2">
                  {t.assignments.slice(3).map((a) => (
                    <span key={a.id} className="flex min-w-0 flex-col items-start gap-1">
                      <Tag tone="info" className="min-w-0 max-w-full" title={`${assignmentTargetTitle(a)} · ${DELIVERY_SHORT_LABEL[a.delivery_mode ?? "online"]}`}>
                        <span className="min-w-0 truncate">{assignmentTargetLabel(a)} · {DELIVERY_SHORT_LABEL[a.delivery_mode ?? "online"]}</span>
                      </Tag>
                      <span className="whitespace-nowrap text-fg-muted tabular-nums">{dueText(a.due_date)}</span>
                    </span>
                  ))}
                </span>
              </details>
            ) : null}
          </span>
        ) : (
          <span className="text-fg-muted">Not assigned</span>
        ),
    },
    {
      key: "created",
      header: "Created",
      align: "right",
      hideBelow: "md",
      cell: (t) => <span className="whitespace-nowrap">{fmtDate(t.created_at)}</span>,
      sortValue: (t) => t.created_at,
    },
    {
      key: "actions",
      header: "Actions",
      stackFull: true,
      cell: (t) => {
        const action = t.status !== "approved"
          ? "Review / approve key"
          : t.assignments.length ? "Assign again" : "Assign";
        return (
          <LinkButton
            href={`${staff.test(t.id)}${t.status === "approved" ? "#assign" : ""}`}
            variant={t.status === "approved" && !t.assignments.length ? "primary" : "secondary"}
            size="sm"
            aria-label={`${action} · ${t.title}`}
            className="relative z-10 max-w-full"
          >
            {action}
          </LinkButton>
        );
      },
    },
  ];
}

/** Students' own tests: never assigned, so the paper code (what a printed copy shows) replaces "Assigned to". */
const STUDENT_COLUMNS: DataTableColumn<TestSummary>[] = [
  { key: "title", header: "Paper", cell: (t) => <span title={t.title} className="line-clamp-2 max-w-[60ch] text-balance font-semibold text-heading [overflow-wrap:anywhere]">{keepHyphen(t.title)}</span>, sortValue: (t) => t.title },
  { key: "code", header: "Paper code", align: "right", cell: (t) => (t.id < 1000 ? t.id : "None"), sortValue: (t) => t.id },
  { key: "total", header: "Questions", align: "right", cell: (t) => <span className="whitespace-nowrap tabular-nums">{t.total}</span>, sortValue: (t) => t.total },
  { key: "created", header: "Created", align: "right", hideBelow: "md", cell: (t) => <span className="whitespace-nowrap">{fmtDate(t.created_at)}</span>, sortValue: (t) => t.created_at },
];

/** Student-made tests shown before "Show all". */
const STUDENT_PREVIEW = 5;
const PAPER_PREVIEW = 5;

/**
 * /institute/tests: a summary band (saved, drafts to approve, assigned, made by students), the
 * institute's saved tests, newest first, with the batch and student assignments; then the practice
 * tests students made for themselves, so a teacher handed a printed one can open it and grade its
 * sheets against its key.
 */
export function TestsListView() {
  const staff = useStaffRoutes();
  const { exam } = useSession();
  const { data, error, loading, reload } = useAsync(useCallback(() => getTests({ origin: "staff" }), []));
  const own = useAsync(useCallback(() => getTests({ origin: "student" }), []));
  const [allOwn, setAllOwn] = useState(false);
  const [allPapers, setAllPapers] = useState(false);
  const create = (
    <LinkButton href={staff.newTest} variant="primary" icon={Plus}>
      Generate candidate paper
    </LinkButton>
  );

  const drafts = data?.filter((t) => t.status !== "approved").length ?? 0;
  const assigned = data?.filter((t) => t.status === "approved" && t.assignments.length).length ?? 0;
  const batches = new Set(data?.flatMap((t) => t.assignments.filter((a) => a.batch_id !== null).map((a) => a.batch_id)) ?? []).size;
  const students = new Set(data?.flatMap((t) => t.assignments.filter((a) => a.target === "students").flatMap((a) => a.student_emails ?? [])) ?? []).size;
  const audience = [batches ? plural(batches, "batch", "batches") : "", students ? plural(students, "student", "students") : ""].filter(Boolean).join(" · ");
  const kpis: KpiItem[] = data
    ? [
        { label: "Papers", value: data.length, caption: `${data.length - drafts} approved`, icon: ClipboardList },
        {
          label: "Drafts to approve",
          value: drafts,
          caption: drafts ? "Check the paper and key" : "None waiting",
          captionTone: drafts ? "warn" : "ok",
          icon: FilePen,
        },
        { label: "Assigned", value: assigned, caption: audience ? `To ${audience}` : "Not assigned yet", icon: Send },
        {
          label: "Made by students",
          value: own.data ? own.data.length : "—",
          caption: "Practice tests",
          icon: UserPen,
        },
      ]
    : [];
  const ownRows = own.data && !allOwn ? own.data.slice(0, STUDENT_PREVIEW) : own.data;
  const hiddenOwn = own.data && !allOwn ? Math.max(own.data.length - STUDENT_PREVIEW, 0) : 0;
  const papers = data ? [...data].sort((a, b) => b.created_at.localeCompare(a.created_at)) : null;
  const paperRows = papers && !allPapers ? papers.slice(0, PAPER_PREVIEW) : papers;

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Assessment planning"
        description="Approve a draft paper and key, then assign it to a batch or to students, online or on paper."
        primary={create}
      />

      {data ? (
        <KpiBand
          label="Assessment planning summary"
          intro={{ title: "Paper summary", description: "Build · Approve · Assign", note: exam }}
          items={kpis}
          className="[&_h2]:whitespace-normal"
        />
      ) : null}

      <Panel
        title="Paper registry and approval"
        icon={ClipboardList}
        description="Newest first · approve a draft key, then assign it to a batch or to students."
        action={papers && papers.length > PAPER_PREVIEW ? (
          <Button variant="quiet" size="sm" className="-ml-2.5 sm:ml-0" aria-expanded={allPapers} onClick={() => setAllPapers((v) => !v)}>
            {allPapers ? "Show fewer" : `View all ${papers.length}`}
          </Button>
        ) : null}
        flush
      >
        <DataTable
          caption="Paper registry and approval, newest first"
          columns={paperColumns(staff, exam)}
          rows={paperRows}
          rowKey={(t) => t.id}
          rowHref={(t) => staff.test(t.id)}
          loading={!data && loading}
          error={
            !data && !loading ? (
              <ErrorState
                what="Could not load the tests."
                onRetry={reload}
                retrying={loading}
                detail={errorMessage(error)}
              />
            ) : undefined
          }
          empty={
            <EmptyState
              title="No saved tests yet."
              body="Generate a candidate paper, review the paper and key, then approve it to assign it to a batch or to students."
            />
          }
        />
      </Panel>

      {data ? <AssignmentRegister tests={data} /> : null}

      <Panel
        title="Made by Students"
        icon={UserPen}
        description="Practice tests students made for themselves · grade a printed copy's answer sheet from the test (Grade printed copies) or by its paper code on Intake."
        action={
          own.data && own.data.length > STUDENT_PREVIEW ? (
            <Button variant="quiet" size="sm" className="-ml-2.5 sm:ml-0" aria-expanded={allOwn} onClick={() => setAllOwn((v) => !v)}>
              {allOwn ? "Show fewer" : `View all ${own.data.length}`}
            </Button>
          ) : null
        }
        flush
      >
        <DataTable
          caption="Tests made by students, newest first"
          columns={STUDENT_COLUMNS}
          rows={ownRows}
          rowKey={(t) => t.id}
          rowHref={(t) => staff.test(t.id)}
          loading={!own.data && own.loading}
          error={
            !own.data && !own.loading ? (
              <ErrorState
                what="Could not load the students' tests."
                onRetry={own.reload}
                retrying={own.loading}
                detail={errorMessage(own.error)}
              />
            ) : undefined
          }
          empty={<EmptyState title="No student has made a test yet." />}
        />
        {hiddenOwn ? (
          <p className="border-t border-line-soft px-4 py-2 text-xs text-fg-muted">
            Showing {STUDENT_PREVIEW} of {own.data?.length} · {plural(hiddenOwn, "more test")} under View all.
          </p>
        ) : null}
      </Panel>
    </div>
  );
}

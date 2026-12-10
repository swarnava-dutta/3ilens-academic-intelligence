"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import { ClipboardList, FilePen, Plus, Send, UserPen } from "lucide-react";
import { useCallback, useState } from "react";
import { useSession } from "@/components/shell/session-context";
import { useOwnerScope } from "@/components/shell/branch-scope";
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
  link,
  tapTarget,
  type DataTableColumn,
  type KpiItem,
  type Tone,
} from "@/components/ui";
import { errorMessage, errorStatus } from "@/lib/api";
import { plural } from "@/lib/format";
import { getTests, type TestSummary } from "@/lib/tests-api";
import { useAsync } from "@/lib/use-async";
import { KIND_LABEL, OBJECTIVE_LABEL, STATUS_LABEL, daysUntil, dueText, fmtDate, objectiveOf } from "./format";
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
      header: "Test paper",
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
      header: "Assignments",
      cell: (t) => {
        if (!t.assignments.length) return <span className="text-fg-muted">Not assigned</span>;
        const next = t.assignments.find((a) => daysUntil(a.due_date) >= 0) ?? t.assignments[t.assignments.length - 1];
        return (
          <span className="block text-dense">
            <a href="#assignments" className={`${link} ${tapTarget} relative z-10`}>
              {plural(t.assignments.length, "assignment")}
            </a>
            <span className="mt-0.5 block whitespace-nowrap text-xs text-fg-muted tabular-nums">{dueText(next.due_date)}</span>
          </span>
        );
      },
      sortValue: (t) => t.assignments.length,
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

/** Students' own tests: never assigned, so the paper code (what a printed copy shows) replaces "Assignments". */
const STUDENT_COLUMNS: DataTableColumn<TestSummary>[] = [
  { key: "title", header: "Paper", cell: (t) => <span title={t.title} className="line-clamp-2 max-w-[60ch] text-balance font-semibold text-heading [overflow-wrap:anywhere]">{keepHyphen(t.title)}</span>, sortValue: (t) => t.title },
  { key: "code", header: "Paper code", align: "right", cell: (t) => (t.id < 1000 ? t.id : "None"), sortValue: (t) => t.id },
  { key: "total", header: "Questions", align: "right", cell: (t) => <span className="whitespace-nowrap tabular-nums">{t.total}</span>, sortValue: (t) => t.total },
  { key: "created", header: "Created", align: "right", hideBelow: "md", cell: (t) => <span className="whitespace-nowrap">{fmtDate(t.created_at)}</span>, sortValue: (t) => t.created_at },
];

/** An owner's branch choice narrows both lists; null (every branch, or staff) sends no branch. */
const scoped = (origin: "staff" | "student", branchId: number | null) => ({ origin, branch_id: branchId ?? undefined });

/** Student-made tests shown before "Show all". */
const STUDENT_PREVIEW = 5;
const PAPER_PREVIEW = 5;

/**
 * /institute/tests: a summary band (saved, drafts to approve, assigned, made by students), the
 * institute's test papers, newest first, with a count linking to the assignment register; then the practice
 * tests students made for themselves, so a teacher handed a printed one can open it and grade its
 * sheets against its key.
 */
export function TestsListView() {
  const staff = useStaffRoutes();
  const { exam } = useSession();
  const { branchId } = useOwnerScope();
  const { data, error, loading, reload } = useAsync(useCallback(() => getTests(scoped("staff", branchId)), [branchId]));
  const own = useAsync(useCallback(() => getTests(scoped("student", branchId)), [branchId]));
  const [allOwn, setAllOwn] = useState(false);
  const [allPapers, setAllPapers] = useState(false);
  const create = (
    <LinkButton href={staff.newTest} variant="primary" icon={Plus}>
      New test paper
    </LinkButton>
  );

  const drafts = data?.filter((t) => t.status !== "approved").length ?? 0;
  const assigned = data?.filter((t) => t.status === "approved" && t.assignments.length).length ?? 0;
  const batches = new Set(data?.flatMap((t) => t.assignments.filter((a) => a.batch_id !== null).map((a) => a.batch_id)) ?? []).size;
  const students = new Set(data?.flatMap((t) => t.assignments.filter((a) => a.target === "students").flatMap((a) => a.student_emails ?? [])) ?? []).size;
  const audience = [batches ? plural(batches, "batch", "batches") : "", students ? plural(students, "student", "students") : ""].filter(Boolean).join(" · ");
  const kpis: KpiItem[] = data
    ? [
        { label: "Test papers", value: data.length, caption: `${data.length - drafts} approved`, icon: ClipboardList },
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
          caption: "For their own practice",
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
          intro={{ title: "Test paper summary", description: "Build · Approve · Assign", note: exam }}
          items={kpis}
          className="[&_h2]:whitespace-normal"
        />
      ) : null}

      <Panel
        title="Test papers"
        icon={ClipboardList}
        description="Newest first · approve a draft key, then assign the test paper."
        action={papers && papers.length > PAPER_PREVIEW ? (
          <Button variant="quiet" size="sm" className="-ml-2.5 sm:ml-0" aria-expanded={allPapers} onClick={() => setAllPapers((v) => !v)}>
            {allPapers ? "Show fewer" : `View all ${papers.length}`}
          </Button>
        ) : null}
        flush
      >
        <DataTable
          caption="Test papers, newest first"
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
                detail={(errorStatus(error) ?? 0) >= 500 ? "Please try again in a moment." : errorMessage(error)}
              />
            ) : undefined
          }
          empty={
            <EmptyState
              title="No saved tests yet."
              body="Create a new test paper, check the paper and key, then approve it to assign it to a batch or to students."
            />
          }
        />
      </Panel>

      {data ? <AssignmentRegister tests={data} /> : null}

      <Panel
        title="Made by Students"
        icon={UserPen}
        description="Test papers students made for practice · open one to grade its printed sheets."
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
                detail={(errorStatus(own.error) ?? 0) >= 500 ? "Please try again in a moment." : errorMessage(own.error)}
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

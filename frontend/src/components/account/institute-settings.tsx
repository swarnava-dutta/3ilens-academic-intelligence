"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import { Ban, Building2, ChevronRight, CircleHelp, KeyRound, Layers, Plus, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { Button, DataTable, ErrorState, LinkButton, Notice, PageHeader, Panel, Tag, focusRing, type DataTableColumn, type Tone } from "@/components/ui";
import type { Batch } from "@/lib/types";
import { BatchDialog } from "./batch-dialog";
import { DetailList, NotInDemoList } from "./details";
import { contactLabel, formatDay, STRATEGY_LABEL, STRATEGY_TONE } from "./format";
import { SignOutButton } from "./sign-out-button";

/** A demo account as the settings page lists it (no password). */
export interface AccountRow {
  id: string;
  roleLabel: string;
  name: string;
  email: string;
}

/** Each demo role keeps the pill colour it has on the sign-in page. */
const ROLE_TONE: Record<string, Tone> = { student: "info", faculty: "ok", admin: "warn" };

/**
 * /institute/settings: the batches (exam date and, for the admin, faculty lead, through
 * PATCH /api/batches/{id}; adding a batch is not in the demo), the institute, this sign-in, the demo
 * accounts that can sign in, and what the demo leaves out. `sessionEnds` is server-rendered.
 * Main column of panels, with a side column (sign-in, accounts, help) that moves under it at 1100 px.
 */
export function InstituteSettings({ accounts, sessionEnds }: { accounts: readonly AccountRow[]; sessionEnds: ReactNode }) {
  const staff = useStaffRoutes();
  const user = useSession();
  const { batches, error, loading, refresh } = useHealth();
  const [editing, setEditing] = useState<Batch | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [showAllBatches, setShowAllBatches] = useState(false);
  const admin = user.role === "admin";
  const signedUp = user.id.startsWith("signup:");

  const columns: DataTableColumn<Batch>[] = [
    {
      key: "name",
      header: "Batch",
      cell: (b) => (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-2 font-semibold text-heading">
          <span className="min-w-0 [overflow-wrap:anywhere]">{b.name}</span>
          {b.id === user.batchId ? <Tag tone="accent">Your default</Tag> : null}
        </span>
      ),
      sortValue: (b) => b.name,
    },
    {
      key: "lead",
      header: "Faculty lead",
      cell: (b) => b.faculty_lead ? <span className="[overflow-wrap:anywhere]">{b.faculty_lead}</span> : <span className="text-fg-muted">None</span>,
    },
    {
      key: "date",
      header: "Exam date",
      cell: (b) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="whitespace-nowrap tabular-nums">{formatDay(b.exam_date)}</span>
          {b.exam_date_assumed ? <Tag title="The usual NEET date: no date set for this batch">Assumed</Tag> : null}
        </span>
      ),
      sortValue: (b) => b.exam_date,
    },
    {
      key: "plan",
      header: "Study plans",
      cell: (b) =>
        b.strategy_mode ? (
          <Tag tone={STRATEGY_TONE[b.strategy_mode]}>{STRATEGY_LABEL[b.strategy_mode]}</Tag>
        ) : (
          <span className="text-fg-muted">Not set</span>
        ),
      hideBelow: "lg",
    },
    {
      key: "edit",
      header: <span className="sr-only">Edit</span>,
      align: "right",
      className: "max-sm:justify-end max-sm:pt-2",
      cell: (b) => (
        <Button size="sm" onClick={() => setEditing(b)} aria-label={`Edit ${b.name}`}>
          Edit
        </Button>
      ),
    },
  ];

  const accountColumns: DataTableColumn<AccountRow>[] = [
    {
      key: "staff",
      header: "Staff",
      cell: (a) => (
        <span className="block min-w-0 [overflow-wrap:anywhere]">
          <span className="block font-semibold text-heading">{a.name}</span>
          <span className="mt-0.5 block font-mono text-xs text-fg-muted">{a.email}</span>
        </span>
      ),
    },
    {
      key: "role",
      header: "Role / scope",
      cell: (a) => (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Tag tone={ROLE_TONE[a.id] ?? "neutral"}>{a.id === "admin" ? "Institute owner" : a.roleLabel}</Tag>
          {a.id === user.id ? <Tag tone="info">You</Tag> : null}
        </span>
      ),
    },
    { key: "status", header: "Status", cell: () => <Tag tone="ok">Active</Tag> },
  ];

  async function retry() {
    setRetrying(true);
    await refresh();
    setRetrying(false);
  }

  const failed = !loading && batches !== null && batches.length === 0 && error;

  return (
    <div className="flex min-w-0 flex-col">
      <PageHeader
        title={admin ? "Sales & workspace" : "Settings"}
        description={admin ? "Workspace, batches and staff · commercial terms are not in this demo." : "Batches, your sign-in and the demo accounts."}
      />
      <div className="grid items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,17%)]">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel
            title="Workspace, academic structure and release policy"
            icon={Layers}
            description="Exam dates guide study plans · Adding a batch is not in this demo"
            action={
              <Button icon={Plus} disabled title="Adding a batch is not in this demo">
                Create batch
              </Button>
            }
            flush
          >
            <div className="mx-3 mb-3 sm:mx-4">
              <Notice>Release policy: Faculty approval (set per assignment)</Notice>
            </div>
            <p
              role="status"
              className={
                saved
                  ? "mx-3 mb-2.5 rounded-control border-l-[3px] border-l-ok-500 bg-ok-50/50 px-3 py-2 text-dense text-ok-600 sm:mx-4"
                  : "sr-only"
              }
            >
              {saved}
            </p>
            <DataTable
              caption="Batches of the institute"
              columns={columns}
              rows={failed ? [] : showAllBatches ? batches : batches?.slice(0, 4)}
              rowKey={(b) => b.id}
              loading={batches === null}
              loadingRows={3}
              className="sm:mb-3"
              error={
                failed ? (
                  <ErrorState
                    what="Could not load the batches."
                    hint="The grading service may be offline."
                    onRetry={() => void retry()}
                    retrying={retrying}
                    detail={error}
                  />
                ) : undefined
              }
              empty={<p className="text-sm text-fg-muted">No batches yet.</p>}
            />
            {batches && batches.length > 4 ? (
              <div className="mx-3 mb-3 border-t border-line-soft pt-2 sm:mx-4">
                <Button size="sm" variant="quiet" aria-expanded={showAllBatches} onClick={() => setShowAllBatches((all) => !all)}>
                  {showAllBatches ? "Show fewer batches" : `View all ${batches.length} batches`}
                </Button>
              </div>
            ) : null}
          </Panel>
          <Panel
            title="Invite and manage staff"
            icon={UserRound}
            description="Public demo accounts · Includes student access · Invites are not in this demo"
            action={<Button icon={Plus} disabled title="Not in this demo">Create staff invite</Button>}
            flush
          >
            <DataTable caption="Demo accounts and their roles" columns={accountColumns} rows={accounts} rowKey={(a) => a.id} />
            {signedUp ? (
              <p className="mx-3 my-3 text-xs text-fg-muted [overflow-wrap:anywhere] sm:mx-4">
                You signed up as {user.name}. That sign-in is not on this list and ends when you sign out.
              </p>
            ) : null}
          </Panel>
          <div className="grid gap-3 md:grid-cols-2">
            <Panel
              title="Institute"
              icon={Building2}
              description={signedUp ? "From your demo sign-up · Renaming is not in this demo" : "Set by the demo · Renaming is not in this demo"}
            >
              <DetailList
                items={[
                  { term: "Name", value: user.institutionLabel },
                  { term: "Exam", value: "NEET", note: "JEE batches are not in this demo." },
                ]}
                stacked
              />
            </Panel>
            <Panel title="Discovery, pilot and commercial context" icon={Ban} tone="warn">
              <Notice tone="warn">Pricing, contracts, data processing and support SLA require approval. No real contract or payment is recorded.</Notice>
              <details className="group mt-3 min-w-0 border-t border-line-soft pt-1">
                <summary className={`flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control text-dense font-semibold text-heading hover:text-primary [&::-webkit-details-marker]:hidden ${focusRing}`}>
                  <ChevronRight className="size-4 shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none" aria-hidden />
                  Not in this demo
                </summary>
                <NotInDemoList
                  items={[
                    "Inviting faculty and choosing what each person can see.",
                    "Enrolling or inviting students. The student list builds itself from graded sheets and online tests.",
                    "Branches, and batches for JEE.",
                    "Messages to parents, email or SMS. WhatsApp delivery of a report is simulated.",
                    "Plans, seats and payments.",
                    "Changing or recovering a password, and checking a mobile number by OTP.",
                  ]}
                />
              </details>
            </Panel>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Panel title="Your sign-in" icon={KeyRound} tone="plan">
            <DetailList
              items={[
                { term: "Name", value: user.name },
                { term: "Role", value: <Tag tone={ROLE_TONE[user.role] ?? "neutral"}>{admin ? "Institute owner" : user.roleLabel}</Tag> },
                { term: contactLabel(user.email), value: user.email },
                { term: "Signed in until", value: sessionEnds, note: <><span className="whitespace-nowrap tabular-nums">8 hours</span> after you signed in.</> },
              ]}
              stacked
            />
            <div className="mt-3 flex flex-col items-start gap-2 border-t border-line-soft pt-3">
              <SignOutButton />
              <p className="text-xs text-fg-muted">To try another demo account, sign out and choose it on the sign-in page.</p>
            </div>
          </Panel>
          <Panel title="Support & data rights" icon={CircleHelp}>
            <p className="text-dense text-fg">How grading, tests, reports and the batch views work.</p>
            <LinkButton href={staff.help} size="sm" className="mt-2.5">
              Open support
            </LinkButton>
          </Panel>
        </div>
      </div>
      {editing ? (
        <BatchDialog
          batch={editing}
          canEditLead={admin}
          onClose={() => setEditing(null)}
          onSaved={async (b) => {
            await refresh();
            setEditing(null);
            setSaved(`Saved ${b.name}: exam date ${formatDay(b.exam_date)}${b.exam_date_assumed ? " (assumed)" : ""}.`);
          }}
        />
      ) : null}
    </div>
  );
}

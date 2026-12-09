"use client";

import { Ban, CircleHelp, KeyRound, SlidersHorizontal, UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { Avatar, LinkButton, PageHeader, Panel, Skeleton, Tag } from "@/components/ui";
import { routes } from "@/lib/routes";
import { DetailList, NotInDemoList } from "./details";
import { contactLabel, formatDay } from "./format";
import { SignOutButton } from "./sign-out-button";

/**
 * /student/account: the demo profile (read only: name, sign-in, institute, batch, exam and year, the
 * batch's exam date), the fixed preferences, sign-in and sign out, and what the demo leaves out.
 * `sessionEnds` is a server-rendered time (SessionEnds inside Suspense).
 * Main column of panels, with a side column (sign-in, help) that moves under it at 1100 px.
 */
export function StudentAccount({ sessionEnds }: { sessionEnds: ReactNode }) {
  const user = useSession();
  const { batches, loading } = useHealth();
  const batch = batches?.find((b) => b.id === user.batchId) ?? null;
  const signedUp = user.id.startsWith("signup:");

  const examDate = batch ? (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="whitespace-nowrap tabular-nums">{formatDay(batch.exam_date)}</span>
      {batch.exam_date_assumed ? <Tag>Assumed</Tag> : null}
    </span>
  ) : batches === null || loading ? (
    <Skeleton className="h-4 w-28" />
  ) : (
    <span className="text-fg-muted">Not available right now</span>
  );

  return (
    <div className="flex flex-col">
      <PageHeader title="Account" description="Your demo profile and your sign-in on this browser." />
      <div className="grid items-start gap-3 min-[1101px]:grid-cols-[minmax(0,1fr)_minmax(205px,17%)]">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel
            title="Profile"
            icon={UserRound}
            description={
              signedUp ? "From your demo sign-up · Changing it is not in this demo" : "Set by the demo account · Changing it is not in this demo"
            }
          >
            <div className="mb-3 flex items-center gap-3 rounded-panel border border-accent-50 bg-kpi p-3">
              <Avatar name={user.name} decorative />
              <div className="min-w-0">
                <p className="max-w-[36ch] text-base font-bold text-balance text-heading [overflow-wrap:anywhere]">{user.name}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2">
                  <Tag tone="info">Student</Tag>
                </p>
              </div>
            </div>
            <DetailList
              items={[
                { term: contactLabel(user.email), value: user.email },
                { term: "Institute", value: user.institutionLabel },
                { term: "Batch", value: user.batchLabel },
                { term: "Exam", value: <span className="whitespace-nowrap tabular-nums">{user.exam} {user.examYear}</span> },
                {
                  term: "Batch exam date",
                  value: examDate,
                  note: batch?.exam_date_assumed
                    ? "The usual NEET date: your institute has not set one for this batch."
                    : batch
                      ? "Set by your institute."
                      : undefined,
                },
              ]}
            />
          </Panel>
          <div className="grid gap-3 md:grid-cols-2">
            <Panel title="Preferences" icon={SlidersHorizontal} description="Fixed in this demo">
              <DetailList
                items={[
                  {
                    term: "Reminders",
                    value: "In the app: tests due and pending actions show on your dashboard and plan.",
                    note: "Email, SMS and WhatsApp reminders are not in this demo.",
                  },
                  { term: "Language", value: "English", note: "Other languages are not in this demo." },
                  { term: "Motion", value: "Follows your device's reduce-motion setting." },
                ]}
                stacked
              />
            </Panel>
            <Panel title="Not in This Demo" icon={Ban} tone="warn">
              <NotInDemoList
                items={[
                  "Changing your name, exam or exam year.",
                  "Changing or recovering a password, and checking a mobile number by OTP.",
                  "Linking a parent or guardian, and progress messages to them.",
                  "Plans, payments and receipts.",
                  "Asking for a copy of your data, or for it to be deleted.",
                ]}
              />
            </Panel>
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-3">
          <Panel title="Sign-In" icon={KeyRound} tone="plan">
            <DetailList
              items={[
                { term: "Signed in as", value: user.email },
                { term: "Signed in until", value: sessionEnds, note: <><span className="whitespace-nowrap tabular-nums">8 hours</span> after you signed in.</> },
              ]}
              stacked
            />
            <div className="mt-3 flex flex-col items-start gap-2 border-t border-line-soft pt-3">
              <SignOutButton />
              <p className="text-xs text-fg-muted">To try another demo account, sign out and choose it on the sign-in page.</p>
            </div>
          </Panel>
          <Panel title="Help" icon={CircleHelp}>
            <p className="text-dense text-fg">How tests, uploading a solved paper, reports and your plan work.</p>
            <LinkButton href={routes.student.help} size="sm" className="mt-2.5">
              Open help
            </LinkButton>
          </Panel>
        </div>
      </div>
    </div>
  );
}

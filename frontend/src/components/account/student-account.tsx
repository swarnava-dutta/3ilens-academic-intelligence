"use client";

import { UserRound } from "lucide-react";
import type { ReactNode } from "react";
import { useHealth } from "@/components/shell/health";
import { useSession } from "@/components/shell/session-context";
import { Avatar, PageHeader, Panel, Skeleton, Tag } from "@/components/ui";
import { DetailList } from "./details";
import { contactLabel, formatDay } from "./format";
import { SignOutButton } from "./sign-out-button";

export function StudentAccount({ sessionEnds }: { sessionEnds: ReactNode }) {
  const user = useSession();
  const { batches, loading } = useHealth();
  const batch = batches?.find((b) => b.id === user.batchId) ?? null;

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
      <PageHeader title="Account" description="Your profile and sign-in on this browser." />
      <div className="min-w-0">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel
            title="Profile"
            icon={UserRound}
            description="Demo account: details are fixed"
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
                { term: "Signed in until", value: sessionEnds, note: "8 hours after you signed in." },
              ]}
            />
            <div className="mt-3 flex flex-col items-start gap-2 border-t border-line-soft pt-3">
              <SignOutButton />
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

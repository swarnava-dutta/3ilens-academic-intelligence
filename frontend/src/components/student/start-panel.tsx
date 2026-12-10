import { ClipboardList, FileUp, Rocket } from "lucide-react";
import { LinkButton, Panel } from "@/components/ui";
import { routes } from "@/lib/routes";
import { LABELS } from "./format";

/**
 * The two ways to add evidence (journey S17-S19): upload a paper already solved, or generate a test
 * from past papers. Before the first graded test, uploading leads (the paper the student already has
 * is the fastest first assessment); afterwards a new test does.
 */
export function StartPanel({ firstUse, className }: { firstUse: boolean; className?: string }) {
  if (!firstUse) return null;
  const paths = [
    {
      key: "upload",
      title: LABELS.upload,
      body: "Add a solved sheet and its key for a score and preparation priorities.",
      href: `${routes.student.upload}#upload`,
      label: LABELS.upload,
      Icon: FileUp,
    },
    {
      key: "generate",
      title: LABELS.newTest,
      body: "Choose a NEET mock or chapter practice. Take it online or print a PDF.",
      href: routes.student.newTest,
      label: LABELS.newTest,
      Icon: ClipboardList,
    },
  ];
  const ordered = firstUse ? paths : [paths[1], paths[0]];
  return (
    <Panel
      icon={Rocket}
      title={firstUse ? "Start your first assessment" : "Your next assessment"}
      description={
        firstUse
          ? "Choose how to add your first assessment evidence."
          : "Add fresh evidence and review your preparation priorities."
      }
      className={className}
    >
      <div className="@container">
        <ul className="grid gap-2.5 @[34rem]:grid-cols-2">
          {ordered.map(({ key, title, body, href, label, Icon }, i) => (
            <li key={key} className={`flex min-w-0 flex-col gap-2 rounded-control border p-3 ${i === 0 ? "border-primary/25 bg-panel-info" : "border-line bg-surface"}`}>
              <h4 className="flex min-w-0 items-center gap-2 text-sm font-bold text-heading">
                <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-control bg-primary-soft text-kpi-icon">
                  <Icon className="size-[18px]" strokeWidth={1.75} />
                </span>
                <span className="max-w-[27ch] min-w-0 text-balance">{title}</span>
              </h4>
              <p className="line-clamp-2 text-dense leading-normal text-fg-muted" title={body}>{body}</p>
              <LinkButton href={href} variant="secondary" icon={<Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />} className="mt-auto max-w-full self-start">
                {label}
              </LinkButton>
            </li>
          ))}
        </ul>
        {firstUse ? <p className="mt-2 text-xs text-fg-muted">Results, priorities and your plan appear after a graded test. Nothing is estimated before then.</p> : null}
      </div>
    </Panel>
  );
}

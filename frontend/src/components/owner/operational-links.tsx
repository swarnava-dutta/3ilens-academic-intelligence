"use client";

import { useStaffRoutes } from "@/components/shell/staff-area";
import type { staffRoutes } from "@/lib/staff-routes";
import Link from "next/link";
import { ArrowRight, Landmark, LifeBuoy, Plug, Settings, Users, FileUp } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { btn } from "@/components/ui/styles";
import { cn } from "@/lib/utils";

const operationalSteps = (staff: ReturnType<typeof staffRoutes>) => [
  { label: "Sales & workspace", href: staff.settings, icon: Settings },
  { label: "Governance & renewal", href: `${staff.owner}?tab=faculty`, icon: Landmark },
  { label: "Roster & enrollment", href: staff.students(), icon: Users },
  { label: "Intake & review", href: staff.intake(), icon: FileUp },
  { label: "Data & integration", href: staff.integrations, icon: Plug },
  { label: "Support & data rights", href: staff.help, icon: LifeBuoy },
];

export function OperationalLinks({ current }: { current?: string } = {}) {
  const staff = useStaffRoutes();
  return (
    <Panel title="Next operational step" icon={ArrowRight}>
      <nav aria-label="Next operational step" className="flex min-w-0 flex-wrap gap-2">
        {operationalSteps(staff).filter((step) => step.href !== current).map(({ label, href, icon: Icon }) => (
          <Link key={href} href={href} className={cn(btn.secondary, "whitespace-nowrap")}>
            <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </Panel>
  );
}

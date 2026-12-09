"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { tab } from "@/components/ui";
import { cn } from "@/lib/utils";
import { useRole } from "./role-context";
import { ROLE_PANEL_ID, ROLES, roleTabId, type RoleId } from "./roles";

/**
 * The role tabs at the top of the sign-in and sign-up card, in the app's tab look (the chosen tab
 * navy with the cyan underline). ARIA tabs: arrow keys, Home and End move and choose, and the one
 * panel below (RolePanel) follows the choice. Three equal columns at every width, the icon over the
 * name on phones; shorter names below 480 px, with each tab's accessible name always the full one.
 */
export function RoleTabs({ label }: { label: string }) {
  const { role, setRole } = useRole();

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const at = ROLES.findIndex((item) => roleTabId(item.id) === document.activeElement?.id);
    if (at < 0) return;
    const last = ROLES.length - 1;
    const to =
      event.key === "ArrowRight"
        ? (at + 1) % ROLES.length
        : event.key === "ArrowLeft"
          ? (at + last) % ROLES.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (to === null) return;
    event.preventDefault();
    setRole(ROLES[to].id);
    document.getElementById(roleTabId(ROLES[to].id))?.focus();
  }

  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className="grid grid-cols-3 gap-2">
      {ROLES.map(({ id, label: name, tab: tabName, short, icon: Icon }) => {
        const selected = id === role;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={roleTabId(id)}
            aria-label={name}
            title={name}
            aria-selected={selected}
            aria-controls={ROLE_PANEL_ID}
            tabIndex={selected ? 0 : -1}
            onClick={() => setRole(id)}
            className={cn(tab, "sm:gap-1.5 sm:px-2")}
          >
            <Icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
            <span className="min-w-0 truncate whitespace-nowrap">
              {tabName ?? (short ? (
                <>
                  <span className="min-[480px]:hidden">{short}</span>
                  <span className="max-[479px]:hidden">{name}</span>
                </>
              ) : name)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** What the role tabs control: the card's heading and everything under it. */
export function RolePanel({ children }: { children: ReactNode }) {
  const { role } = useRole();
  return (
    <div role="tabpanel" id={ROLE_PANEL_ID} aria-labelledby={roleTabId(role)} className="mt-6">
      {children}
    </div>
  );
}

/** A line of copy that follows the chosen role (the card's subtitle). */
export function RoleText({ text }: { text: Record<RoleId, string> }) {
  const { role } = useRole();
  return <>{text[role]}</>;
}

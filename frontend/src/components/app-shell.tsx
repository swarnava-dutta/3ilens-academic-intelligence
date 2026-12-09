"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ChevronDown, GraduationCap, Menu, X } from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { signOut } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";
import { Avatar, Notice } from "@/components/ui";
import { batchLabel } from "@/components/workspace/format";
import { Brand } from "@/components/shell/brand";
import { currentHref, navGroups, type NavGroups } from "@/components/shell/nav-config";
import { useHealth, type HealthState } from "@/components/shell/health";
import { useSession, type SessionUser } from "@/components/shell/session-context";
import { TopToolsContext } from "@/components/shell/top-tools";
import { useStaffBase, useStaffRoutes } from "@/components/shell/staff-area";
import { staffRoutes, type StaffBase } from "@/lib/staff-routes";
import { homeForRole } from "@/lib/auth/redirects";

// Read by report, cohort, intake and integrations components; the provider lives in each area layout.
export { HealthProvider, useHealth, useOcrThreshold, type HealthState } from "@/components/shell/health";

/* ------------------------------------------------------------------ */
/* Shell                                                               */
/* ------------------------------------------------------------------ */

export type ShellArea = "student" | "faculty" | "admin";

const RAIL_ROW =
  "relative isolate flex min-h-11 items-center gap-3 border-b border-white/12 px-3 py-[13px] text-sm font-medium text-white transition-colors duration-150 ease-out";

/** The rail and sheet share the same groups and full touch targets. */
function NavList({
  groups,
  pathname,
  searchParams,
  onNavigate,
  touch = false,
}: {
  groups: NavGroups;
  pathname: string | null;
  searchParams?: Pick<URLSearchParams, "get"> | null;
  onNavigate?: () => void;
  touch?: boolean;
}) {
  const current = currentHref(groups, pathname, searchParams);
  return (
    <div className="space-y-[3px]">
      {groups.map((group, g) => {
        const list = (
        <ul className="grid gap-y-[3px]">
          {group.map(({ href, label, Icon }) => {
            const active = href === current;
            return (
              <li key={href}>
                <Link
                  href={href}
                  title={label}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    RAIL_ROW,
                    touch && "h-full gap-2.5 px-2.5",
                    active
                      ? "overflow-hidden rounded-[11px] border-transparent bg-nav-active font-bold"
                      : "hover:bg-white/6 active:bg-white/10",
                  )}
                >
                  <Icon className="size-[22px] shrink-0" strokeWidth={1.8} aria-hidden />
                  <span className="grid min-w-0 items-center text-pretty leading-snug break-words">
                    <span aria-hidden className="invisible col-start-1 row-start-1 font-bold">{label}</span>
                    <span className="col-start-1 row-start-1">{label}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        );
        return group.collapsible ? (
          <details key={`${g}-${current ?? "idle"}`} open={group.some((item) => item.href === current)} className="group mt-3">
            <summary className={cn(RAIL_ROW, "cursor-pointer list-none hover:bg-white/6 active:bg-white/10 [&::-webkit-details-marker]:hidden", touch && "gap-2.5 px-2.5")}>
              <GraduationCap className="size-[22px] shrink-0" strokeWidth={1.8} aria-hidden />
              <span className="min-w-0 flex-1 text-pretty leading-snug break-words">{group.label}</span>
              <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <div className="pt-[3px]">{list}</div>
          </details>
        ) : (
          <div key={g} className={g > 0 ? "mt-3 border-t border-white/12 pt-2" : undefined}>
            {group.label ? <p className={cn("px-3.5 pt-2 pb-1.5 text-xs font-semibold text-secondary-muted", touch && "px-2.5")}>{group.label}</p> : null}
            {list}
          </div>
        );
      })}
    </div>
  );
}

/** Path and query hooks stay inside the existing Suspense leaf. */
function ActiveNavList(props: { groups: NavGroups; onNavigate?: () => void; touch?: boolean }) {
  return <NavList {...props} pathname={usePathname()} searchParams={useSearchParams()} />;
}

type StatusTone = "ok" | "warn" | "down" | "idle";
type StatusState = Pick<HealthState, "health" | "error" | "loading">;

function serviceStatus({ health, error, loading }: StatusState): { tone: StatusTone; label: string; title: string } {
  if (error) return { tone: "down", label: "Service offline", title: error };
  if (loading || !health) return { tone: "idle", label: "Connecting…", title: "Checking the 3iLens service" };
  if (health.ai_ready) return { tone: "ok", label: "Grading service ready", title: "Answer-sheet reading and grading are available" };
  return {
    tone: "warn",
    label: "Grading keys missing",
    title: "Grading is off until the service keys are set on the server (see Integrations)",
  };
}

const DOT: Record<StatusTone, string> = {
  ok: "bg-success-on-ink",
  warn: "bg-warning-on-ink",
  down: "bg-danger-on-ink",
  idle: "bg-secondary-muted",
};

const LABEL: Record<StatusTone, string> = {
  ok: "text-secondary-muted",
  warn: "font-medium text-warning-on-ink",
  down: "font-medium text-danger-on-ink",
  idle: "text-secondary-muted",
};

/** Service status: an 8 px dot plus a label. `compact` hides the label visually. */
function ServiceStatus({ state, compact = false }: { state: StatusState; compact?: boolean }) {
  const { tone, label, title } = serviceStatus(state);
  return (
    <span role="status" title={title} className={cn("inline-flex items-center gap-2 text-xs", LABEL[tone])}>
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[tone])} />
      <span className={compact ? "sr-only" : undefined}>{label}</span>
    </span>
  );
}

/** Students see the service status only when it is down (the grading keys are staff business). */
function showsStatus(area: ShellArea, state: StatusState): boolean {
  return area !== "student" || Boolean(state.error);
}

/** The batch a page shows: its id, "all", or null on pages that are not about batches. */
function pageBatch(pathname: string | null, batchId: string | null, base: StaffBase): number | "all" | null {
  const staff = staffRoutes(base);
  const BATCH_FILTERED = [staff.cohort(), staff.students()];
  const EVERY_BATCH: readonly string[] = [staff.owner];
  if (pathname && EVERY_BATCH.includes(pathname)) return "all";
  if (!pathname || !BATCH_FILTERED.includes(pathname)) return null;
  const id = Number(batchId);
  return Number.isInteger(id) && id > 0 ? id : "all";
}

const noSubscribe = () => () => {};

/** "3 May 2027" from an ISO date (null when it does not parse). */
function longDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/**
 * Exam countdown, institution and the batch in view. On institute pages the batch is the
 * one the page is filtered to ("All batches" without a filter, and on Owner); other pages name no
 * batch. A student always sees their own batch. The countdown is that batch's, or with no single batch
 * in view the one every batch shares (none when their dates differ). This is the one place the app
 * shows the countdown.
 */
function Context({ institution, scope, student = false, owner = false }: { institution: string; scope: number | "all" | null; student?: boolean; owner?: boolean }) {
  // The server HTML has no API data, and this Suspense leaf can hydrate after health/batches load,
  // so it hydrates empty (matching the server) and fills in right after.
  const hydrated = useSyncExternalStore(noSubscribe, () => true, () => false);
  const live = useHealth();
  const { health, batches } = hydrated ? live : { health: null, batches: null };
  if (owner && batches?.length) {
    return (
      <div className="grid min-w-0 gap-2">
        <p className="truncate text-sm font-semibold text-secondary-foreground" title={institution}>{institution}</p>
        <p className="text-xs text-secondary-muted"><span className="whitespace-nowrap tabular-nums">{batches.length} {batches.length === 1 ? "batch" : "batches"}</span></p>
      </div>
    );
  }
  const pool = batches?.length ? batches : health?.batch ? [health.batch] : [];
  const inView = typeof scope === "number" ? pool.find((b) => b.id === scope) ?? null : null;
  const label = scope === "all" ? "All batches" : batchLabel(inView);
  const shared = pool.every((b) => b.exam === pool[0].exam && b.exam_date === pool[0].exam_date) ? pool[0] ?? null : null;
  const examBatch = typeof scope === "number" ? inView : shared;
  const exam = examBatch?.exam || null;
  const days = examBatch?.days_to_exam;
  const assumed = examBatch?.exam_date_assumed ?? false;
  const examDate = longDate(examBatch?.exam_date);
  const examTitle =
    exam && examDate
      ? assumed
        ? `No exam date is set, so this counts to ${examDate}.`
        : `${exam} on ${examDate}`
      : undefined;
  const countdown =
    exam && typeof days === "number" && days >= 0
      ? `${exam} in ${assumed ? "about " : ""}${days} ${days === 1 ? "day" : "days"}`
      : null;

  return (
    <div className="grid gap-2">
      {owner ? <ServiceStatus state={hydrated ? live : { health: null, error: null, loading: true }} /> : null}
      {countdown ? (
        <p className="text-sm font-bold text-white" title={examTitle}>
          {countdown}
        </p>
      ) : null}
      <p className={cn("text-secondary-foreground", student ? "text-xs" : "text-sm font-semibold")} title={institution}>
        {institution}
      </p>
      {label ? <p className="text-xs text-secondary-muted">{label}</p> : null}
    </div>
  );
}

/** usePathname / useSearchParams suspend under cacheComponents, so the page scope is read in a leaf. */
function PageContext({ institution, owner = false }: { institution: string; owner?: boolean }) {
  const base = useStaffBase();
  return <Context institution={institution} owner={owner} scope={pageBatch(usePathname(), useSearchParams().get("batch_id"), base)} />;
}

/** Closes the navigation sheet when the route changes (back and forward included). */
function CloseOnRouteChange({ onChange }: { onChange: () => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const location = `${pathname}?${searchParams.toString()}`;
  const first = useRef(location);
  useEffect(() => {
    if (location !== first.current) onChange();
  }, [location, onChange]);
  return null;
}

/** Signed-in identity and the student's batch, using the existing session fields. */
function ProfileCard({ user }: { user: SessionUser }) {
  const student = user.role === "student";
  const detail = student ? user.batchLabel || "Student" : `${user.role === "admin" ? "Owner" : "Faculty"} · ${user.institutionLabel}`;
  return (
    <div className="mb-6 flex shrink-0 items-center gap-2.5 rounded-panel border border-profile-border bg-white/5 px-2.5 py-[13px]">
      <Avatar name={user.name} decorative />
      <div className="min-w-0">
        <p className="text-sm leading-snug font-bold break-words text-white" title={user.name}>{user.name}</p>
        <p className="mt-1 flex min-w-0 items-center gap-1.5 text-xs leading-snug text-accent-50" title={detail}>
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-ok-on-ink" />
          <span className="sr-only">Signed in: </span><span className="min-w-0 text-pretty break-words">{detail}</span>
        </p>
      </div>
    </div>
  );
}

/** Brand, signed-in profile, navigation and an exam card shared by the rail and the sheet. */
function RailContent({
  area,
  user,
  state,
  onNavigate,
  closeButton,
}: {
  area: ShellArea;
  user: SessionUser;
  state: StatusState;
  onNavigate?: () => void;
  /** Present in the sheet: the brand is plain text there and the rows are 44 px touch targets. */
  closeButton?: ReactNode;
}) {
  const sheet = closeButton !== undefined;
  const staff = useStaffRoutes();
  const home = area === "student" ? homeForRole(user.role) : staff.home;
  const groups = navGroups(user.role);
  const institution = user.institutionLabel;
  return (
    <div className="flex h-full min-h-0 flex-col px-[11px] pt-3 pb-[22px]">
      <div className="mb-6 flex shrink-0 items-center justify-between gap-2 px-1">
        <Brand href={sheet ? undefined : home} size="md" />
        {closeButton}
      </div>
      <ProfileCard user={user} />
      <nav aria-label="Primary" className="mb-6 -mx-1.5 min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5">
        <Suspense fallback={<NavList groups={groups} pathname={null} touch={sheet} />}>
          <ActiveNavList groups={groups} onNavigate={onNavigate} touch={sheet} />
        </Suspense>
      </nav>
      <div className="mt-auto grid shrink-0 gap-[9px] rounded-panel border border-target-border bg-white/4 p-3.5">
        {showsStatus(area, state) && user.role !== "admin" ? <ServiceStatus state={state} /> : null}
        {area === "student" ? (
          <Context institution={institution} scope={user.batchId} student />
        ) : (
          <Suspense fallback={<Context institution={institution} scope={null} owner={user.role === "admin"} />}>
            <PageContext institution={institution} owner={user.role === "admin"} />
          </Suspense>
        )}
        <p className="text-xs text-pretty text-secondary-muted">Proof of concept: demo <span className="whitespace-nowrap">sign-in</span>, local data, WhatsApp delivery simulated.</p>
      </div>
    </div>
  );
}

/**
 * Navigation sheet below 1024 px: a native modal <dialog> (focus stays inside, Esc closes it, the page
 * behind is inert and does not scroll) that slides in from the left over 200 ms.
 */
function NavSheet({
  open,
  onClose,
  area,
  user,
  state,
  returnFocus,
}: {
  open: boolean;
  onClose: () => void;
  area: ShellArea;
  user: SessionUser;
  state: StatusState;
  /** Focused after the sheet closes when focus would otherwise fall back to <body>. */
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Start on the close button (the browser would pick the first link, and Enter would navigate).
      dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Widening the window to the rail's breakpoint closes the sheet.
  useEffect(() => {
    if (!open) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const onChange = () => {
      if (wide.matches) onClose();
    };
    wide.addEventListener("change", onChange);
    return () => wide.removeEventListener("change", onChange);
  }, [open, onClose]);

  return (
    <dialog
      ref={ref}
      aria-label="Navigation"
      data-surface="ink"
      onClose={() => {
        onClose();
        window.requestAnimationFrame(() => {
          if (!document.activeElement || document.activeElement === document.body) returnFocus.current?.focus();
        });
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-y-0 right-auto left-0 m-0 h-dvh max-h-none w-[400px] max-w-[calc(100%-1.5rem)] bg-rail p-0 text-secondary-foreground shadow-dialog transition-transform duration-200 ease-out backdrop:bg-backdrop starting:open:-translate-x-full print:hidden"
    >
      {open ? (
        <>
          <Suspense fallback={null}>
            <CloseOnRouteChange onChange={onClose} />
          </Suspense>
          <RailContent
            area={area}
            user={user}
            state={state}
            onNavigate={onClose}
            closeButton={
              <button
                type="button"
                onClick={onClose}
                aria-label="Close navigation"
                data-initial-focus=""
                className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-control border border-white/30 bg-white/8 text-white transition-colors duration-150 hover:bg-white/12"
              >
                <X className="size-5" strokeWidth={1.75} aria-hidden />
              </button>
            }
          />
        </>
      ) : null}
    </dialog>
  );
}

const DENIED: Record<string, string> = {
  student: "That page is for students.",
  institute: "That page is for institute staff.",
  faculty: "That page is for faculty.",
  admin: "The owner Dashboard and Data & integration are for the institute owner.",
};

/**
 * After the proxy turned a signed-in user away from another area, their home opens with ?denied=...;
 * say why, and offer to switch accounts.
 */
function DeniedNotice({ user }: { user: SessionUser }) {
  const denied = useSearchParams().get("denied");
  const pathname = usePathname();
  const reason = denied ? DENIED[denied] : undefined;
  if (!reason) return null;
  const action =
    "inline-flex h-11 cursor-pointer items-center rounded-control px-2 text-sm font-medium text-primary underline-offset-2 hover:underline sm:h-8";
  return (
    <Notice tone="warn" className="mb-6" title={reason}>
      <p>You are signed in with the {user.roleLabel.toLowerCase()} account, so this is your own home page.</p>
      <div className="-mx-2 mt-1 flex flex-wrap items-center">
        <form action={signOut}>
          <button type="submit" className={action}>
            Switch account
          </button>
        </form>
        <Link href={pathname} replace className={action}>
          Dismiss
        </Link>
      </div>
    </Notice>
  );
}

/**
 * The signed-in frame of an area: a navy rail at 1024 px and wider, a top bar with a navigation sheet
 * below that. Each role has its own navigation; the owner can expand Academic workflow.
 * Needs SessionProvider (the area's SessionGate) and HealthProvider above it.
 */
export function AppShell({ area, children }: { area: ShellArea; children: ReactNode }) {
  const user = useSession();
  const staff = useStaffRoutes();
  const home = area === "student" ? homeForRole(user.role) : staff.home;
  const { health, error, loading } = useHealth();
  const status: StatusState = { health, error, loading };
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeSheet = useCallback(() => setSheetOpen(false), []);
  const menuButton = useRef<HTMLButtonElement>(null);

  return (
    <TopToolsContext value={user}>
      <a
        href="#main-content"
        className="sr-only z-50 rounded-control bg-surface px-3 py-2 text-sm font-medium text-primary-hover shadow-overlay focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to content
      </a>

      {/* Rail at 1024 px and wider. */}
      <aside
        data-surface="ink"
        className="fixed inset-y-0 left-0 z-40 hidden w-[clamp(190px,14.6vw,242px)] bg-rail text-secondary-foreground lg:block print:hidden"
      >
        <RailContent area={area} user={user} state={status} />
      </aside>

      {/* Top bar below 1024 px. */}
      <header
        data-surface="ink"
        className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between gap-3 bg-rail px-3 text-secondary-foreground lg:hidden print:hidden"
      >
        <Brand href={home} size="sm" />
        {showsStatus(area, status) ? (
          <div className="ml-auto">
            <ServiceStatus state={status} compact />
          </div>
        ) : null}
        <button
          ref={menuButton}
          type="button"
          onClick={() => setSheetOpen(true)}
          aria-label="Open navigation"
          aria-haspopup="dialog"
          aria-expanded={sheetOpen}
          className="inline-flex h-11 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-control border border-white/30 bg-white/8 px-2.5 text-sm font-semibold text-white transition-colors duration-150 hover:bg-white/12"
        >
          <Menu className="size-5" strokeWidth={1.75} aria-hidden />
          Menu
        </button>
      </header>

      <NavSheet open={sheetOpen} onClose={closeSheet} area={area} user={user} state={status} returnFocus={menuButton} />

      <div className="flex min-w-0 flex-1 flex-col bg-app lg:pl-[var(--shell-left)] print:pl-0">
        <main id="main-content" tabIndex={-1} className="mx-auto min-w-0 w-full max-w-app flex-1 px-gutter py-3 outline-none">
          <Suspense fallback={null}>
            <DeniedNotice user={user} />
          </Suspense>
          {children}
        </main>
      </div>
    </TopToolsContext>
  );
}

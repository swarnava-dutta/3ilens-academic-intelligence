"use client";

import { ArrowLeft } from "lucide-react";
import { Suspense, useActionState, useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type Ref } from "react";
import { signUp } from "@/lib/auth/actions";
import type { AuthActionState } from "@/lib/auth/types";
import { Button, Notice } from "@/components/ui";
import { cn } from "@/lib/utils";
import { AuthField, AuthInput, AuthSelect, textButton } from "./auth-field";
import { ErrorSummary, type SummaryItem } from "./error-summary";
import { NextField } from "./next-field";
import { useRole } from "./role-context";
import { ROLE, roleTabId } from "./roles";
import { SignupSteps } from "./signup-steps";
import { SwitchLink } from "./switch-link";

const INITIAL: AuthActionState = { error: null, email: "" };
/** NEET 2026 has been held; the server accepts 2026 to 2035. */
const YEARS = ["2027", "2028", "2029", "2030"] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE = /^\+?[0-9 ()-]{7,24}$/;

/** What the server action calls the account type: a student, or an institute (its owner). */
type SignupArea = "student" | "institute";
type Details = { name: string; contact: string; institutionName: string; city: string; year: string };
type DetailErrors = Partial<Record<keyof Details, string>>;

const STEPS = ["Details", "Review"] as const;
/** Field order, for the error summary and focus. */
const FIELD_ORDER: readonly (keyof Details)[] = ["name", "contact", "institutionName", "city", "year"];

/** The 44 px buttons of the sign-up (the app's Button, at the auth pages' size). */
const bigButton = "h-11 px-5 text-sm sm:h-11 interactive:active:translate-y-px motion-reduce:transform-none";

function checkDetails(area: SignupArea, d: Details): DetailErrors {
  const errors: DetailErrors = {};
  const contact = d.contact.trim();
  if (!d.name.trim()) errors.name = "Enter your name.";
  if (!contact) errors.contact = "Enter an email address or a mobile number.";
  else if (contact.includes("@") ? !EMAIL.test(contact) : !MOBILE.test(contact)) {
    errors.contact = contact.includes("@")
      ? "Enter a full email address, such as name@example.com."
      : "Enter a mobile number of at least 7 digits, such as +91 98765 43210, or an email address.";
  }
  if (area === "institute") {
    if (!d.institutionName.trim()) errors.institutionName = "Enter the institute's name.";
    if (!d.city.trim()) errors.city = "Enter the city.";
  }
  return errors;
}

/** One row of the review list. */
function ReviewRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 border-t border-line-soft py-2.5 text-sm first:border-t-0 min-[420px]:grid-cols-[minmax(0,9rem)_minmax(0,1fr)] min-[420px]:gap-4">
      <dt className="text-fg-muted">{term}</dt>
      <dd className="min-w-0 font-semibold break-words text-heading">{children}</dd>
    </div>
  );
}

/** Step heading: focused on each step change, so assistive tech reads where the visitor is. */
function StepHeading({ headingRef, children }: { headingRef: Ref<HTMLHeadingElement>; children: ReactNode }) {
  return (
    <h2
      ref={headingRef}
      tabIndex={-1}
      className="rounded-tag text-lg/6 font-bold tracking-[-0.02em] text-heading outline-none focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-focus"
    >
      {children}
    </h2>
  );
}

/**
 * The simulated sign-up in two steps (details, review) for the role chosen in the tabs above: a
 * student, or an institute owner (the "institute" account). The details are checked here: a failed
 * Continue shows an error summary (focused) and each message under its field. The review posts
 * everything to the signUp server action, which checks it again and signs the visitor in. Nothing is
 * stored: the identity lives only in the session cookie and maps onto the demo institution. Switching
 * role on the review step goes back to the details, which the new role may ask more of.
 */
export function SignupForm() {
  const [state, action, pending] = useActionState(signUp, INITIAL);
  const { role } = useRole();
  const area: SignupArea = role === "owner" ? "institute" : "student";
  const [step, setStep] = useState(0);
  // The account type the details were checked for; another one sends the review back to the details.
  const [checkedFor, setCheckedFor] = useState<SignupArea>(area);
  const view = step === 1 && checkedFor !== area ? 0 : step;
  const [details, setDetails] = useState<Details>({
    name: "",
    contact: state.email,
    institutionName: "",
    city: "",
    year: "2027",
  });
  const [errors, setErrors] = useState<DetailErrors>({});
  const [attempt, setAttempt] = useState(0);
  // The server's error stays until the visitor changes something (then it no longer applies).
  const [editedAfter, setEditedAfter] = useState<AuthActionState | null>(null);
  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  // Bumped by each step change: the new step's heading takes focus and the step rises in.
  const [moves, setMoves] = useState(0);

  useEffect(() => {
    if (moves > 0) headingRef.current?.focus();
  }, [moves]);
  useEffect(() => {
    if (attempt > 0) summaryRef.current?.focus();
  }, [attempt]);
  useEffect(() => {
    if (state.error) summaryRef.current?.focus();
  }, [state]);

  const fieldId = (key: keyof Details) => `${id}-${key}`;

  function go(next: number) {
    if (pending) return;
    setMoves((n) => n + 1);
    setErrors({}); // errors belong to the attempt that raised them, not to the step
    setStep(next);
  }

  function changed() {
    if (state.error) setEditedAfter(state);
  }

  function set(key: keyof Details, value: string) {
    setDetails((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    changed();
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (view === 1) return; // the server action runs
    event.preventDefault();
    const found = checkDetails(area, details);
    setErrors(found);
    if (FIELD_ORDER.some((key) => found[key])) {
      setAttempt((n) => n + 1);
      return;
    }
    setCheckedFor(area);
    go(1);
  }

  const contact = details.contact.trim();
  const isEmail = contact.includes("@");
  const student = area === "student";
  const name = details.name.trim();
  const serverError = state.error && editedAfter !== state ? state.error : null;
  // Only the fields on screen: the institute's two go when the Student tab is chosen.
  const shown = student ? FIELD_ORDER.filter((key) => key !== "institutionName" && key !== "city") : FIELD_ORDER;
  const summary: SummaryItem[] = shown.filter((key) => errors[key]).map((key) => ({
    fieldId: fieldId(key),
    message: errors[key]!,
  }));

  const back =
    view > 0 ? (
      <Button icon={ArrowLeft} onClick={() => go(0)} aria-disabled={pending || undefined} className={bigButton}>
        Back
      </Button>
    ) : null;

  return (
    <form action={action} onSubmit={onSubmit} noValidate aria-label="Demo sign-up">
      <Suspense fallback={null}>
        <NextField />
      </Suspense>
      {/* What the server action reads; the visible fields below are controlled and carry no names. */}
      <input type="hidden" name="area" value={area} />
      <input type="hidden" name="name" value={name} />
      <input type="hidden" name={isEmail ? "email" : "mobile"} value={contact} />
      <input type="hidden" name="exam" value="NEET" />
      <input type="hidden" name="year" value={details.year} />
      {!student ? (
        <>
          <input type="hidden" name="institutionName" value={details.institutionName.trim()} />
          <input type="hidden" name="city" value={details.city.trim()} />
        </>
      ) : null}

      <SignupSteps steps={STEPS} current={view} />

      <div key={view} className={cn("mt-6", moves > 0 && "auth-rise")}>
        {view === 0 ? (
          <div>
            <StepHeading headingRef={headingRef}>{student ? "Your details" : "You and your institute"}</StepHeading>
            {summary.length ? (
              <ErrorSummary
                ref={summaryRef}
                className="mt-4"
                title={summary.length === 1 ? "Fix 1 thing to continue" : `Fix ${summary.length} things to continue`}
                items={summary}
              />
            ) : null}
            <div className="mt-4 flex flex-col gap-4">
              <AuthField
                id={fieldId("name")}
                label="Your name"
                helper={student ? "Shown on your reports." : "You become the institute's owner."}
                error={errors.name}
              >
                <AuthInput
                  value={details.name}
                  onChange={(e) => set("name", e.target.value)}
                  autoComplete="name"
                  autoCapitalize="words"
                  spellCheck={false}
                  maxLength={120}
                  required
                />
              </AuthField>
              <AuthField
                id={fieldId("contact")}
                label="Email or mobile number"
                helper="No code or message is sent to it in this demo."
                error={errors.contact}
              >
                <AuthInput
                  type="text"
                  value={details.contact}
                  onChange={(e) => set("contact", e.target.value)}
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  maxLength={160}
                  required
                />
              </AuthField>
              {!student ? (
                <div className="grid gap-4 min-[480px]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                  <AuthField id={fieldId("institutionName")} label="Institute name" error={errors.institutionName}>
                    <AuthInput
                      value={details.institutionName}
                      onChange={(e) => set("institutionName", e.target.value)}
                      autoComplete="organization"
                      autoCapitalize="words"
                      maxLength={120}
                      required
                    />
                  </AuthField>
                  <AuthField id={fieldId("city")} label="City" error={errors.city}>
                    <AuthInput
                      value={details.city}
                      onChange={(e) => set("city", e.target.value)}
                      autoComplete="address-level2"
                      autoCapitalize="words"
                      maxLength={120}
                      required
                    />
                  </AuthField>
                </div>
              ) : null}
              <AuthField
                id={fieldId("year")}
                label="NEET exam year"
                helper={student ? "The year you sit NEET." : "The year your batches sit NEET."}
              >
                <AuthSelect value={details.year} onChange={(e) => set("year", e.target.value)} className="min-[480px]:w-48">
                  {YEARS.map((year) => (
                    <option key={year} value={year}>
                      NEET {year}
                    </option>
                  ))}
                </AuthSelect>
              </AuthField>
            </div>
          </div>
        ) : (
          <div>
            <StepHeading headingRef={headingRef}>Check your details</StepHeading>
            {serverError ? (
              <ErrorSummary
                ref={summaryRef}
                className="mt-4"
                title="The demo did not start"
                items={[{ message: serverError }]}
              >
                Go back to change your details, then try again.
              </ErrorSummary>
            ) : null}
            <div className="mt-4 overflow-hidden rounded-panel border border-panel-border bg-surface">
              <div className="flex items-center justify-between gap-4 bg-table-head py-1 pr-1.5 pl-4">
                <p className="text-dense text-table-head-foreground">
                  Account type: <strong className="font-bold">{ROLE[role].label}</strong>
                </p>
                <button type="button" onClick={() => document.getElementById(roleTabId(role))?.focus()} className={textButton}>
                  Change<span className="sr-only"> account type</span>
                </button>
              </div>
              <dl className="px-4 py-1">
                <ReviewRow term="Name">{name}</ReviewRow>
                <ReviewRow term={isEmail ? "Email" : "Mobile number"}>{contact}</ReviewRow>
                {!student ? (
                  <ReviewRow term="Institute">
                    {details.institutionName.trim()}, {details.city.trim()}
                  </ReviewRow>
                ) : null}
                <ReviewRow term="Exam">NEET {details.year}</ReviewRow>
              </dl>
            </div>
            <Notice tone="info" title="What happens next" className="mt-4">
              {student ? (
                <p className="text-pretty">
                  You&apos;ll be signed in as <strong className="font-medium text-fg">{name}</strong>, a new student in the
                  demo institute&apos;s NEET-A batch. You start with no reports: take a test or upload a solved paper to get
                  your first one.
                </p>
              ) : (
                <p className="text-pretty">
                  You&apos;ll be signed in as <strong className="font-medium text-fg">{name}</strong>, owner of{" "}
                  <strong className="font-medium text-fg">{details.institutionName.trim()}</strong>. The app shows your
                  institute&apos;s name, with the demo institute&apos;s batches and graded sheets as sample data.
                </p>
              )}
              <p className="mt-1 text-fg-muted">You stay signed in for up to 8 hours in this browser.</p>
            </Notice>
          </div>
        )}
      </div>

      <div className="mt-6 flex gap-2.5">
        {back}
        <Button type="submit" variant="primary" busy={pending} className={cn(bigButton, "min-w-0 flex-1")}>
          {view === 1 ? "Open the demo" : "Continue"}
        </Button>
      </div>
      {view === 0 ? (
        <p className="mt-4 text-sm text-fg-muted">
          Want to look around first? <SwitchLink to="/login">Use a demo account</SwitchLink>
        </p>
      ) : null}
    </form>
  );
}

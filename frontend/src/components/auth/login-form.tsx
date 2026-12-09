"use client";

import { Suspense, useActionState, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { signIn } from "@/lib/auth/actions";
import type { AuthActionState } from "@/lib/auth/types";
import { Button } from "@/components/ui";
import { cn } from "@/lib/utils";
import { AuthField, AuthInput, AuthPassword } from "./auth-field";
import { ErrorSummary, type SummaryItem } from "./error-summary";
import { useLoginFill } from "./login-fill";
import { NextField } from "./next-field";

const INITIAL: AuthActionState = { error: null, email: "" };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type FieldErrors = { email?: string; password?: string };

function check(email: string, password: string): FieldErrors {
  const errors: FieldErrors = {};
  if (!email.trim()) errors.email = "Enter your email address.";
  else if (!EMAIL.test(email.trim())) errors.email = "Enter a full email address, such as faculty@3ilens.test.";
  if (!password) errors.password = "Enter your password.";
  return errors;
}

/**
 * Email and password, under the demo accounts. A failed submit shows an error summary above the fields
 * and moves focus to it; each message also sits under its field. Empty or malformed fields are caught
 * here; a wrong password comes back from the server action and keeps the email. A demo row's click
 * fills both fields (login-fill.tsx), and they flash once.
 */
export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, INITIAL);
  const { email, password, setEmail, setPassword, chosen, flash, announce } = useLoginFill();
  const [errors, setErrors] = useState<FieldErrors>({});
  // Bumped on every failed check, so focus returns to the summary even when the errors are the same.
  const [attempt, setAttempt] = useState(0);
  // The server's error stays until the next edit (then it no longer describes what is in the form).
  const [editedAfter, setEditedAfter] = useState<AuthActionState | null>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const emailId = `${id}-email`;
  const passwordId = `${id}-password`;

  const serverError = state.error && editedAfter !== state ? state.error : null;

  useEffect(() => {
    if (attempt > 0) summaryRef.current?.focus();
  }, [attempt]);
  useEffect(() => {
    if (state.error) summaryRef.current?.focus();
  }, [state]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    if (chosen) {
      event.preventDefault(); // a demo account is already signing in
      return;
    }
    const found = check(email, password);
    setErrors(found);
    if (found.email || found.password) {
      event.preventDefault(); // React then skips the server action
      setAttempt((n) => n + 1);
      return;
    }
    announce("Signing in.");
  }

  function edit(apply: () => void, key: keyof FieldErrors) {
    apply();
    if (state.error) setEditedAfter(state);
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  const items: SummaryItem[] = [];
  if (errors.email) items.push({ fieldId: emailId, message: errors.email });
  if (errors.password) items.push({ fieldId: passwordId, message: errors.password });
  const showServer = !items.length && serverError;
  const flashClass = flash === 0 ? undefined : flash % 2 ? "auth-filled-a" : "auth-filled-b";

  return (
    <form action={action} onSubmit={onSubmit} noValidate aria-label="Sign in with email">
      <Suspense fallback={null}>
        <NextField />
      </Suspense>
      {items.length ? (
        <ErrorSummary
          ref={summaryRef}
          className="mb-4"
          title={items.length === 1 ? "Fix 1 thing to sign in" : `Fix ${items.length} things to sign in`}
          items={items}
        />
      ) : showServer ? (
        <ErrorSummary
          ref={summaryRef}
          className="mb-4"
          title="That email and password don't match"
          items={[{ fieldId: passwordId, message: "Check them for typing mistakes." }]}
        >
          Or use one of the demo accounts above.
        </ErrorSummary>
      ) : null}
      <AuthField id={emailId} label="Email" error={errors.email}>
        <AuthInput
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={160}
          value={email}
          onChange={(e) => edit(() => setEmail(e.target.value), "email")}
          className={flashClass}
        />
      </AuthField>
      <AuthField id={passwordId} label="Password" error={errors.password ?? serverError} className="mt-4">
        <AuthPassword
          name="password"
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={256}
          value={password}
          onChange={(e) => edit(() => setPassword(e.target.value), "password")}
          className={flashClass}
        />
      </AuthField>
      <Button
        type="submit"
        variant="primary"
        busy={pending}
        aria-disabled={chosen ? true : undefined}
        className={cn(
          "mt-5 h-11 w-full px-5 text-sm sm:h-11",
          "interactive:active:translate-y-px motion-reduce:transform-none",
        )}
      >
        Sign in
      </Button>
    </form>
  );
}

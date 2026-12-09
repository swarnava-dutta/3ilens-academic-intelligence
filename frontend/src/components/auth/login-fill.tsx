"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { DemoAccountId } from "@/lib/auth/types";

interface DemoChoice {
  id: DemoAccountId;
  email: string;
  password: string;
  roleLabel: string;
}

interface LoginFill {
  email: string;
  password: string;
  setEmail: (value: string) => void;
  setPassword: (value: string) => void;
  /** The demo account being signed in to: its row shows a spinner, the other rows dim. */
  chosen: DemoAccountId | null;
  /** A demo row was clicked: its details go into the form (so the visitor sees what is used). */
  choose: (account: DemoChoice) => void;
  /** Bumped by each demo fill, so the two fields flash once. */
  flash: number;
  /** Says something in the page's polite live region. */
  announce: (message: string) => void;
}

const LoginFillContext = createContext<LoginFill | null>(null);

/**
 * Shares the sign-in form's email and password with the demo account rows, so a one-click demo
 * sign-in also fills the form, and owns the page's one live region (always in the DOM, visually
 * hidden), which says "Signing in as Faculty." and the like. Wraps the whole sign-in page.
 */
export function LoginFillProvider({ children }: { children: ReactNode }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [chosen, setChosen] = useState<DemoAccountId | null>(null);
  const [flash, setFlash] = useState(0);
  const [message, setMessage] = useState("");

  const choose = useCallback((account: DemoChoice) => {
    setEmail(account.email);
    setPassword(account.password);
    setChosen(account.id);
    setFlash((n) => n + 1);
    setMessage(`Signing in as ${account.roleLabel}.`);
  }, []);

  const value = useMemo(
    () => ({ email, password, setEmail, setPassword, chosen, choose, flash, announce: setMessage }),
    [email, password, chosen, choose, flash],
  );
  return (
    <LoginFillContext value={value}>
      {children}
      <p role="status" className="sr-only">
        {message}
      </p>
    </LoginFillContext>
  );
}

export function useLoginFill(): LoginFill {
  const value = useContext(LoginFillContext);
  if (!value) throw new Error("useLoginFill() needs a LoginFillProvider around the sign-in page.");
  return value;
}

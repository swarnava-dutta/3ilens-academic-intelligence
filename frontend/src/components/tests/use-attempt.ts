"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Answers } from "@/lib/tests-api";
import { saveAttempt } from "@/lib/attempts-api";
import type { AttemptStart } from "@/lib/types";

/**
 * One timed attempt: answers, review marks, visited questions and the clock, kept in
 * sessionStorage under `storageKey` so a reload, or coming back after other pages pushed the test out
 * of the router's cache, picks the attempt up where it was (Resume). Without a key nothing is kept.
 *
 * Student sessions use the server deadline and autosave their answers. The staff clock is monotonic:
 * while the page is open, elapsed time comes from performance.now(), so
 * changing the computer's clock neither adds nor takes time. Time keeps running while the page is
 * closed (wall clock between the last save and the resume), as in the exam hall.
 */
export interface AttemptDraft {
  v: 1;
  /** Random per attempt (at most 64 characters): a retried submit reuses the first attempt. */
  token: string;
  /** When the attempt started (wall clock, ISO), sent as started_at. */
  startedAt: string;
  durationMs: number;
  /** Elapsed time at savedAt. */
  elapsedMs: number;
  /** Date.now() when this copy was saved. */
  savedAt: number;
  answers: Answers;
  marked: string[];
  visited: string[];
  current: number;
  /** The locked response set once the student confirmed submit (or time ran out); null while answering. */
  submitted: Answers | null;
  timeUp: boolean;
  serverSession?: boolean;
  deadlineAt?: string;
  serverSavedAt?: string | null;
  serverSavedAnswers?: string;
  /** Staff trying a test online type a name and roll number. */
  name?: string;
  roll?: string;
}

export type DraftFields = Pick<AttemptDraft, "answers" | "marked" | "visited" | "current">;

function newToken(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function read(key: string | null): string | null {
  if (!key) return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Fired on window after every save, so useSavedAttempt reads the stored copy again. */
const SAVED_EVENT = "3ilens:attempt-saved";

function write(key: string | null, draft: AttemptDraft | null) {
  if (!key) return;
  try {
    if (draft) window.sessionStorage.setItem(key, JSON.stringify(draft));
    else window.sessionStorage.removeItem(key);
  } catch {
    // Private mode or storage full: the attempt still works, it just cannot be resumed after a reload.
  }
  window.dispatchEvent(new Event(SAVED_EVENT));
}

function parse(raw: string | null): AttemptDraft | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as AttemptDraft;
    return d && d.v === 1 && typeof d.token === "string" && d.answers && typeof d.answers === "object" ? d : null;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(SAVED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SAVED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** The attempt saved under `storageKey` (for the start screen's Resume), read without an effect. */
export function useSavedAttempt(storageKey: string | null): AttemptDraft | null {
  const raw = useSyncExternalStore(
    subscribe,
    () => read(storageKey),
    () => null,
  );
  return useMemo(() => parse(raw), [raw]);
}

/** Elapsed ms of a saved attempt now: what it had, plus the time since it was saved. */
function elapsedOf(d: AttemptDraft): number {
  if (d.deadlineAt) return Math.max(0, d.durationMs - Math.max(0, Date.parse(d.deadlineAt) - Date.now()));
  return d.elapsedMs + Math.max(0, Date.now() - d.savedAt);
}

type Anchor = { perf: number; base: number };

export function useAttempt(storageKey: string | null, studentTestId: string | number | null = null) {
  const [draft, setDraft] = useState<AttemptDraft | null>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [now, setNow] = useState(0);
  const [wallNow, setWallNow] = useState(0);
  const anchorRef = useRef<Anchor | null>(null);
  const latest = useRef<AttemptDraft | null>(null);
  const saving = useRef<Promise<void> | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);

  const elapsedNow = useCallback((): number => {
    const a = anchorRef.current;
    return a ? a.base + (performance.now() - a.perf) : 0;
  }, []);

  const prepare = useCallback(
    (durationMs: number, extra: Pick<AttemptDraft, "name" | "roll"> = {}) => {
      const d: AttemptDraft = {
        v: 1,
        token: newToken(),
        startedAt: new Date().toISOString(),
        durationMs,
        elapsedMs: 0,
        savedAt: Date.now(),
        answers: {},
        marked: [],
        visited: [],
        current: 0,
        submitted: null,
        timeUp: false,
        ...extra,
      };
      write(storageKey, d);
      return d;
    },
    [storageKey],
  );

  /** Carry on with a saved attempt (event handlers only). */
  const resume = useCallback((saved: AttemptDraft) => {
    const a = { perf: performance.now(), base: elapsedOf(saved) };
    anchorRef.current = a;
    setAnchor(a);
    setNow(a.perf);
    setWallNow(Date.now());
    setDraft(saved);
    latest.current = saved;
  }, []);

  /** Start a new local attempt; staff retain the browser clock. */
  const start = useCallback((durationMs: number, extra: Pick<AttemptDraft, "name" | "roll"> = {}) => {
    resume(prepare(durationMs, extra));
  }, [prepare, resume]);

  const resumeServer = useCallback((server: AttemptStart, local: AttemptDraft) => {
    const unsynced = server.attempt_token === local.token && local.serverSession
      && JSON.stringify(local.answers) !== local.serverSavedAnswers;
    const d: AttemptDraft = {
      ...local,
      token: server.attempt_token,
      startedAt: server.started_at,
      durationMs: server.duration_min * 60_000,
      answers: unsynced ? local.answers : server.answers,
      submitted: null,
      timeUp: false,
      serverSession: true,
      deadlineAt: server.deadline_at,
      serverSavedAt: server.saved_at,
      serverSavedAnswers: JSON.stringify(server.answers),
      savedAt: Date.now(),
    };
    resume(d);
    write(storageKey, d);
    return d;
  }, [resume, storageKey]);

  /** Forget the attempt (after a recorded submit, or to start again). */
  const clear = useCallback(() => {
    write(storageKey, null);
    anchorRef.current = null;
    setAnchor(null);
    setDraft(null);
    latest.current = null;
  }, [storageKey]);

  const update = useCallback((patch: Partial<AttemptDraft>) => {
    setDraft((d) => {
      const next = d ? { ...d, ...patch } : d;
      latest.current = next;
      return next;
    });
  }, []);

  const flushSave = useCallback(async (keepalive = false): Promise<void> => {
    while (saving.current) {
      await saving.current;
    }
    const d = latest.current;
    if (!d?.serverSession || d.submitted || studentTestId === null) return;
    const answers = d.answers;
    const task = (async () => {
      try {
        const saved = await saveAttempt(studentTestId, d.token, { answers }, keepalive);
        setSaveFailed(false);
        setDraft((current) => {
          if (!current || current.token !== d.token) return current;
          const next = { ...current, deadlineAt: saved.deadline_at, serverSavedAt: saved.saved_at, serverSavedAnswers: JSON.stringify(answers) };
          latest.current = next;
          return next;
        });
      } catch {
        setSaveFailed(true);
      }
    })();
    saving.current = task;
    await task;
    if (saving.current === task) saving.current = null;
  }, [studentTestId]);

  const serverRunning = Boolean(draft?.serverSession && !draft.submitted);
  useEffect(() => {
    if (!serverRunning) return;
    const timer = window.setTimeout(() => void flushSave(), 3000);
    return () => window.clearTimeout(timer);
  }, [draft?.answers, serverRunning, flushSave]);

  useEffect(() => {
    if (!serverRunning) return;
    const timer = window.setInterval(() => void flushSave(), 30_000);
    const hide = () => { if (document.visibilityState === "hidden") void flushSave(true); };
    const pageHide = () => void flushSave(true);
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", pageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", pageHide);
    };
  }, [serverRunning, flushSave]);

  const running = Boolean(draft && anchor && !draft.submitted);

  // Tick once a second, and at once whenever the page comes back (tab shown, window focused, the
  // route revealed again), so a test that ran out while away locks before anything can be changed.
  useEffect(() => {
    if (!running) return;
    const sync = () => { setNow(performance.now()); setWallNow(Date.now()); };
    const soon = window.setTimeout(sync, 0);
    const id = window.setInterval(sync, 1000);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    window.addEventListener("pageshow", sync);
    return () => {
      window.clearTimeout(soon);
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", sync);
      window.removeEventListener("focus", sync);
      window.removeEventListener("pageshow", sync);
    };
  }, [running]);

  // Keep the saved copy current (answers at once, the clock every tick).
  useEffect(() => {
    if (!draft || !anchor) return;
    const elapsed = draft.submitted ? draft.elapsedMs : anchor.base + Math.max(0, now - anchor.perf);
    write(storageKey, { ...draft, elapsedMs: elapsed, savedAt: Date.now() });
  }, [draft, anchor, now, storageKey]);

  // Leaving the page mid-test asks first (the attempt is kept for Resume either way).
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  const elapsedMs = draft?.submitted ? draft.elapsedMs : anchor ? anchor.base + Math.max(0, now - anchor.perf) : 0;
  const remainingMs = draft ? Math.max(0, draft.deadlineAt && !draft.submitted ? Date.parse(draft.deadlineAt) - wallNow : draft.durationMs - elapsedMs) : 0;

  /** Lock the response set: the answers as they are now, and the time used (event handlers and effects). */
  const lock = useCallback(
    (timeUp: boolean): AttemptDraft | null => {
      if (!draft) return null;
      if (draft.submitted) return draft;
      const elapsed = Math.min(draft.durationMs, draft.deadlineAt ? elapsedOf(draft) : anchorRef.current ? elapsedNow() : draft.elapsedMs);
      const locked = { ...draft, submitted: draft.answers, timeUp, elapsedMs: elapsed, savedAt: Date.now() };
      setDraft(locked);
      latest.current = locked;
      write(storageKey, locked);
      return locked;
    },
    [draft, elapsedNow, storageKey],
  );

  /** Give the answers back after a submit the server refused, while time is left. */
  const unlock = useCallback(() => {
    setDraft((d) => {
      const next = d ? { ...d, submitted: null, timeUp: false } : d;
      latest.current = next;
      return next;
    });
  }, []);

  /** True when the attempt has run out (checked live inside answer handlers, not from the last tick). */
  const expiredNow = useCallback((): boolean => {
    return draft ? draft.deadlineAt ? Date.now() >= Date.parse(draft.deadlineAt) : elapsedNow() >= draft.durationMs : false;
  }, [draft, elapsedNow]);

  const serverSaved = Boolean(draft?.serverSavedAt && draft.serverSavedAnswers === JSON.stringify(draft.answers) && !saveFailed);
  return { draft, start, prepare, resume, resumeServer, clear, update, lock, unlock, elapsedMs, remainingMs, expiredNow, running, flushSave, serverSaved };
}

export type Attempt = ReturnType<typeof useAttempt>;

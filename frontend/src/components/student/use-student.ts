"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "@/components/shell/session-context";
import { getPlanActions, PLAN_ACTIONS_EVENT, type PlanAction } from "@/lib/actions-api";
import { getFilters, getWeightage } from "@/lib/api";
import { getMyResult, studentRequest } from "@/lib/me-api";
import { getMyAssignments, getMyHistory, getMyPracticeTests, getMySubmissions, studentScope, type StudentIdentity } from "@/lib/student-api";
import type { Result } from "@/lib/types";
import { inFlight, latestPair, paperNames } from "./format";

const POLL_MS = 5000;

/** Coalesce reloads and publish the first response before a queued refresh. */
function useStudentResource<T>(key: string, fetcher: () => Promise<T>) {
  const [state, setState] = useState<{ key: string; data: T | null; error: unknown; loading: boolean }>({
    key, data: null, error: null, loading: true,
  });
  const currentKey = useRef<string | null>(key);
  const active = useRef<{ key: string; promise: Promise<void> } | null>(null);

  const reload = useCallback((): Promise<void> => {
    if (active.current?.key === key) return active.current.promise;
    setState((previous) => previous.key === key
      ? { ...previous, loading: true }
      : { key, data: null, error: null, loading: true });
    const promise = Promise.resolve().then(fetcher).then(
      (data) => {
        if (currentKey.current === key) setState({ key, data, error: null, loading: false });
      },
      (error: unknown) => {
        if (currentKey.current === key) setState((previous) => ({ ...previous, error, loading: false }));
      },
    ).finally(() => {
      if (active.current?.promise === promise) active.current = null;
    });
    active.current = { key, promise };
    return promise;
  }, [key, fetcher]);

  const refresh = useCallback(async () => {
    if (active.current?.key === key) await active.current.promise;
    if (currentKey.current === key) await reload();
  }, [key, reload]);

  useEffect(() => {
    currentKey.current = key;
    void reload();
    return () => { currentKey.current = null; };
  }, [key, reload]);

  const setData = useCallback((update: (previous: T | null) => T | null) => {
    setState((previous) => ({ ...previous, data: update(previous.data) }));
  }, []);

  return {
    data: state.key === key ? state.data : null,
    error: state.key === key ? state.error : null,
    loading: state.key !== key || state.loading,
    reload, refresh, setData,
  };
}

export function useMe(): StudentIdentity {
  const user = useSession();
  return useMemo(
    () => ({ name: user.name, studentKey: user.studentKey, batchId: user.batchId, demo: user.demo, email: user.email }),
    [user.name, user.studentKey, user.batchId, user.demo, user.email],
  );
}

export function useSheets(me: StudentIdentity) {
  const state = useStudentResource(`${studentScope(me)}:submissions`, useCallback(() => getMySubmissions(me), [me]));
  const busy = (state.data ?? []).some(inFlight);
  const { reload } = state;
  useEffect(() => {
    if (!busy) return;
    let stopped = false;
    let timer: number;
    const poll = async () => {
      await reload();
      if (!stopped) timer = window.setTimeout(() => void poll(), POLL_MS);
    };
    timer = window.setTimeout(() => void poll(), POLL_MS);
    return () => { stopped = true; window.clearTimeout(timer); };
  }, [busy, reload]);
  return state;
}

/** Key id -> paper name for the student's sheets (as My Results names them); empty when it cannot load. */
export function usePaperNames(me: StudentIdentity) {
  return useStudentResource(`${studentScope(me)}:paper-names`, useCallback(async () => {
    const [filters, history] = await Promise.all([getFilters().catch(() => null), getMyHistory(me).catch(() => [])]);
    return paperNames(filters?.tests ?? [], history);
  }, [me])).data;
}

export function useHistory(me: StudentIdentity, refreshKey?: number) {
  const scope = studentScope(me);
  const state = useStudentResource(`${scope}:history`, useCallback(() => getMyHistory(me), [me]));
  const previousKey = useRef({ scope, key: refreshKey });
  const { refresh } = state;
  useEffect(() => {
    const previous = previousKey.current.scope === scope ? previousKey.current.key : undefined;
    previousKey.current = { scope, key: refreshKey };
    if (refreshKey === undefined) return;
    if (previous !== undefined && refreshKey > previous) void refresh();
  }, [scope, refreshKey, refresh]);
  return state;
}

export function useReport(submissionId: number | null) {
  const me = useMe();
  const scope = studentScope(me);
  return useStudentResource(`${scope}:result:${submissionId}`, useCallback(async (): Promise<Result | null> => {
    if (submissionId === null) return null;
    const response = await getMyResult(submissionId, scope);
    return response.kind === "ready" ? response.result : null;
  }, [submissionId, scope]));
}

export function useLatestReport(me: StudentIdentity, refreshKey?: number) {
  const history = useHistory(me, refreshKey);
  const { latest, previous } = latestPair(history.data ?? []);
  const report = useReport(latest?.submission_id ?? null);
  const priorHistory = useRef(history.data);
  const { refresh } = report;
  useEffect(() => {
    const before = priorHistory.current;
    priorHistory.current = history.data;
    if (before && history.data && before !== history.data && latest
      && latestPair(before).latest?.submission_id === latest.submission_id) void refresh();
  }, [history.data, latest, refresh]);
  const data = report.data;
  const basis: Result | null | undefined = data && data.submission.id === latest?.submission_id
    ? data : report.loading ? undefined : null;
  return { history, latest, previous, report, basis };
}

export function useAssignments(me: StudentIdentity) {
  return useStudentResource(`${studentScope(me)}:assignments`, useCallback(() => getMyAssignments(me), [me]));
}

export function usePracticeTests(me: StudentIdentity, attempted: readonly number[]) {
  void attempted;
  return useStudentResource(`${studentScope(me)}:practice-tests`, useCallback(() => getMyPracticeTests(me), [me]));
}

export function useStudentActions(me: StudentIdentity) {
  const scope = studentScope(me);
  const studentKey = me.studentKey;
  const pending = useStudentResource(`${scope}:actions:pending`, useCallback(() => studentKey
    ? studentRequest(`${scope}:actions:pending`, () => getPlanActions(studentKey, "pending"))
    : Promise.resolve([] as PlanAction[]), [scope, studentKey]));
  const completed = useStudentResource(`${scope}:actions:done`, useCallback(() => studentKey
    ? studentRequest(`${scope}:actions:done`, () => getPlanActions(studentKey, "done"))
    : Promise.resolve([] as PlanAction[]), [scope, studentKey]));
  const refreshPending = pending.refresh;
  const refreshCompleted = completed.refresh;
  useEffect(() => {
    const changed = () => { void refreshPending(); void refreshCompleted(); };
    window.addEventListener(PLAN_ACTIONS_EVENT, changed);
    return () => window.removeEventListener(PLAN_ACTIONS_EVENT, changed);
  }, [refreshPending, refreshCompleted]);
  return { pending, completed };
}

export function useStudentWeightage() {
  return useStudentResource("weightage:NEET", useCallback(() => studentRequest("weightage:NEET", () => getWeightage("NEET")), []));
}

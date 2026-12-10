import axios from "axios";
import type { HistoryEntry, Result, ResultPending, Submission } from "./types";

const site = axios.create({ timeout: 60_000 });
const encodedId = (id: number | string) => encodeURIComponent(String(id));

const inFlight = new Map<string, Promise<unknown>>();

/** Share pending reads only; a later read always sees fresh server data. */
export function studentRequest<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inFlight.get(key);
  if (existing) return existing as Promise<T>;
  const request = Promise.resolve().then(fetcher).finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
}

export type MyResultResponse =
  | { kind: "ready"; result: Result }
  | { kind: "pending"; pending: ResultPending };

export function getMyResult(id: number | string, studentScope?: string): Promise<MyResultResponse> {
  const fetcher = async (): Promise<MyResultResponse> => {
    const response = await site.get<Result | ResultPending>(`/student/api/results/${encodedId(id)}`);
    if (response.status === 202) return { kind: "pending", pending: response.data as ResultPending };
    return { kind: "ready", result: response.data as Result };
  };
  return studentScope ? studentRequest(`${studentScope}:result:${encodedId(id)}`, fetcher) : fetcher();
}

export async function getMyResultVersion(id: number | string, version: number): Promise<Result> {
  return (await site.get<Result>(`/student/api/results/${encodedId(id)}/versions/${version}`)).data;
}

export function myReportPdfUrl(id: number | string, version?: number | null): string {
  const path = `/student/api/results/${encodedId(id)}/pdf`;
  return version == null ? path : `${path}?version=${version}`;
}

export function getMySubmissionsScoped(studentScope?: string): Promise<Submission[]> {
  const fetcher = async () => (await site.get<Submission[]>("/student/api/submissions")).data;
  return studentScope ? studentRequest(`${studentScope}:submissions`, fetcher) : fetcher();
}

export function getMyHistoryScoped(studentScope?: string): Promise<HistoryEntry[]> {
  const fetcher = async () => (await site.get<HistoryEntry[]>("/student/api/history")).data;
  return studentScope ? studentRequest(`${studentScope}:history`, fetcher) : fetcher();
}

/** POST /api/me/submissions/{id}/question-paper through the student relay (a paper's chapters take minutes to read). */
export async function addMyQuestionPaper(id: number | string, file: File): Promise<Submission> {
  const form = new FormData();
  form.append("file", file);
  return (await site.post<Submission>(`/student/api/submissions/${encodedId(id)}/question-paper`, form, { timeout: 600_000 })).data;
}

export async function setMyShare(id: number | string, shared: boolean): Promise<Submission> {
  return (await site.post<Submission>(`/student/api/submissions/${encodedId(id)}/share`, { shared })).data;
}

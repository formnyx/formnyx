import type { Config } from "../shared/form";
export type Project = {
  id: string;
  org: string;
  name: string;
  organization: string;
  role: string;
};
export type Me = {
  user: string;
  name: string;
  email: string;
  owner: boolean;
  projects: Project[];
};
export type Member = { id: string; role: string; name: string };
export type FormRow = {
  id: string;
  name: string;
  public: string;
  rev: number;
  version: string | null;
  status: string;
  created: number;
};
export type FormDetail = FormRow & { draft: Config; live: Config | null };
export type Entry = {
  id: string;
  form: string;
  name: string;
  created: number;
  payload: Record<string, unknown>;
  status: string;
  unread: number;
  tags: string[];
  assignee: string | null;
  rev: number;
  test: number;
  deleted: number | null;
};
export const origin = location.origin;
export const link = (f: FormRow) => origin + "/f/" + f.public;
export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}
export async function api<T = unknown>(
  path: string,
  method = "GET",
  data?: unknown,
  rev?: number,
  signal?: AbortSignal,
): Promise<T> {
  const headers = new Headers();
  if (data) headers.set("Content-Type", "application/json");
  if (rev) headers.set("If-Match", '"' + rev + '"');
  const res = await fetch("/api/v1" + path, {
    method,
    signal,
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });
  const response = await res.json().catch(() => null);
  if (!res.ok || !response)
    throw new ApiError(
      (response as { error?: { message: string } })?.error?.message ||
        "Request failed. Check your connection and try again.",
      (response as { error?: { code?: string } })?.error?.code ??
        "REQUEST_FAILED",
    );
  return response as T;
}
export const message = (e: unknown) =>
  e instanceof Error ? e.message : "Please try again.";
export const date = (n: number) =>
  new Date(n).toLocaleString(undefined, {
    month: "short",
    year:
      new Date(n).getFullYear() === new Date().getFullYear()
        ? undefined
        : "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export async function logout() {
  await api("/auth/logout", "POST", {});
  location.replace("/login");
}

export async function projectRows<T>(path: string) {
  const rows: T[] = [];
  let cursor: string | null = null;
  do {
    const result: { items: T[]; nextCursor: string | null } = await api(
      path + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
    );
    rows.push(...result.items);
    cursor = result.nextCursor;
  } while (cursor);
  return rows;
}

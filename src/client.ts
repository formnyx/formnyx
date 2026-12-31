import type { Config } from "../shared/form";
export type Project = {
  id: string;
  org: string;
  name: string;
  organization: string;
  role: string;
};
export type Me = {
  access?: boolean;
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
  attachment?: number;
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
  const request = () =>
    fetch("/api/v1" + path, {
      method,
      signal,
      headers,
      body: data ? JSON.stringify(data) : undefined,
    });
  let res = await request();
  // Newly deployed routes can briefly return a 404. Never replay a write.
  if (path === "/setup/status" && method === "GET") {
    for (const delay of [1000, 2000, 4000]) {
      if (res.status !== 404) break;
      await new Promise((resolve) => setTimeout(resolve, delay));
      res = await request();
    }
  }
  if (res.status === 404 && path.startsWith("/setup/"))
    throw new ApiError(
      "Setup is unavailable. If you just deployed, wait a few seconds and try again. If this continues, check the latest Worker deployment in Cloudflare.",
      "SETUP_UNAVAILABLE",
    );
  const response = await res.json().catch(() => null);
  if (
    res.status === 403 &&
    (response as { error?: { code?: string } } | null)?.error?.code ===
      "SIGN_IN_AGAIN"
  )
    window.dispatchEvent(new Event("formnyx-confirm-session"));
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
  const info = await api<{ access?: boolean }>("/auth/logout", "POST", {});
  location.replace(info?.access ? "/cdn-cgi/access/logout" : "/login");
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

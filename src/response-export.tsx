import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { message, type Entry } from "./client";
import { responseCsv } from "../shared/export";

type Props = { path: string; params: string; disabled: boolean };
export function ResponseExport({ path, params, disabled }: Props) {
  const [scope, setScope] = useState("page"),
    [format, setFormat] = useState("csv"),
    [notice, report] = useState(""),
    [busy, wait] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function download() {
    const request = new AbortController();
    controller.current = request;
    wait(true);
    report("Preparing export...");
    try {
      const query = new URLSearchParams(params);
      if (scope === "all") query.delete("cursor");
      query.set("format", "json");
      const rows: Entry[] = [];
      let bytes = 0;
      let meta: Record<string, unknown> | undefined;
      do {
        const response = await fetch("/api/v1" + path + "/export?" + query, {
          signal: request.signal,
          redirect: "error",
        });
        if (!response.ok) {
          const failure = (await response.json().catch(() => null)) as {
            error?: { code?: string };
          } | null;
          if (failure?.error?.code === "SIGN_IN_AGAIN")
            window.dispatchEvent(new Event("formnyx-confirm-session"));
          throw new Error(
            failure?.error?.code === "SIGN_IN_AGAIN" || response.status === 401
              ? "Sign in again before exporting."
              : "Export failed. Check your access and try again.",
          );
        }
        const blob = await response.blob();
        bytes += blob.size;
        if (bytes > 20 * 1024 * 1024)
          throw new Error(
            "Export exceeds 20 MB. Narrow the filters or export one page at a time.",
          );
        const { items, nextCursor, ...header } = JSON.parse(await blob.text());
        if (
          !Array.isArray(items) ||
          (nextCursor !== null &&
            (typeof nextCursor !== "string" ||
              !nextCursor ||
              nextCursor === query.get("cursor")))
        )
          throw new Error("Invalid export response.");
        meta ??= header;
        rows.push(...items);
        report("Preparing " + rows.length + " responses...");
        if (scope === "page" || !nextCursor) break;
        query.set("cursor", nextCursor);
      } while (true);
      if (request.signal.aborted) return;
      if (!rows.length)
        throw new Error("No matching responses. Refresh the inbox.");
      const csv = format === "csv";
      const output = csv
        ? responseCsv(rows)
        : JSON.stringify({ ...meta, scope, items: rows });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([output], {
          type: csv ? "text/csv;charset=utf-8" : "application/json",
        }),
      );
      a.download = "responses-" + scope + "-" + rows.length + "." + format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      report("Prepared " + rows.length + " responses.");
    } catch (e) {
      report(
        request.signal.aborted
          ? "Export cancelled."
          : message(e) + " No file saved.",
      );
    } finally {
      wait(false);
      controller.current = null;
    }
  }
  return (
    <div
      className="toolbar export-actions"
      role="group"
      aria-label="Export responses"
    >
      <select
        aria-label="Export scope"
        disabled={busy}
        value={scope}
        onChange={(e) => {
          setScope(e.target.value);
          report("");
        }}
      >
        <option value="page">Current page</option>
        <option value="all">All matching responses</option>
      </select>
      <select
        aria-label="Export format"
        disabled={busy}
        value={format}
        onChange={(e) => {
          setFormat(e.target.value);
          report("");
        }}
      >
        <option value="csv">CSV</option>
        <option value="json">JSON</option>
      </select>
      {busy ? (
        <button onClick={() => controller.current?.abort()}>
          Cancel export
        </button>
      ) : (
        <button disabled={disabled} onClick={download}>
          <Download />
          Export {format.toUpperCase()}
        </button>
      )}
      <small role="status">
        {notice ||
          (scope === "all"
            ? "Live results across pages, up to 20 MB. Changes during export may affect results."
            : "")}
      </small>
    </div>
  );
}

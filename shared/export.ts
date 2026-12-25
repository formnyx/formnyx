const csv = (v: unknown) => {
  let str = String(v ?? "");
  if (/^(?:\s*[=+@-]|[\t\n\r])/.test(str)) str = "'" + str;
  return '"' + str.replaceAll('"', '""') + '"';
};
export function responseCsv(
  rows: { id: string; created: number; payload: Record<string, unknown> }[],
) {
  const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r.payload))));
  if (keys.length * rows.length > 1000000)
    throw new Error(
      "Too many columns for this export. Use JSON or narrow the filters.",
    );
  const data = rows.map((r) => [
    r.id,
    new Date(r.created).toISOString(),
    ...keys.map((k) => {
      const value = Object.hasOwn(r.payload, k) ? r.payload[k] : undefined;
      return typeof value === "object" ? JSON.stringify(value) : value;
    }),
  ]);
  return [["id", "received", ...keys], ...data]
    .map((row) => row.map(csv).join(","))
    .join("\r\n");
}

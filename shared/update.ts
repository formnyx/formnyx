export const installed = "0.1.0";
export const upstream = "formnyx/formnyx";
export type UpdateStatus = {
  current: string;
  latest: string | null;
  available: boolean;
  repo: string | null;
  revision: string | null;
  listingOnly?: boolean;
};
export function validVersion(value: string) {
  const valid = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
  return valid.test(value);
}
export function newer(next: string, current = installed) {
  if (!validVersion(next) || !validVersion(current)) return false;
  const b = current.split(".").map(Number);
  for (const [i, n] of next.split(".").map(Number).entries())
    if (n !== b[i]) return n > b[i];
  return false;
}
export function destination(secret?: string) {
  const match =
    /^([a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+):(github_pat_[a-zA-Z0-9_]{20,})$/.exec(
      secret?.trim() ?? "",
    );
  if (
    !match ||
    match[1].toLowerCase() === upstream ||
    [".", ".."].includes(match[1].split("/")[1])
  )
    return null;
  return { repo: match[1], token: match[2] };
}

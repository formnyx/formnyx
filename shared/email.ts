export const providers = {
  cloudflare: "Cloudflare Email",
  native: "Cloudflare Email",
} as const;
export type Provider = keyof typeof providers;

export function suggestedSender(host: string) {
  const match = /^[a-z0-9-]+\.([a-z0-9-]+\.workers\.dev)$/i.exec(host);
  return match ? "alerts@" + match[1] : "";
}

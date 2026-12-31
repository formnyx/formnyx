export const guides = {
  installation: [
    "Installation",
    "Check the Worker’s scheduled trigger and D1 binding. After deployment, allow two scheduled runs.",
  ],
  automation: [
    "Background jobs",
    "Confirm that JOBS has both a producer and a consumer on this Worker. Allow up to 30 minutes for the next queue check.",
  ],
  live: [
    "Live inbox",
    "Open Inbox to see new responses. Updates use polling while the page is visible.",
  ],
  email: [
    "Email alerts",
    "In Alerts, choose a sender, send a verification email and confirm its code. Check provider activity before retrying an uncertain delivery.",
  ],
  spam: [
    "Spam protection",
    "Built-in filters remain active. Review spam in Inbox before discarding responses. Turnstile is optional and configured by the Worker operator for individual forms.",
  ],
  backups: [
    "Automatic backups",
    "Use Safety Net to prepare a recovery kit and test restoring it separately. Scheduled backups are unavailable.",
  ],
  files: [
    "File uploads",
    "Uploads require a private R2 bucket, a form allowlist and Turnstile. Files have a separate retention policy.",
  ],
  ai: [
    "AI Studio",
    "With Workers AI enabled, owners and managers can generate a draft from a prompt and optional screenshot in New form. Staff can send an excerpt from Inbox. Review suggestions before using them.",
  ],
  push: [
    "Browser push",
    "Use email alerts or keep Inbox open. Browser push is unavailable.",
  ],
} as const;
export type Capability = keyof typeof guides;
export type Check = {
  id: Capability;
  state:
    | "ready"
    | "needs_action"
    | "degraded"
    | "verifying"
    | "error"
    | "unavailable";
  detail: string;
  at: number | null;
};

import { randomBytes } from "node:crypto";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";
export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    cloudflare({
      // Wrangler captures test messages locally. This binding is never remote.
      config: process.env.FORMNYX_TEST_STATE
        ? {
            vars: {
              ...(process.env.FORMNYX_TEST_PASSWORD
                ? { OWNER_SETUP_PASSWORD: process.env.FORMNYX_TEST_PASSWORD }
                : {}),
              FORMNYX_SETUP_KEY: randomBytes(32).toString("base64url"),
              FORMNYX_D1_ID: "12345678-1234-1234-1234-123456789abc",
            },
            send_email: [{ name: "EMAIL", remote: false }],
          }
        : command === "build" && process.env.FORMNYX_DISABLE_AI !== "1"
          ? (config) => (config.ai ? {} : { ai: { binding: "AI" } })
          : undefined,
      persistState: process.env.FORMNYX_TEST_STATE
        ? { path: process.env.FORMNYX_TEST_STATE }
        : true,
    }),
  ],
  // Let the Worker handle OPTIONS and the form's own origin policy. Vite's
  // default CORS middleware otherwise answers preflight before the Worker.
  server: { host: "127.0.0.1", cors: false },
}));

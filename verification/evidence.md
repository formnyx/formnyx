# Verification record

## 22 December 2026 · Development build

| Environment | Exercise | Result |
|---|---|---|
| Windows, Node 24 | Local Wrangler D1, initial three migrations | PASS |
| Local | TypeScript, Vite production bundles, Wrangler deployment dry run | PASS |
| Node test runner | Canonical values, strict validation, reserved keys, byte and depth bounds | PASS |
| Headless Edge, local Worker | Owner claim, login, publish, mobile HTML without JS, inbox, trash and restore | PASS |
| Local Worker | Twenty identical concurrent JSON submissions produced one 201 and nineteen 200 responses with the same ID. Changed payload returned 409 and deleted record returned 410 | PASS |
| Local Worker | Viewer invitation, scoped read, export denial and access removal on next read | PASS |
| Cloudflare disposable Worker | Direct Wrangler deployment with dedicated D1, queue, scheduler, two rate limits, static assets and separate secrets | PASS |
| Cloudflare disposable Worker | Root, readiness, secret-backed claim, authenticated project, create/publish, hosted link, 201 then 200 for same key, single record in inbox and logout | PASS |

These runs use disposable data. Direct Wrangler provisioning does not establish button provisioning or successful upgrades. No load or failure-injection run against a customer installation. See [todo](../todo.md) for outstanding gates. No public release sign-off.

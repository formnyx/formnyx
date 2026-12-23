# Formnyx

An independently deployed form builder and shared inbox for Cloudflare Workers. This development build supports synthetic trials. Review [release gates](todo.md) and [test evidence](verification/evidence.md) before collecting real data.

## Run locally

Use Node.js 24 LTS, npm and Git.

```sh
git clone https://github.com/formnyx/formnyx.git
cd formnyx
npm ci
npm run setup
npm run dev
```

Open [the local workspace](http://127.0.0.1:5173). Use the value of `BOOTSTRAP_SECRET` from the ignored `.dev.vars` on this machine to claim your workspace. Choose your own name, email and password (12–128 characters). Keep the same origin, including port, after claiming. The first claim creates one organization and one project. Keep `APP_MASTER_KEY` private and stable. Setup leaves an existing secret file in place.

## Collect a response

1. Choose **New form** and select a template. For existing websites, choose **Endpoint** and use your own named fields.
2. Edit labels and keys, reorder fields and choose validation and sharing in Settings. Wait for the draft to save and select Publish.
3. Use Test for a staff-only record without automation. Share the hosted page or copy the POST URL. Real requests to a public URL are live records.
4. Open Inbox. Review fields, mark read, assign, comment, change status or move an item to trash. A manager can restore a response for 30 days. CSV and JSON exports cover the current page. Save each page separately.

Public forms do not require accounts. Submit JSON, URL-encoded HTML or text-only multipart. For an identical retry, keep the same `Idempotency-Key` for up to seven days. A changed payload with the same key conflicts. Without a key a retry can duplicate the original. A receipt confirms persistence, not notification delivery.

```js
const key = crypto.randomUUID()
const response = await fetch(endpoint, {
  method: 'POST',
  credentials: 'omit',
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
  body: JSON.stringify({ name: 'Example', email: 'person@example.org', message: 'Hello' })
})
const receipt = await response.json()
if (!response.ok) throw new Error(receipt.error?.message ?? 'Check the request')
```

## Verify

```sh
npm run check
python -m unittest discover -s tests
npx playwright install chromium
npm run test:browser
```

Run `npm run setup` first. For installed Microsoft Edge, set `BROWSER_CHANNEL=msedge` in your environment instead of installing Chromium. Browser tests use an isolated local D1 directory under `.wrangler`, synthetic data, and port 5273. Never aim them at a real installation.

## Using this build

- Open **Account** immediately after signing in. Generate a recovery code and store it separately offline. Replacing a code invalidates the previous one. **Use a recovery code** at sign-in consumes it before attempting a reset. A successful reset revokes existing sessions and backup devices. Generate another code afterward. There is no email fallback.
- **Members** creates private bearer invitations valid for 24 hours. Anyone who has the link can attempt to join. No address verification is implied. Managers control drafts and exports, operators process responses, and viewers see live response data. Grant viewer access only to people allowed to see every submitted field in the project.
- In **Studio → Rules**, set a condition for a field and add a tag or set a status. Try a sample JSON object with **Dry run**. Publish to apply changes. **History** copies an older version into the draft for review. You can pause intake under **Share**.
- Use **Inbox** to select up to ten live responses for a status change. Refresh if a teammate edited one of them. Search covers 30 days. Exports cover one page at a time and can contain personal data.
- **Alerts** and **Safety Net** are optional. The [operations guide](OPERATIONS.md) covers notification setup, the response mirror and encrypted installation snapshots. The snapshot tool pauses intake during capture. Its restore target is an isolated offline SQLite file.

## Disposable Cloudflare installation

[Deploy a test copy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/formnyx/formnyx)

The guided button flow still needs a clean-account rehearsal. Inspect the generated Worker name, DB ID, producer and consumer queue, rate-limit namespaces, build commands and secrets before deployment. Use new resources and unique namespace numbers. Never attach an existing installation by accident. Set two distinct, locally generated 32-byte base64url Worker secrets named `BOOTSTRAP_SECRET` and `APP_MASTER_KEY`. The bootstrap binding may be removed after claim. Never reuse local secrets or put real values in Git.

Use `npm run build` and `npm run deploy` in Workers Builds only for an authorized target. The deploy command applies remote migrations to binding DB. Keep preview deployments and version URLs disabled. For upgrades, keep the resource names, IDs, origin and master key stable. Review a release diff before merging, run checks, take an independent backup, coordinate a single production build, then verify old and new records. Never restore an old database to roll back code. See [security](SECURITY.md) before reporting problems.

## Components

- React and Vite dashboard with a Hono Worker, generated binding types and Zod input validation.
- Better Auth with D1, invitation links, project membership and scoped access.
- D1 stores forms, published versions, submissions, retry receipts and pending work. Queue messages contain event IDs. A five-minute scheduler wakes pending internal assignments and handles expiry.
- MIT license. No central application account or telemetry endpoint.

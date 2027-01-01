# Forms, inbox and development

## Navigate the dashboard

Press **Ctrl K** on Windows or Linux, or **⌘ K** on macOS, to search workspace pages. Owners and managers can also open a recent form by name. Press Enter for the first match or Tab to a specific result. Escape closes the dialog. On small screens, choose a section from the page menu below the workspace picker.

In **Forms**, filter all project forms by name and status. In Studio, switch the preview between desktop and mobile widths. These controls only change the preview. Your system’s reduced motion setting disables the interface transitions.

## Collect a response

1. Choose **New form** and select a [template](templates.md). For existing websites, choose **Endpoint** and use your own named fields.
2. Edit labels and keys, reorder fields and choose validation and sharing in Settings. Wait for the draft to save and select Publish.
3. Use Test for a staff-only record without automation. Share the hosted page or copy the POST URL. Real requests to a public URL are live records.
4. Open Inbox. Review fields, mark read, assign, comment, change status or move an item to trash. A manager can restore a response for 30 days.

For external testers, choose POST and submit the published field keys. Browser JavaScript receives a JSON receipt for multipart, URL-encoded and JSON requests. A normal browser form submission goes to the thank-you page. Set `Accept: application/json` explicitly for clients that request HTML. Send multipart bodies with `FormData` so the browser supplies the boundary.

If a browser reports a network error, check Inbox before retrying. Check **Studio → Settings → Allowed HTTPS origins** and publish changes. If you restrict origins, include the exact sending site. Keep Cloudflare Access off for public submissions.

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

### Integrate an existing site

For a standard contact form, match each name to the published field key. Replace the action with your own **Studio → Share → POST endpoint**. Use a disposable form with alerts disabled for tests.

```html
<form action="https://forms.example.org/f/REPLACE_WITH_PUBLIC_ID" method="post">
  <label>Name <input name="name" required></label>
  <label>Email <input name="email" type="email" required></label>
  <label>Message <textarea name="message" required></textarea></label>
  <button type="submit">Send</button>
</form>
```

For JavaScript, copy **JavaScript submission** from Share. On HTTPS or localhost, call `const send = prepareSubmission(form)` once to capture the answers and a unique nonce. Await `send()` and store the returned receipt ID. On an ambiguous network failure, keep that same function for an explicit retry. If the visitor edits the answers, explain the first attempt may have succeeded before preparing another. Never reuse the nonce across different visitors. Reloading loses the in-memory retry state.

In React or Next.js client components, call `event.preventDefault()` in onSubmit and pass `event.currentTarget` to prepareSubmission before awaiting anything. Keep the pending function in a component ref. Disable concurrent sends, clear the ref on success and show errors in an accessible status region. Avoid re-rendering the form from scratch on failure. For protected forms, start with the hosted link or embed so challenge tokens refresh correctly.

For an AI website builder, open **Share → Published field keys** and copy **Published fields JSON**. This section appears for published forms with declared fields. It uses the live version even when you have unpublished edits. Review the labels and options for private content before sharing. For a flexible endpoint with no declared fields, choose names in your own HTML. Give the builder only the public endpoint and reviewed field definitions. Ask it to preserve native form submission, send credentials-free requests, display success only after an accepted receipt with an ID, and reuse the same pending request on retry. Never paste the dashboard password, Access configuration or deployment secrets.

Before switching traffic, submit a unique synthetic message from the actual website origin. Compare the receipt ID in Inbox, retry once with the same nonce and confirm exactly one entry. Confirm notifications separately. Switch the form action only after verification. Keep the previous action for rollback and check both inboxes during cutover.

### Pause, archive and restore

Pause stops live submissions. Resume explicitly reopens a published form. In **Studio → Share**, archive a draft, paused or active form without deleting its versions, URL or responses. Restore brings an unpublished form back as a draft and a previously published form back paused. Review the version, publish any edits, then resume collection. Existing responses remain searchable.

## Filter and export responses

Open a response to see its original published labels. Unknown fields show their keys. Expand **Raw answers** for the original values and keys used in exports. Choice values are stored as their original text.

Search matches a literal substring within a single answer, including nested values. Field keys and labels are excluded. ASCII letters ignore case. Accented and non-Latin characters match exactly, including case. Quotes and punctuation are literal. Boolean values match true or false. Search is limited to the selected date range. Narrow the time window and form on busy installations.

Use **All forms** to select one form. Changing filters returns to the first page. Use **Previous page** to go back without clearing the filters.

Owners and managers can export after a recent sign-in. If your password session needs confirmation, enter your current password in the dialog. Cancel keeps your work open. After confirming, repeat the action yourself. Formnyx never automatically retries the blocked action. Access-managed users must refresh their identity through Cloudflare. Choose **Current page** or **All matching responses**, select CSV or JSON and click Export. All matching starts on page one and respects the active filters. Results are read live, so changes during export can affect them. If the browser reaches 20 MB of response data or a CSV is too wide, narrow the filters. No partial file is saved.

## Invite a teammate

1. Sign in as project owner and select the project. Open **Management → Members** or choose **Members** from the mobile page menu.
2. Pick **Viewer** for reading responses, **Operator** for processing them or **Manager** for editing forms and exporting data. Viewers can read submitted fields.
3. Choose **Create invite link**, copy it and send it privately to one teammate. Formnyx does not send an invitation email. Anyone with the link can redeem it once within 24 hours. Only a digest is stored, so replace lost links.
4. The recipient opens the entire link, checks the project and role and creates an account or signs in. They can use Formnyx without a Cloudflare account unless you separately restricted the whole Worker.
5. Use the eight-character link ID to distinguish invitations with the same role. This ID cannot be used to join. Refresh the team list to check who joined. Revoke unused invitations under **Pending invitations**. For an accepted invite, remove the member from **Project team** to end project access.

## Verify

```sh
npx playwright install chromium
npm run verify
```

Run `npm run setup` first. The full suite uses Node.js 24 and Python 3.12+ on the `python` command. Install age v1.4.0 and age-keygen to include encrypted archive tests. Check for skipped cases in the Python summary. Use `npm run check` for just the Node tests, documentation checks, build and deployment dry run. For installed Microsoft Edge, set `BROWSER_CHANNEL=msedge` in your environment instead of installing Chromium. Browser tests use an isolated local D1 directory in your OS temporary folder, synthetic data, and port 5273. Never aim them at a real installation.

## Using this build

- Under **Account → Change password**, enter your current password, then enter and confirm a different password of 12–128 characters. Other sessions, recovery codes and backup devices are revoked. Create a fresh code and reconnect backups.
- Open **Account** immediately after signing in. Generate a recovery code and store it separately offline. Replacing a code invalidates the previous one. **Forgot password?** prepares a reset before consuming your code. If preparation fails, retry the same code. Once the password change starts, the code cannot be reused. If confirmation is lost, try the new password first. If the password did not change, use an existing session to generate another code. A successful reset revokes existing sessions and backup devices. Generate another code afterward. There is no email fallback.
- In **Studio → Rules**, set a condition for a field and add a tag or set a status. Try a sample JSON object with **Dry run**. Publish to apply changes. **History** copies an older version into the draft for review. You can pause intake under **Share**.
- In the response drawer, use J and K outside inputs to move between responses. Save tags or add your private note before switching. If another teammate changes the response, copy your draft before refreshing. Use **Inbox** to select up to ten live responses for a status change. Refresh if a teammate edited one of them. Text search covers 30 days by default. Choose 90 or 365 days to look further back. The date selector applies only when you enter text. Staff can filter by assignee or find unassigned work. Exports can contain personal data.
- **Alerts** and **Safety Net** are optional. The [operations guide](../OPERATIONS.md) covers notification setup, the response mirror and encrypted installation snapshots. The snapshot tool pauses intake during capture. Its restore target is an isolated offline SQLite file.

- **Analytics** compares responses per form over two consecutive 30-day windows. Counts exclude tests, trash and spam. Status counts reflect the current status of responses created in the last 30 days.
- **[Setup Center](setup-center.md)** shows current evidence for project managers and owners. Bookmark a dashboard page to reopen it in the same project. Access still requires membership.

## Faster triage

On phones, open **Filters and export** in Inbox to show filtering and download controls. Readers without export access see **Filters**. The number beside the button counts non-default filters. **Clear filters** keeps the current search text.

If the hosted form rejects a field, it keeps the other answers and moves keyboard focus to the first invalid field. A rate limit asks the visitor to wait a minute. If a receipt is unconfirmed, keep the page open and retry without editing to reuse the same submission key.

Choose **Inbox → Saved views** to keep up to eight filter combinations in this browser for the current user, project and role. A view saves response type, status, assignee, form and search period. Applying a view clears search text and tag filters. Choose a non-sensitive name because browser storage survives sign-out. Remove a view to clear it from this browser.

Press **/** to focus search. Use **J** and **K** to open the next or previous response on this page, and **Escape** to close the drawer. Shortcuts leave text inputs alone.

In Studio, a temporary connection failure triggers up to two automatic retries. Keep the tab open until **Draft saved** appears. Conflicting revisions still require review. If a save remains unsent, preserve the edited text before closing the tab.

Project owners can use **Members → Recent project activity → Export activity JSON** to download the project log, including actor names and identifiers. The download stops above 10,000 events without producing a partial file. Store this data privately and remove it when the review is complete.

## Upgrade notice for external forms using Turnstile

Earlier endpoints discarded the reserved `cf-turnstile-response` field without verifying it. Before upgrading, check your website and form plugins for this field. This version rejects a nonempty token with HTTP 422 and `UNVERIFIED_CHALLENGE` before storing a response. Formnyx does not verify Turnstile. If you require a challenge, verify it on your own trusted server before forwarding the validated fields without the token. A public endpoint remains directly accessible. Do not describe it as challenge-protected. Built-in hosted forms and ordinary HTML integrations do not send this field.

## Diagnosing an interrupted submission

For a Worker error, keep the reference shown on the page or the JSON error's `requestId`. Operators can match a 5xx reference to the Worker log without collecting visitor answers. `MAINTENANCE` indicates a temporary pause. `SCHEMA_UNAVAILABLE` means to check the D1 binding and applied migrations before retrying. Respect Retry-After. After a lost response, retry the same payload with the original idempotency key. Without one, check the inbox before submitting again.

Page views, browser preflight checks and submissions use separate rate-limit buckets per form and IP. Visitors behind a shared IP still share each bucket. Browsers can cache preflight permission for up to ten minutes. Formnyx checks the actual POST origin again. Origin restrictions help control browsers but cannot authenticate non-browser clients.

## Resuming a team invitation

If setup is interrupted, reopen the original private link before it expires and use the same email address. If the account already exists, sign in with its current password. If you already joined, open the dashboard and select the project. An expired or revoked link requires a new invitation. Registering alone does not grant project access.

### Embedding and indexing

New hosted pages ask crawlers to skip indexing by default. Existing pages retain their policy. Anyone with the link can still open a public page. In Studio, review the published embedding policy and inventory current sites before changing it. Include every ancestor of a nested iframe as a separate HTTPS origin, without a path or wildcard. An empty list allows any HTTPS parent when embedding is on. Publish to apply. This controls framing of /embed/ pages. Submission origins separately control cross-site form requests and browser responses. Neither setting authenticates a visitor.

## Diagnosing a browser endpoint test

Use the hosted page link to fill in a form in a browser. The /f/ URL accepts POST. Opening that URL in the address bar sends GET and returns 405. For a tester choose POST, set Accept to application/json, and send the published field keys with all required values. Let the browser set the multipart boundary. For a strict template a single email field may be insufficient. A 422 response can include field errors.

Check Studio → Settings → Allowed HTTPS origins. Use the sending page's origin including its scheme, hostname and nonstandard port. Paths, wildcards and sandboxed null origins are not equivalent. Save and publish changes. Test from the real site when a sandbox hides its origin. Cloudflare Access on all traffic may also intercept public requests. A failed preflight or denied origin can still look like a network error. Check Inbox before retrying, and report the method, origin, status and request ID without private answers.

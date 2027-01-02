# Verification record

## 2 January 2027 · Free installation follow-up

After account capacity became available, a second isolated Free installation completed with the default five-minute schedule and both queue bindings. No existing schedule needed to be paused. Owner claim returned 201. The recipient confirmed the verification message, activated alerts and confirmed both synthetic answers and the inbox button in the live response email. One form was published and two requests sharing a key returned 201 then 200. D1 showed one receipt and one accepted delivery.

After the verification message layout changed, a redeploy preserved login and the receipt with the setup secret removed. An encrypted kit restored the receipt offline. The new verification layout was tested locally. This exercise used Wrangler with private test routing, not the hosted Deploy button. The test-only access gate means inbox navigation from an ordinary email client was not tested. AI remains preview. Hosted image inference, large recovery windows, prolonged outage behavior and optional integrations are outside this validation.

## 2 January 2027 · v1.0.0 candidate

An isolated Wrangler install used dedicated Free D1 and Queues resources, separate rate limits and a temporary request gate around the built Worker. No live customer data. Password-only claim returned 201. After a redeploy and removing the setup secret, sign-in returned 200 and both submissions remained. Encrypted recovery restored one synthetic receipt before the AI fix and two after redeploy into fresh offline SQLite databases (application 1.0.0, schema 13). This tests export and offline recovery, not production cutover.

Granite initially returned HTTP 422. A synthetic diagnostic showed chat completion content with 78 input and 88 output tokens. The fixed Worker and Mistral each produced a single required email field for the waitlist prompt. Both drafts published. Each form returned preflight 204 with the supplied cross-site origin, first POST 201 and duplicate 200 with one receipt. These were API requests with explicit Origin. The complete hosted quality matrix, image inference and the original external tester are unverified.

Cloudflare accepted a verification email and D1 recorded tested. Mailbox arrival and an enabled alert remain unconfirmed. The first deploy uploaded code but failed to attach its five-minute schedule because all five account slots were occupied. The sandbox alone ran without cron for the tests above. Keep the default schedule for real installations. Before stable release, repeat the [installation checks](../todo.md) with one slot available, confirm scheduled cleanup and delivery, and review CI and the release lock. No paid changes or other Worker changes.

## 1 January 2027 · AI draft quality and sharing

60 Node tests passed. The production build, binding dry run and local site check passed. Both Chrome setup flows passed with synthetic data. The password setup run also checked that the published contact form exposed the expected three field keys and email type under Share. The Python suite initially skipped four encryption cases. A separate run with age 1.4.0 passed all 14. See [draft validation, example token counts and remaining hosted checks](ai.md). Provider output was simulated. No hosted inference, deployment, real email or release was performed.

## 1 January 2027 · Response emails

56 Node tests passed, including HTML escaping, header safety, published labels, long answers, provider payloads, old configurations, verification isolation and retries. Local Chrome captured an alert with a synthetic email and message, opened the linked response in a signed-in session, then switched answer delivery off and verified the retried email excluded the answers. The HTML preview fit 360 and 640 pixel widths. No live mail sent. Check final rendering in Gmail and other target clients before release.

## 31 December 2026 · Owner setup, draft generation and form receipts

Local Chrome with disposable D1 tested both private-link and password-only setup, rejection, login, team sign-in selection, recovery, password change, fresh confirmation, session revocation and mobile accessibility. In the first password run, a test compared arbitrary rows from a two-session table. The rerun selects the initial session and checks that same ID after an incorrect password.

Chrome exercised image re-encoding and preview with intercepted model output. A separate local Worker integration exercised generation with a mock AI binding, disabled consent, malformed image, malformed output, budget exhaustion, viewer denial, configuration filtering, draft creation, actual publishing, hosted HTML and a cross-origin POST. Chrome covered multipart, URL-encoded, JSON, preflight, blocked origin, concurrent retries and duplicate receipt checks. The original external error has no captured request ID or status. We cannot identify its cause from these results.

A clean checkout of the staged application passed npm ci, setup with 13 local migrations, production build and Worker dry run (431.58 KiB gzip). 54 Node checks passed on the final sources. The local verification run also passed 14 Python cases and the site checks at five widths. No live changes or AI inference. See [open pilot checks](../todo.md).

## 31 December 2026 · Local candidate follow-up

Exported the staged tree to a new folder with git checkout-index. npm ci, npm run setup and all 13 local migrations succeeded. The build and Worker dry run produced 429.62 KiB compressed. Public site checks passed at five widths. npm run verify exited 0 with both Chrome setup modes, including project permissions, iframe integration, account recovery and host rollback. The clean run included 53 Node and 13 Python tests. After adding further test assertions and a populated export test, separate final runs passed 53 Node tests and 14 Python tests with age 1.4.0. All provider and identity fixtures are synthetic.

- tests/migration.test.mjs exercises transaction rollback, a later write, retry and post-upgrade intake. tests/test_recovery.py creates a populated schema 12 database, encrypts the portable projection through the fixture transport, verifies recovery and compares the same projection after migration. History stays inert during offline restoration.
- tests/test_attachments.py exercises offline age encryption, readback, wrong installation, corrupt source and refusal to overwrite an existing restore. The offline tool requires an independent full database snapshot and private object copies.
- tests/optional.test.mjs covers replacement Access identity, denial of the original identity, quarantine, bad scanner verdicts, loss of access mid-scan, purge cleanup, AI consent, budget exhaustion, five suggestion actions and empty provider output. tests/delivery.test.mjs checks duplicate digest runs and destination revocation.

Hosted validation remains open. No external scanner, Cloudflare identity session, live message, production database or remote bucket was used. See [launch checks](../todo.md).

## 31 December 2026 · Cloudflare work on e5b6621

Local working tree. npm run verify exited 0 with Chrome and age. 52 Node tests, 12 Python tests, static site and both browser configurations passed. Coverage includes original setup and password setup, origin rollback, role changes, cross-origin receipt, iframe and update flows. Worker dry run reported 429.40 KiB gzip. Optional provider behavior used fixtures or isolated bindings. No hosted check, production change or delivery claim.

Run python tools/capacity.py from the repository root. It applies the migrations in memory and creates 100 receipts per day for 180 days with a 1 KiB message. The real trigger creates delivery rows. Each simulated send succeeds on the first attempt. For the last day direct wakes and cron are assumed unavailable for 24 hours. Each recovery tick processes 50 due rows with no new arrivals.

| Active channels | SQLite growth in bytes | Local row changes | Estimated queue operations | Recovery ticks |
|---|---:|---:|---:|---:|
| None | 34,467,840 | 18,000 | 0 | 0 |
| Email | 42,917,888 | 72,000 | 54,000 | 2 |
| Email and Slack | 50,991,104 | 126,000 | 108,000 | 4 |

One run. Random delivery IDs affect page allocation. The estimate assumes one small message, one read and one delete per job. It excludes duplicate wakes, retries, dashboard queries, provider events and ancillary writes. SQLite changes exclude index billing. Measure real D1 reads, writes, queue usage and cron timing before sizing an installation. See [operator instructions](../docs/cloudflare-options.md).


## 30 December 2026 · Local launch checks

Tested a clean checkout of the staged application using Node 24, Chrome, local Worker bindings, SQLite and age v1.4.0. Run `npm ci`, `npm run setup` and `npm run verify` with BROWSER_CHANNEL set to chrome and age plus age-keygen on PATH. All fixtures use synthetic data.

| Check | Result |
|---|---|
| Build and contracts | 48 Node tests and 11 Python tests passed. Type checking, site checks at five widths and Worker deployment dry run passed. |
| Submissions | An unchanged publish kept the version and an already open page submitted successfully. Adding a required field left the old tab's answers visible with a 409 and no new receipt. A paused form rejected new submissions. |
| Browser policy | The permitted parent submitted. Chrome reported a frame-ancestors violation for an unlisted parent and an unlisted outer frame. The dashboard blocked framing. An older editor payload preserved the policy. |
| Workspace | A saved tag stayed on the expected submission ID across project changes and reload. An interrupted acceptance preserved one membership. Viewer and operator export attempts returned 403 and a removed user received 404. |
| Alerts | After a simulated provider acceptance and loss of the receipt, a restarted runner kept the outcome unknown. Two acknowledged retry requests led to one audit entry and one extra simulated message. No real delivery inferred. |
| Recovery | Schemas 8 through 12 round-tripped into offline SQLite. Expired backup maintenance was released exactly once. A separate 10,000-response synthetic fixture matched all IDs and payloads, with zero deliveries. Its local capture took 1.04 seconds and verification plus restore took 10.56 seconds. These times exclude network and D1 latency. |

### Follow-up checks in Chrome

- A project operator lost edit rights during a save. The server rejected the write with 403, stored tags stayed unchanged and the next successful inbox poll cleared the private note and selection. A legacy published form without the new embed settings still accepted one submission.
- The password setup run moved a disposable installation between two loopback hostnames under maintenance. The old dashboard returned 503 and the old hosted link returned 404. After sign-in and a submission on the new address, switching back preserved exactly one receipt and rejected the retired session with 401. The drill waits for a fresh sign-in window after password recovery. It does not verify DNS ownership or real domain routing.
- The follow-up passed `npm run check` including the deployment dry run, and all 11 Python tests.

Hosted deployment, actual provider receipt, account quotas, production-scale pause length and rollback on isolated Cloudflare resources remain unverified for this candidate. See [launch checks](../todo.md).

## 24 December 2026 · External submissions and invitations

| Test | Observed result |
|---|---|
| External browser, previous Free sandbox deployment | Reproduced the reported failure. A multipart POST from another site produced “Failed to fetch” but one synthetic entry persisted. |
| Same request after the Worker update | Edge received a single HTTP 201 response without a redirect. The JSON receipt ID matched exactly one inbox record. The temporary form was archived. |
| Restricted origin on the Free sandbox | The permitted origin received a 204 preflight with its own origin and a readable 201 receipt. A disallowed origin received 403 without an allow-origin header. Only the permitted submission persisted. |
| Local browser | Checked JavaScript multipart, URL-encoded and JSON responses, idempotent replay, invalid input, JavaScript-free HTML submission and a dropped receipt retry. |
| Local owner and separate guest session | Tested the Members controls, revoked link, replacement link in the same tab, new viewer signup, reuse denial, denied export, existing-session acceptance as operator, selected project and immediate access removal. |
| Live Free sandbox | Created a temporary viewer invitation, confirmed a separate session could preview the intended project and role, revoked it and confirmed the same preview returned 403. No invitation was sent. Signed in with the original test owner and checked the project page, navigation, Alerts, mobile Studio and logout. |

These checks used synthetic records. The checks did not change a customer deployment, provision a new GitHub copy, exercise the authenticated Cloudflare setup screen or deliver external email. See [remaining checks](../todo.md).

## 24 December 2026 · First sign-in

| Environment | Exercise | Result |
|---|---|---|
| Previous template deployed by the owner | Verified the Worker’s D1 binding, the transition from unclaimed to claimed on the expected origin and removal of the earlier setup code. No application credentials were changed. | PASS |
| Local Worker and Edge | Opened the private setup link from local D1. Checked that the address bar was cleared and the form contained only name, email and password. Checked the separate backup flow, invalid link handling, a second browser, the Studio URL for a simulated binding, signup and removal of the cookie and setup record. Inspected layouts at 320, 390, 768, 1024 and 1366 pixels. | PASS |
| Automated checks | `npm run verify` passed 19 Node and five Python tests, build, dry run, site and application browser suites. Checked expiry, rejection on a different origin, required verification and cookie attributes. | PASS |
| Existing Free sandbox | Applied migration 0011 and deployed with the D1 shortcut configured. Verified the existing synthetic owner could sign in, use the dashboard, open Studio and sign out. | PASS |

The new link still needs a fresh install check through the authenticated Cloudflare Studio interface. No access credentials, private URLs or account identifiers are included in this record.

## 24 December 2026 · Cloudflare setup

| Environment | Exercise | Result |
|---|---|---|
| Clean source archive on Windows, Node 24 | Installed the lockfile with no local keys. Ran 19 Node tests, TypeScript, the production build and Wrangler dry run. Ran a second Wrangler dry run using automatically generated secrets and simulated empty bindings. The output contained neither key and the temporary file was removed. | PASS |
| Deployment tests | Exercised the initial lock against SQLite with all ten migrations. Covered competing builds, an upload failure, a later retry, denied access, partial bindings and a claimed installation missing its original key. | PASS |
| Local Worker and Edge | Ran `npm run verify` with five Python tests and both browser suites. The status response excluded the code. Repeated visits kept the code stable. Invalid, expired and superseded codes failed. The browser used a code read from local D1, signed in and verified deletion. Tested setup at five widths from 320 to 1366 pixels. | PASS |
| Existing Cloudflare Free sandbox | Applied migration 0010 and published with the new command. Verified the original secret names remained, the owner was still set and the setup table was empty. Signed in with the existing synthetic account, checked mobile navigation, opened Studio and signed out. | PASS |

The live test covered an existing installation. The first-deploy tests used local D1 and a dry run. New-account provisioning via the Cloudflare button is still an open release check.

## 24 December 2026 · Interface and discovery

| Environment | Exercise | Result |
|---|---|---|
| Windows, Node 24 and Edge | `npm run verify` passed 15 Node tests, five Python tests with age, TypeScript, production build, Wrangler dry run, static site and local Worker browser suites. The suite deliberately rejects invalid passwords and backup keys. | PASS |
| Local Worker | Checked setup, workspace, forms, Studio, inbox and alerts at 320, 390, 768, 1024 and 1366 pixels. Tested the workspace dialog, keyboard search, Enter selection, form filtering and the desktop/mobile switch. Checked the layout after correcting crowded tabs and clipped filters. | PASS |
| Static site | Tested both deploy links, local demo, comparison and FAQ. Checked normal and reduced motion and both successful and denied clipboard access with a simulated clipboard. No external demo requests. Verified a 1280 × 640 share image below 1 MB. | PASS |
| Clean copy of the staged files | Installed 149 dependencies from the lockfile, applied all nine local migrations, and ran `npm run check` with 15 passing tests and a successful dry run. npm reported zero known vulnerabilities. | PASS |
| Cloudflare Free sandbox | Verified health, demo, deployment links and preview noindex header. Signed in with a synthetic owner, navigated to Alerts using keyboard search, selected Forms on mobile, opened Studio and signed out. Checked that dashboard and Studio scripts loaded on demand. No page errors or off-origin requests observed. | PASS |
| Vite production output | The initial script went from 775.08 kB with the new UI in one bundle to 233.03 kB after splitting. Gzipped entry size was 74.12 kB. Dashboard and Studio scripts load separately. These are bundle sizes, not a network speed test. | PASS |

The comparison uses provider pages checked on 23 December. No conversion, search position or social reach data have been collected. See the [measurement plan](../docs/discovery.md).

## 23 December 2026 · Deployment and email updates

| Environment | Exercise | Result |
|---|---|---|
| Windows, Node 24 | 15 Node tests, TypeScript, Vite production build, Wrangler dry run, local documentation links, deployment URL and binding checks | PASS |
| Clean Windows checkout | Installed dependencies with `npm ci`, generated fresh keys with `npm run setup`, and applied all nine migrations. `npm run verify` passed the Node, build, dry run, five Python, site and Edge browser checks together | PASS |
| Published GitHub repository | README rendered the badge and both product screenshots. The badge opened Cloudflare sign-in with the deploy flow and `formnyx/formnyx` repository in the URL. No account or resources created through the button | PASS |
| Readiness and setup | Readiness and setup returned 503 for an incomplete database, missing or invalid keys, reused keys and a changed master key or origin. Valid fresh and claimed installs returned 200. The claimed installation could omit the bootstrap secret | PASS |
| Generated public site | Verified the canonical URL, Open Graph URL, social image, structured data, sitemap, robots file and isolated output directory. Rejected non-HTTPS origins, embedded credentials, paths and query strings. Used an example origin only | PASS |
| Local email binding and Edge | Rejected a second send inside 30 seconds, blocked even the correct code after five errors, reconnected and activated with a fresh code. Confirmed one automatic alert for a live response. Repeated after making the test wait for the simulator’s asynchronous mail files | PASS |
| Mock HTTP transports | Signed SES v2 region and sender, Resend delivery key reuse, Cloudflare REST queued, delivered, bounced and suppressed results, rejection, redirects, throttling and lost responses | PASS |
| Edge and local Worker with nine migrations | Saved a synthetic provider, checked redaction and access denial, switched providers in the UI, rejected incorrect and reused codes, verified a local mailbox, sent one simulated alert, skipped staff tests and disconnected successfully | PASS |
| Edge and local Worker | Owner-only snapshot credentials and destination secrets excluded from export. Prior browser regression tests passed | PASS |
| Windows, Python 3.14 and age v1.4.0 | All five backup and encrypted offline reconstruction tests passed with the updated schema | PASS |
| Static site in Edge | 320, 390, 768, 1024 and 1366 pixel viewport checks, sample submission toggle, no external demo requests, correct Cloudflare button destination | PASS |
| Cloudflare Free sandbox | Migration 0009 and new Worker deployed. Saved and disconnected synthetic Cloudflare, SES and Resend configurations. Secrets redacted, activation denied without proof, zero outbound messages and existing alert state unchanged. Rechecked preview, health and login after deployment | PASS |

Provider network requests were mocked or captured by the local email binding. No message was sent to a real mailbox. Real provider accounts, domain verification, deliverability, a clean-account button installation, and paid-plan tests require separate evidence.

## 23 December 2026 · Isolated development candidate

| Environment | Exercise | Result |
|---|---|---|
| Windows, Node 24 | Eight tests, generated Worker types, TypeScript, Vite bundles and Wrangler dry run | PASS |
| Node with SQLite and mocked providers | Rolled back insertion, test exclusion, scope, duplicate queue wake, stale lease, stale fence, trash and disabled destinations. Slack path, no redirects, email address change, unknown results and throttling | PASS |
| Local Wrangler and headless Edge | All seven migrations, workspace, mobile HTML, duplicate storm, trash, viewer permissions, vault baseline and changes, stale ack, revoked device | PASS |
| Local Edge | Dropped a committed 201. The automatic second request used the original nonce and returned 200. New published rule revision added the expected tag and status. A stale two-row edit updated neither row, then a fresh edit changed both | PASS |
| Local separate browser contexts | Sign out other device, single-use offline recovery, old session and password rejected, new login succeeds | PASS |
| Windows Python 3.14 | Three offline tests for durable progress before ack, purge, rollback on gap, wrong scope and changed epoch | PASS |
| Cloudflare Free sandbox | Initial cron and queue probe observed in D1. One synthetic submission produced one completed assignment | PASS |
| Cloudflare Free sandbox | Applied migrations 0004–0007. Reused the original synthetic key twice after upgrade, obtained HTTP 200 twice and found one original record. Hosted Edge login and inbox succeeded | PASS |
| Hosted Worker and Python companion | Default urllib client encountered a Cloudflare 1010 rejection. After adding the product User-Agent, synced twice over HTTPS, reopened SQLite offline, checked integrity and one original synthetic response, revoked the test device, confirmed 401 and restored the prior capture setting | PASS |
| Local Worker and Edge | Eighth migration, revoked invitation denied before signup, owner export, HTTP 503 while frozen, denied access to the account table, projected users exclude credentials, freeze release, old token returned 401 and original retry returned 200 | PASS |
| Windows Python 3.14 and age v1.4.0 | Five tests including the previous three. Accepted a verified encrypted round trip, rejected wrong identity, altered data, unexpected secret column and output collision. Rebuilt original trash with no active users or assignment jobs | PASS |
| Free sandbox → separate offline database | Used the Python client over HTTPS to create, decrypt and verify a snapshot. Source returned to service within the 9.8-second create-and-check run. Reconstructed a second time with a fresh local installation ID and the original synthetic response, zero active forms, sessions, deliveries and assignment jobs. Checked login, health and two retries afterward | PASS |

Reproduce the local suites using the [README](../README.md). Provider tests send no external messages. This record covers the named checks only. Costs under load, provider delivery, fresh-account provisioning, cross-platform restore, security review and public release approval remain open.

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

## 27 December 2026 · Local release candidate

Ran `npm run verify` in an isolated Windows working copy with `BROWSER_CHANNEL=chrome`, local D1 and Queues, simulated native email and mocked Resend requests. The test copy excluded the SES sending and UI exercises. No production data or real recipients were used.

- 39 Node tests passed, including schema and round-trip checks for all 18 starting points, private binding exclusion, native provider error guidance and upgrade readiness. The readiness test initially failed with migration 0012 missing. After updating the schema probe it correctly refused readiness until the migration was applied.
- TypeScript, production build, Wrangler dry run and five Python recovery tests passed, including archive encryption and rejection of an incorrect key.
- Chrome passed the site at five widths and the application suite. This included a direct Setup Center reload, back navigation, viewer denial, status before and after simulated mailbox verification, mobile overflow checks, invitation revocation, no-JavaScript submission, 20 concurrent retries, cross-origin receipts, 23-row filtered exports, template publication, visitor submission, template import and account recovery.
- This run does not establish real provider delivery, production performance, accessibility conformance or a clean hosted deployment. The current release gates are in [the checklist](../todo.md).

## 27 December 2026 · Workflow and recovery follow-up

- Isolated Windows, local D1 and simulated email, Chrome channel. Ran `npm run verify` excluding SES sending and UI exercises in the disposable test copy. All 39 Node tests, production build, Wrangler dry run, recovery suite, site and Chrome scenarios passed. No live provider messages were sent.
- Chrome verified a draft save after interrupting its first PATCH, the saved filter controls, opening and closing a response by keyboard, checklist persistence across reload, viewer isolation and an owner activity download spanning more than 30 unique events.
- Re-ran `python -m unittest discover -s tests -v` with age 1.4.0 after adding a schema 11 restore fixture. All seven tests passed, including restore of both 11 and 12 and refusal to pause for an oversized estimate.
- A 390 px screenshot revealed a clipped export button. After changing the layout, `npm run test:browser` passed with an additional internal-width assertion at 320, 390, 768 and 1024 px. Reviewed the corrected 390 px screenshot. TypeScript and documentation checks passed.
- The recovery preflight is an estimate. Live provider verification, production load, accessibility conformance and an uninterrupted backup protocol remain unverified.

## 29 December 2026 · Free installation and upgrade rehearsal

- Deployed a disposable Worker with separate D1 and Queue resources via Wrangler. Chrome initially received 404s for a stylesheet and setup request. D1 confirmed no owner had been reserved. After replacing the temporary password and waiting, Chrome created an owner, published a contact form, submitted from a mobile viewport, confirmed a single inbox entry, checked the email binding and signed out and back in.
- A repeat deployment found no pending migrations. D1 still showed a claimed installation, one form and one response. The most recent recorded queue probe had a receipt. Removed the disposable Worker, queue consumer, queue and database.
- In a separate sandbox, a cross-origin multipart submission produced one entry. Checked mobile filters and revoked an unsent viewer invitation. No production data was used.
- A local upgrade rehearsal from an older installation retained resource identities and added dashboard routing and the EMAIL binding. An isolated schema 11 fixture retained 10,000 responses through migration 12. A simulated 117-job backlog recovered in groups of 50, 50 and 17. These fixtures do not measure production throughput.
- The first-run regression test simulates the missing API routes. It cannot establish how long a new deployment will take to serve all assets. Automated accessibility scans cover selected states only. The Cloudflare dashboard seed flow, real inbox delivery and production rollback still need separate verification.

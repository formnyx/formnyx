# Formnyx build checklist

## 1.0 release order

1. Align package, runtime and backup versions. Verify legacy and current encrypted restore and refusal of unknown formats.
2. Run the full local suite in Chrome, validate the staged update lock and verify GitHub CI for that exact tree.
3. Exercise isolated Free installation, owner claim, submission, email, upgrade and restore. Keep unverified optional integrations experimental.
4. Publish v1.0.0 only after core checks pass. Verify the public release resolves to the tested commit and the update checker sees it.

Follow in order. Mark work complete only after recording the test and result in [evidence](verification/evidence.md). A local check cannot close a live gate. Keep credentials and private submission data out of commits.

## 1.0 evidence

- [x] Confirm the default Free schedule and queue bindings, password claim, secret removal, login after redeploy, one delivery for a retried POST, recipient-confirmed answers and inbox button, and offline encrypted restore. See [hosted evidence](verification/evidence.md).
- [x] Exercise both text models on the hosted waitlist prompt and handle Granite chat completions. Keep the full matrix below open for AI preview.

## Form creation and setup

- [x] Validate generated drafts against native controls, HTML and JSON inputs. [Local evidence and hosted test prompts](verification/ai.md).
- [ ] Run the [hosted quality matrix](verification/ai.md#hosted-checks-before-v10) with the candidate revision and record actual token usage and acceptance results before promoting AI as stable.

- [ ] On an isolated deployment confirm password-only owner setup, secret removal, recovery and team email sign-in. Verify a previous email-based owner after upgrade.
- [ ] With explicit account authorization and accepted vision terms, run a text request and a synthetic screenshot through Workers AI. Check JSON quality, time, CPU, quota cost, budget exhaustion and disabled binding behavior. Publish an edited draft, verify its page and POST endpoint, and confirm one stored receipt on retry.
- [ ] Recheck the reported browser error with the original site origin, method, status and redacted request ID. Verify both allowed and denied origins after publishing.

## Cloudflare pilots

- [x] Run local synthetic tests and the [capacity model](verification/evidence.md) on schema 13.
- [x] Install from the staged tree, verify a populated schema 12 export and compare projections through migration. Simulate interruption and reconcile later receipts locally.
- [x] Rehearse identity remapping and revocation, deny file access during a role change and verify encrypted attachment restore offline.
- [x] Test AI consent, all five suggestion actions, failure handling and budget limits with synthetic data.
- [ ] Measure a deployed interruption and rollback against isolated resources before approving live upgrades.
- [ ] In an authorized sandbox verify actual delivery events and quota behavior, Access owner recovery and team revocation, public embeds and Turnstile retries, inbound routing and digest schedules. Keep [optional bindings](docs/cloudflare-options.md) off until validated.
- [ ] Verify a real private scanner and R2 restore with metadata, retention policy and cost limits. Confirm provider terms, consent and costs before enabling AI.

## Launch checks for the current branch

- [x] Test late drawer responses, interrupted invitations, concurrent password recovery and lost delivery acknowledgements locally.
- [x] Rehearse encrypted recovery for schema versions 8 through 13 and offline host reversal with synthetic data.
- [x] Check browser framing, stale published forms, dashboard protection and role changes with local bindings.
- [x] Rehearse a local address change and rollback. Confirm retired sessions stay invalid and the new receipt survives.
- [ ] Rehearse the hosted deploy button on a fresh Free installation and record setup and sign-in CPU results.
- [ ] Confirm real mailbox receipt and delivery history using an authorized test address. Compare queue diagnostics with account metrics.
- [ ] Rehearse a deployed upgrade and recovery on isolated resources. Verify host ownership, sign-in, old links, notification URLs and restored IDs. Measure the pause.
- [ ] Review the candidate commit and evidence before publishing a release. Do not treat a passing local suite as live delivery proof.

## Deployment and team access · 24 December 2026

- [x] Explain the private Git copy option, build token, D1, queue and preview protection. Keep public form traffic separate from team membership.
- [x] Check multipart and URL-encoded browser submissions, JSON preflight, validation, retry receipts and a native HTML form.
- [x] Exercise issuing invitations, replacing a revoked link in the same tab, new and signed-in recipients, project selection, permissions and removal.
- [ ] Check the private repository option and Access policy screens during a new installation. Cloudflare owns the visibility checkbox.

## First sign-in · 24 December 2026

- [x] Confirm the previous Deploy to Cloudflare template generated a Worker, private setup record and successfully claimed account on a separate installation.
- [x] Replace the required owner-code field with a guided private setup link. Check browser isolation, link expiration, verified signup and the optional backup code locally.
- [ ] Check the new private link from a fresh deployment in the signed-in Cloudflare dashboard, including switching accounts and verifying the correct D1 shortcut.

## Cloudflare setup · 24 December 2026

- [x] Remove the required key fields, generate independent Worker secrets on first deploy and keep them stable across updates.
- [x] Guide the owner through one-time verification in D1 Studio. Test expiration, claim, removal and mobile layout locally.
- [x] Check a build without local keys. Upgrade the existing Free sandbox through the deploy script and verify sign-in with its original owner.

## Interface and discovery · 24 December 2026

- [x] Use Astryx components in the dashboard. Add workspace search, form filters, desktop and mobile previews, and reduced motion.
- [x] Check responsive layouts, keyboard navigation, simulated mailbox activation and the project demo. Verify the production build loads the dashboard and Studio separately.
- [x] Publish sourced plan comparisons, an HTML migration guide and a social preview. Run the sharing and metadata checks.
- [ ] Apply the [prepared repository settings](docs/discovery.md) with an owner session. Measure visits, clones and first successful submissions after publication.

## Verified increments · 23 December 2026

- [x] Add Cloudflare’s deploy button, document setup and test the deployment URL, deployment scripts and resource mapping.
- [x] Add project-owner setup for Amazon SES, Cloudflare Email and Resend. Exercise signing, provider responses, encrypted settings, code verification, delivery and disconnect with simulated providers.
- [x] Publish repository guides, example HTML, screenshots and a static project page with search metadata and a local demo. Check five viewport widths.
- [x] Check the published README, Cloudflare repository handoff, and local installation from tracked files. Verify invalid keys and incomplete migrations block readiness.
- [x] Generate and test canonical, sitemap, robots and social metadata for a chosen public site origin.
- [ ] Publish the project site on the approved domain. Confirm the public site can be indexed.
- [ ] Verify new-account creation through Cloudflare’s button and delivery to approved real mailboxes. Confirm DNS and provider access first.
- [x] E00 · Build and exercise the Worker, static app, D1, scheduled handler, queue and guarded setup. Deploy to dedicated Free test resources with Wrangler.
- [x] E01 · Local two-browser session revocation and single-use password recovery. Verify old password denial.
- [x] E02 · Prove 20 concurrent identical submissions converge, repeated receipts survive trash/restore, and a stale bulk action changes zero rows.
- [x] E03 · Apply four additive migrations to an existing isolated installation. Read its original response and retry its original key.
- [x] E04–06 · Exercise private invitation, viewer export denial, removal, inbox, tags, filtering, bulk status and test isolation.
- [x] E07 · Test fixed-provider validation and acceptance with fakes. Test duplicate queue consumption, stale leases, cancellation and fencing with SQLite.
- [x] E09–10 · Publish a template, collect without JavaScript, revise rules and verify the live tags and status against test input.
- [x] E16 · Simulate a dropped successful response in Edge. Verify the automatic retry reuses the nonce and returns HTTP 200.
- [x] E17 · Exercise scoped device enrollment, baseline, changes, acknowledgements, epoch mismatch and revocation locally. Check offline transactions from an independent SQLite reader.
- [x] E17 · Sync the synthetic Free deployment twice, reopen the local copy offline and verify a revoked credential is rejected.
- [x] E04 · Revoke a pending invitation and verify account creation is denied.
- [x] E17 · Freeze the local Worker, prevent intake during capture, enforce export scope and retire the export credential. Create and verify a synthetic encrypted kit and reconstruct a quarantined SQLite copy.
- [x] E17 · Repeat encrypted export from the Free sandbox, reopen offline, verify no historical sends, then confirm live login and duplicate protection.

## Next work

1. Complete the credential, tenant and authorization matrix, invitation lifecycle, owner transfer, audit coverage and abuse controls. Measure sign-in, ingestion and queue cost on the intended plan.
2. Finish delivery diagnostics, reminder episodes, broader rule conditions, retention, trash for parent objects, capacity warnings, accessibility and update checks.
3. Complete new-installation and response-only restore tooling, cross-account activation and rollback drills. Verify the supported operating systems and both deployment paths.
4. Run the release gates below, capture results on a single candidate and obtain explicit approval before collecting customer data. Optional features stay disabled until their gates pass.

## R0 · Feasibility

- [x] E00 · Build one Hono Worker with React/Vite, D1, queue, scheduled handler, rate limits and guarded setup. Check migrations, builds, static routing and local requests.
- [ ] G00 · Test clean GitHub Deploy button installation on Free, then separately authorized Paid. Check automatic keys, missing secrets, generated resource identities, collision handling, isolated previews and rollback.
- [ ] E01 / G01 · Measure supported password login on both plans. Prove Access alternative if needed. Verify identity, invitation, fresh authentication, recovery and session revocation on two devices.
- [ ] E02 / G02–G04 · Prove guarded tenant access, concurrent retries, atomic submission and outbox, fenced delivery and recovery under injected failures.
- [ ] E03 / G06 · Upgrade a disposable installation while accepting writes. Roll back code and rehearse isolated restoration.
- [ ] E15 · Prove incremental capture, durable local copy, encrypted kit and independent restore feasibility before locking architecture.

## R1 · Private alpha

- [ ] E04 · Claim, login, organizations, projects, invitations, scoped roles, audit, account recovery.
- [ ] E05 · External endpoints, versioned validation, tests, browser and JSON clients, origin and abuse controls.
- [ ] E06 · Inbox, filters, assignment, status, notes, tags, bulk changes and scoped exports.
- [ ] E07 / G05 · In-app notifications, configured email and one fixed webhook, delivery diagnostics and safe replay.
- [ ] E08 · Setup, health, alpha documentation, alpha security, restore and usage checks.

## R2 · Public V1

- [ ] E09 · Accessible Studio, templates, draft autosave, preview, immutable publication, hosted pages and iframes. Exercise F01–F10.
- [ ] E10 · Versioned rules, dry runs, analytics, budgets. Require G09 before offering optional AI.
- [ ] E11 · Client view, privacy controls, retention and owner-reviewed updates with rollback checks.
- [ ] E16 / G11 · Safety Net SN01–SN07 including trash, reminders, health and same-attempt retry.
- [ ] E17 / G11–G12 · DP01–DP09 including scoped sync, offline CLI, encrypted kit, both restore drills, epoch rotation and no historical sends.
- [ ] E12 · Repeat G00–G08, G11–G12, T01–T21 and browser, accessibility, security and cost reviews on the candidate. Record limitations and obtain owner release approval.

## Expansion after release

- [ ] E13 · Cloudflare R2 attachments only after G10, plus blueprints, handover and advanced Studio as needed.
- [ ] E14 · Evaluate workflows, realtime, semantic search, SDK and partitioning against measured demand.

## Release review · Setup Center and templates

- [x] Add 17 hosted templates, an HTML endpoint starter and portable draft import and export.
- [x] Show project-scoped scheduler, queue, inbox query and email evidence. Keep unsupported services visibly unavailable.
- [ ] Verify a fresh Free deployment, scheduler and queue recovery, live native mail with a configured domain, and measured time to first response.
- [ ] Exercise large migrations and recovery under load. Resolve the intake pause during snapshots before promising uninterrupted recovery.
- [ ] Pilot file storage, AI budgets and challenge verification on authorized resources. Evaluate push acknowledgments and scheduled encrypted backups separately.
- [ ] Verify accessibility, localization, RTL, dark theme, CPU and bundle budgets. Exercise permission changes and provider regressions on an isolated deployment.
- [ ] Review remaining enterprise requirements including identity federation, audit export, retention controls and documented support commitments before making enterprise claims.

## Recovery and workflow follow-up

- [x] Size a recovery capture before requesting maintenance. Record migration 12 in new archives and recognize earlier supported formats.
- [x] Retry interrupted draft saves with a bounded delay. Keep revision conflicts visible.
- [x] Cancel obsolete Inbox reads and support saved filters and keyboard navigation.
- [ ] Validate pause estimates against representative live data and latency. The offline restore process still requires a maintenance window for capture.

- [x] Verify setup progress and dismissal, mobile export controls, owner-only project activity download and previous-schema recovery.
- [x] Add a read-only GitHub Actions workflow for pull requests and main with Chrome and pinned age recovery tools.

## Free installation rehearsal

- [x] Verify password setup, publishing, mobile submission, sign-in and data persistence on an isolated Free Worker through Wrangler. See [evidence](verification/evidence.md).
- [x] Exercise a populated migration, delayed queue processing and a manual upgrade with preserved installation bindings.
- [ ] Repeat the first visit through the hosted deploy button and confirm the stylesheet loads immediately. Check for transient setup errors before announcing general availability.

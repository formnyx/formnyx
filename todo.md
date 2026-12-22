# Formnyx build checklist

Follow in order. Mark work complete only after recording the test and result in [evidence](verification/evidence.md). A local check cannot close a live gate. Keep credentials and private submission data out of commits.

## R0 · Feasibility

- [ ] E00 · Build one Hono Worker with React/Vite, D1, queue, scheduled handler, rate limits and guarded setup. Check migrations, builds, static routing and local requests.
- [ ] G00 · Test clean GitHub Deploy button installation on Free, then separately authorized Paid. Check secret prompts, missing secrets, generated resource identities, collision handling, isolated previews and rollback.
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

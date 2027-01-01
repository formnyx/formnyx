# Setup Center

Project owners and managers can open **Setup Center** from the workspace menu. The page reads the latest stored evidence on entry, on return to the tab and once a minute while visible. **Re-check** reads evidence immediately. It never sends a message, activates a provider or changes billing.

| Check | Evidence | What to do |
| --- | --- | --- |
| Installation | Successful installation checks and a completed scheduled run within 15 minutes | Check the scheduled trigger and Worker configuration. A new installation may still be waiting. |
| Background jobs | A queue test message reached the consumer within 30 minutes | Check the JOBS producer and consumer. Submit a synthetic assignment to check the full workflow. |
| Live inbox | A project inbox query ran successfully | Open Inbox to check polling in the current browser. |
| Email | A confirmed mailbox or provider acceptance within seven days, with readable configuration | Send a verification from Alerts and enter its code. Unknown outcomes require a provider log check before retrying. A provider accepting a request does not prove inbox delivery. |

The core summary covers the first three checks. A waiting heartbeat has no recorded success yet. An old heartbeat needs investigation. In **Alerts**, select **Needs review** to find failed or unconfirmed sends, including older attempts. Only retry a confirmed failure.

Basic spam filters are available. The [AI form builder](cloudflare-options.md#build-a-form-with-ai) reports local configuration. Only generating a preview tests the provider. File uploads require separate configuration. Manual recovery kits pause intake. See [operations](../OPERATIONS.md) before scheduling a maintenance window.

## Upgrade

Apply all D1 migrations through the normal deploy command before starting the updated Worker. Migration 0012 adds indexes for delivery evidence, unresolved alerts, audit history and form versions. Check readiness, open the project and verify one synthetic submission. Retain the indexes if rolling back the Worker.

## Read-only API

An authenticated project manager or owner can read `GET /api/v1/projects/{project}/capabilities`. The response contains project progress flags, a millisecond timestamp, a native binding flag and checks with an identifier, state, explanation and nullable evidence timestamp. A missing project or insufficient access returns 404. The endpoint does not return addresses, provider secrets or response payloads.

## Getting started

The checklist reads installation ownership, form creation, availability of an active published form, receipt of a live response and optional email evidence. It excludes spam, test data and trash. Publishing unlocks sharing. It cannot tell whether a link has been distributed. Pausing a form or removing the last live response can change the checklist on the next refresh. Hiding it saves a display preference for this project in the current browser.

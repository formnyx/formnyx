# Optional Cloudflare features

These are operator-configured previews. Test in an isolated installation before enabling them with real data. No new binding is required for a standard installation. Apply migration 0013 before deploying this code. Keep the same D1, queue, worker identity, secrets and installation origin. Never commit credentials. Store optional configuration on the installation copy and preserve it through upgrades.

## Before switching versions

1. Verify a separate encrypted export with the matching offline key. Record the installed Worker version, the current D1 bookmark, the UTC time and the active configuration. [D1 recovery guide](https://developers.cloudflare.com/d1/reference/time-travel/).
2. Review pending and uncertain alerts. Schedule a maintenance window. Back up private R2 objects and their attachment manifest separately if file uploads are enabled.
3. Apply the additive migration. Check /healthz, sign-in, a test form, the Inbox and Setup Center. Confirm public forms also work signed out. An accepted update dispatch does not establish that the build succeeded.
4. Roll back code only when it can read the stored schema. Keep the new tables. Do not overwrite newer submissions with an old snapshot. Quarantine a restored copy, reconcile newer IDs and audit uncertain sends before restarting automation.

Portable exports keep historical delivery records. They leave behind active jobs, provider correlation fields, challenge tokens, daily counters, digest reservations, file metadata and R2 objects. A portable restore is an offline, paused reconstruction. Retain independent copies of the original database and storage for operational recovery.

## Alerts

A response is recorded before notifications are processed. Recent deliveries shows the submission and alert reference, attempts, next retry if scheduled and the last outcome. Unknown means delivery may already have occurred. Check provider activity before authorizing another send. A recipient server accepting a message cannot guarantee inbox placement.

For downstream status, use an enabled sending domain and a dedicated private queue. Configure a separate consumer on this Worker. Keep the existing JOBS queue intact. Set these Worker variables together.

| Variable | Value |
| --- | --- |
| MAIL_EVENTS_QUEUE | Exact name of the new consumer queue, different from JOBS |
| MAIL_EVENTS_ZONE | Zone identifier of the sending domain |
| MAIL_EVENTS_DOMAIN | Exact sending domain or sending subdomain |
| WEEKLY_PROJECTS | Optional comma-separated project IDs, at most 100, with an active verified email destination |

Subscribe the dedicated queue to [Email Sending events](https://developers.cloudflare.com/email-service/reference/event-subscriptions/) for delivered, deferred, bounced, failed and rejected outcomes. Restrict producers to the trusted subscription. Never expose a public event endpoint. Routing-only domains do not supply this evidence. The application matches the hash of the provider ID for the currently accepted attempt. Events without a match get two short retries. Multiple matches are ignored. The first terminal result wins. Late evidence for retired attempts and sends without a recorded ID cannot resolve uncertainty. Check the provider log for those cases.

The Monday UTC digest reports the previous week's alerts by latest update. It runs for at most one eligible project per scheduled invocation. A reserved send with a lost acknowledgement is not automatically resent. Inspect the digests table for the most recent reservation. Disable by removing the variable. Never include customer answers in summaries.

## Passwordless sign-in

Use [Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) with a single self-hosted application and a specific allowlist. Protect /app, /app/*, /setup, /invite, /login, /recover and the interactive API including /api/v1/setup/status and /api/v1/me. Check the matching behavior on each hostname. Keep /s/*, /embed/*, /f/*, /thanks and public assets accessible. Preserve the separate authentication for /api/v1/kit/* and /api/v1/vault/* when configuring path policies. Do not turn on whole-Worker protection for a public form backend.

Set FORMNYX_ACCESS to a JSON string in Worker secrets. This example uses placeholders. It is separate from the Cloudflare dashboard invitation system.

```json
{
  "audience": "access-application-audience",
  "account": "cloudflare-account-id",
  "bootstrap": {"origin": "https://forms.example.org", "owner": "owner-local-id"},
  "users": [
    {"uuid": "verified-cloudflare-user-uuid", "user": "owner-local-id", "createEmail": "owner@example.org"}
  ]
}
```

For a fresh database the bootstrap owner ID, exact HTTPS address, Access account, audience, user UUID and email must match. Use a unique local ID. A recent login and an explicit click create the workspace. Initial provisioning still needs the standard deployment secrets. Remove bootstrap after the claim.

For an existing workspace omit bootstrap and createEmail. Map each verified UUID to its **existing local user ID** after confirming both identities out of band. Never reuse IDs. Revoke old password sessions before switching. For a new teammate add a unique mapping with createEmail, allow that person through Access and give them the project invitation privately. Provisioning alone grants no project role. Revoke project memberships and Access admission separately. Only infrastructure maintainers need Cloudflare Worker management permissions.

Access mode disables local password sign-in and recovery. Sensitive actions require a login less than ten minutes old. For rollback, first ensure the installation has an existing password owner with a tested recovery path and invalidate previous sessions. Fresh Access-only users have no local password. For them, repair the Access policy or mapping using the infrastructure account. Do not remove FORMNYX_ACCESS and assume password fallback. The password-authenticated recovery command cannot sign in as an Access-only owner. Retain a separately verified D1 backup. Do not adopt this preview for production until end-to-end recovery is rehearsed.

## Turnstile and private attachments

1. Set TURNSTILE_FORMS to a comma-separated list of public form IDs. Set TURNSTILE_SITE_KEY and the secret TURNSTILE_SECRET. Verify widget host permissions. TURNSTILE_HOSTS optionally lists additional exact hostnames for external HTML forms. Review the form's allowed origins separately.
2. Hosted and embedded forms render the widget. External sites must supply cf-turnstile-response and use an action of form_ followed by the public ID. A failed check stops new writes. A retry of an existing receipt can return its original ID. Removing the form from the allowlist requires removing the token from external clients as well.
3. For file intake bind a **private** R2 bucket as ATTACHMENTS and bind a trusted private malware scanning service as FILE_SCANNER. Set UPLOAD_FORMS to a subset of protected public IDs. Use multipart field _form_file. One PNG, JPEG or PDF up to 1 MiB per submission. The installation reserves a 64 MiB daily upload budget including failed attempts. R2 may incur charges. Set independent lifecycle, spending and retention controls. Never enable public bucket access.
4. Only staff on the project can download files for non-deleted responses. Each download is quarantined until FILE_SCANNER receives the raw bytes at POST /scan and returns HTTP 200 with X-Clean-SHA256 matching the lowercase hex SHA-256 of those bytes. The scanner must compute the hash itself and only return that header after a successful malware scan. Reject infected, unsupported or unscannable files. Disable request logging of private bytes. Failure or missing binding blocks release. No scanner is bundled. Review service costs before enabling. Downloads are untrusted. Scan outside Formnyx before opening. The scheduled job removes abandoned objects after one hour and objects associated with permanent deletion. Keep the binding active until cleanup drains. Copies and historical database restores may have missing files. Export the attachments table and the formnyx-files/ prefix separately.

For optional archival, install Python 3.11+, age and project dependencies. From the repo run `python tools/archive_r2.py BACKUP.age PRIVATE_KEY BUCKET` on an encrypted device. It verifies the source, uses local Wrangler R2 by default and checks the downloaded hash. Only the encrypted snapshot goes into R2. The explicit --remote flag writes to a live bucket and can incur charges. Use a dedicated private backup bucket. This helper does not create a new backup automatically.

### Encrypted attachment drill

Use an encrypted offline volume. Pause writes and lifecycle expiration while copying a consistent full SQLite snapshot and the matching private R2 prefix formnyx-files/INSTANCE/. The ordinary portable export omits attachments. The source directory must contain files named by submission ID. Keep the age identity separate. With age 1.4.0 run

```sh
python tools/attachment_backup.py backup snapshot.sqlite objects owner.key attachments.age
python tools/attachment_backup.py restore snapshot.sqlite attachments.age owner.key recovered
```

Backup verifies each object's checksum and decrypts the archive before publishing. Restore verifies the installation and manifest against the same snapshot and stages into a new directory. Never upload manifest.json. Restore only the listed objects into an isolated private bucket under their original keys with custom metadata sha set to the manifest digest. Confirm authorized downloads, denial after revocation and deletion before resuming service. The tool does not contact R2 or change D1. Reconcile newer submissions before any cutover.

## Inbox and analytics

- COUNT_VIEWS set to true counts hosted and embedded page requests, including bots and repeats. One D1 counter update per request. Analytics shows up to 25 forms across the last 30 UTC dates. No per-visitor identifiers or tracking beacon. Direct posts do not provide a conversion denominator.
- INBOUND_ROUTES is a JSON object mapping an exact lowercase address to a public form ID. Example `{"leads@example.org":"aaaaaaaaaaaaaaaaaaaaaa"}`. Route only that address to the Worker. Use a dedicated active form accepting email, subject and message. Allow the installation origin. Leave Turnstile disabled on this dedicated form. Use an unverified sender label. Anyone can submit to a public endpoint. Do not treat a sender address as proof of identity. Require a text part, Message-ID and a total size at most 64 KiB. Lists, automated replies and attachments are rejected. Keep notification recipients separate from routing addresses. Do not replace existing mail hosting without a separate routing plan.
- For optional suggestions bind Workers AI as AI and set AI_DAILY_REQUESTS to 1–99 requests per UTC day across the installation. This is a call budget, not a provider cost guarantee. The model is [@cf/mistralai/mistral-small-3.1-24b-instruct](https://developers.cloudflare.com/workers-ai/models/mistral-small-3.1-24b-instruct/). Only authorized staff can request suggestions. Inspect the excerpt manually, especially names and sensitive information. Simple masking cannot remove every identifier. Cloudflare receives the selected text when the user clicks Send. Output is untrusted text. No auto-reply, auto-tagging or deletion.
- For custom domain handover use the existing offline tools/rehearse_origin.py rehearsal on a private full database copy. Review public URLs, embeds, allowed origins, Access policy, Turnstile hostnames and mail settings before changing the pin. Verify domain ownership separately. Test both the old and new hosts and revoke stale sessions. The Members checklist does not change DNS.

## Launch evidence

Test real event subscriptions, verified recipients, redirects and native Access context, Turnstile across embed hosts, R2 lifecycle, inbound routing and provider quotas on a separately authorized sandbox. Local fixtures cannot prove those outcomes. Review [release checks](../todo.md).

## Build a form with AI

Text prompts default to [Granite 4.0 H Micro](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/), the lower-cost text option at [published rates](https://developers.cloudflare.com/workers-ai/platform/pricing/). Select Mistral Small 3.1 to try a different interpretation. Attaching a reference selects Llama Vision. Removing it restores the previous text choice. This picker affects only form generation. Inbox assistance keeps its separate model.

Each generation attempts one inference. The builder accepts up to 1,500 prompt characters and requests at most 768 output tokens for text or 1,024 for vision. With the dialog open, Back → Reopen preview reuses the last successful draft for the same prompt, model and image. Closing the dialog or replacing the image clears this in-memory result. A short text brief normally needs less input than a reference image. Failed requests after reservation count toward the daily budget. There is no automatic paid retry.

Formnyx accepts 1–15 fields, generates field keys locally and checks the result against the Studio schema. Use the final keys from **Share** when integrating with a website. Drafts with missing choices, repeated labels, common placeholders or recognizable credential requests can be rejected. These checks cannot guarantee that the draft follows the brief or catch every sensitive request, especially across languages. Review every field and the confirmation text before publishing. For a long form, start with the essential fields and add the rest in Studio.

Choose **Forms → Build with AI**. Start with a sample prompt or write your own. For example, “Create a workshop signup with required name and email, a choice of morning or afternoon and an optional accessibility request.” Click **Generate preview**, try the controls, then choose **Open draft in Studio**. Back keeps your prompt for another attempt.

Standard production builds add the Workers AI binding named `AI` unless the build variable `FORMNYX_DISABLE_AI=1` is set. Existing custom bindings are preserved. Development and local tests do not add a remote binding. Check the built configuration with `npx wrangler deploy --dry-run`. Existing installations need updated code and a rebuild.

With the binding and no explicit budget, form generation allows five requests across the installation per UTC day. Inbox assistance stays disabled. Set Worker variable `AI_DAILY_REQUESTS` to `0` to disable both, or 1–99 for a shared limit that enables both. Monitor [Workers AI usage](https://developers.cloudflare.com/workers-ai/platform/pricing/) separately. A request count cannot guarantee free usage.

In New form, open Build with AI. Owners and managers can describe a page and optionally attach a PNG, JPEG or WebP (up to 4 MiB). Remove private details. The browser resizes the image to at most 1024 pixels per side and re-encodes a JPEG before sending. Crop dense screenshots if needed. Formnyx does not save the prompt or reference. Workers AI processes them when you choose Generate preview. Requests share the installation's AI_DAILY_REQUESTS budget with inbox suggestions, including failed inference. No AI binding is needed for templates or manual editing.

For text use the AI binding and budget above. For image input the account operator must first review and accept the [vision model terms following Cloudflare's instructions](https://developers.cloudflare.com/workers-ai/models/llama-3.2-11b-vision-instruct/). Formnyx never accepts terms for you. Test with synthetic data. Inspect field names, choices, required flags, privacy and copy. A suggestion uses native controls and themes, not a pixel replica. Open the draft in Studio, edit it and publish to obtain the hosted page and POST URL. No custom model code, routing rules or notification destinations are imported.

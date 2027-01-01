# Update an existing Formnyx installation

Use **Updates** in the installation owner’s dashboard, or open `/app/updates` on the same Worker. Opening this page checks [official stable releases](https://github.com/formnyx/formnyx/releases). No update is offered for unreleased main-branch changes, previews or older versions.

If GitHub limits API requests, Formnyx also checks the official public release redirect. This fallback can show release notes but cannot install code. Retry after the API recovers. An empty release list means there is no stable update to install. If both checks fail, use **View GitHub releases** to inspect publication status. Keep the installation token scoped to your own copy.

## Older installations

Use this reviewed upgrade if your Worker predates Updates or the workflow stops with **Worker configuration changed**. It stages the current main branch, which can include unreleased changes. Back up the installation and check the maintenance window first. Use a clean clone of your installation repository with Node 24 and Git. Substitute your own repository name.

```sh
git clone https://github.com/OWNER/INSTALLATION.git
cd INSTALLATION
git fetch https://github.com/formnyx/formnyx.git main
git show FETCH_HEAD:scripts/install-updates.mjs
```

Review the installer before running it. In PowerShell or a POSIX shell run the following in that clone.

```sh
git show FETCH_HEAD:scripts/install-updates.mjs | node --input-type=module
git diff --cached --stat
git diff --cached -- wrangler.jsonc
```

The installer checks for a matching upstream source snapshot within the last 250 commits and refuses custom code. It stages an upgrade on a local branch. Check that the original Worker name, D1 ID, queues and rate limits remain intact. The installer adds missing dashboard routing and a Cloudflare Email binding. Existing EMAIL restrictions stay intact. Check [email setup](email.md) before merging. Older Resend and SES connections will stop sending and need to be replaced with Cloudflare Email. If any command fails, stop and review the differences manually.

After reviewing the code and migration changes, commit and push the branch. Open a pull request to your installation’s main branch. Merging can deploy to production.

```sh
git commit -m "Install Formnyx Updates"
git push -u origin HEAD
```

## Connect once

1. Confirm the installation repository uses GitHub Actions, permits the update workflow to push to main and has Cloudflare automatic production builds on main. Keep branch protections if your team requires review and update manually instead.
2. [Create a fine-grained GitHub token](https://github.com/settings/personal-access-tokens/new) scoped to **only the installation repository**. Give it **Actions → Read and write** for workflow dispatch. Set an expiry and rotate it before then.
3. In Cloudflare, open the existing Worker’s settings for variables and secrets. Add an encrypted secret named `FORMNYX_UPDATER`. Its value is `OWNER/INSTALLATION:github_pat_…` with the real token after the colon. Save and deploy the secret. Never commit it, paste it into chat or put it in a build log.
4. Open **Updates**. Confirm the installation repository shown is your own. A displayed link indicates configured credentials. GitHub checks permission when you request an update. Removing the secret disables dispatch.

## When a stable release appears

Read the release notes and make a recovery kit before upgrading. Sign in again if the current session is over ten minutes old. Choose **Update now → Confirm update**. The Worker verifies the selected release commit again and dispatches the installation workflow. This sends the token only to GitHub’s installation workflow endpoint. The workflow independently fetches the official release tag, checks its commit, checks the installed and release file manifests, preserves Worker configuration and pushes a fast-forward commit. Cloudflare runs the existing build and deployment commands.

Keep the tab open. The page checks the running version every ten seconds for up to five visible minutes. After the expected version appears, reload and verify `/healthz`, one form submission and the inbox. If confirmation times out, inspect GitHub Actions and Cloudflare Builds before retrying. A successful push alone does not prove a successful deployment. Roll back code only after checking migration compatibility. The updater never undoes database migrations.

Automatic updates require unmodified managed source, dependencies, tools, tests, docs and site files. Workflow changes, changed Worker configuration requirements and edits to historical migrations require manual review. No automatic backup or rollback is performed.

## Publishing releases

Maintainers must bump the installed version in `shared/update.ts`, stage managed files and run `node scripts/update.mjs --prepare-release`. Commit the resulting `formnyx.lock` with the release. Run `node scripts/update.mjs --check-release` against that commit. Upstream CI also verifies the manifest and native email binding. Test in a disposable copy before publishing a stable GitHub release with a matching `vMAJOR.MINOR.PATCH` tag. Do not regenerate the manifest in downstream installations to bypass a customization warning.

## Rehearse a host change offline

Keep the original hostname working. Escrow APP_MASTER_KEY separately from backups in an access-controlled secret store and verify retrieval. A setup password cannot recover this key. Without it the installation fails closed and encrypted destination credentials cannot be recovered from D1 alone. Restore the exact original secret from escrow. Never generate a replacement to clear an error.

1. Verify control of the new host through DNS and its certificate independently. Inventory hosted URLs, embeds, form actions, CORS allowlists and alert links. Schedule downtime for old links. Never forward submitted bodies to a different host automatically.
2. Restore a verified full backup to a private, isolated SQLite file with the current migrations. A CSV export is insufficient. Finish outstanding sends, tests and backup freezes. Run `python tools/rehearse_origin.py copy.sqlite https://old.example.org https://new.example.org` on a trusted terminal. Enter the original key privately. Only a memory copy is changed. The tool checks the stored key fingerprint and simulates pausing writes, removing sessions, changing the pin and reversing it. It cannot verify ownership or change a Worker.
3. Before considering a real switch, test a disposable clone with external sends disabled. Hold writes and jobs throughout the transition. Do not use a timed export freeze as a permanent lock. Check the expected old pin, preserve the instance and key, invalidate sessions and change only the origin pin under maintenance. Keep the old route isolated. Check new sign-in, prior cookie rejection, form rendering, allowed and denied browser submissions, inbox counts and the host in a captured alert. Confirm credentials still decrypt. Stop on any mismatch.
4. For rollback pause again, invalidate sessions, reverse the pin on the same current database and restore the original routing and client URLs. Verify readiness and receipt counts before reopening. Never restore an older snapshot over later submissions. This rehearsal does not authorize a production cutover.

### What a recovery kit preserves

The offline kit restores organizations, projects, paused forms, versions, submissions and notes. User identities, roles, delivery history, destination metadata and audit records are historical evidence only. A restored file stays in maintenance. It is not a ready-to-deploy installation. Account credentials, sessions, invitations, device pairings, destination secrets, deduplication keys and pending events do not transfer. Recreate access, reconnect integrations and rebuild mirrors separately. Reconcile recent receipts before retrying any submissions or sending alerts. Keep a separate full database backup and original secrets for installation recovery.

# Update an existing Formnyx installation

Use **Updates** in the installation owner’s dashboard, or open `/app/updates` on the same Worker. Opening this page checks [official stable releases](https://github.com/formnyx/formnyx/releases). No update is offered for unreleased main-branch changes, previews or older versions.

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

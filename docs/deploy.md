# Deploy Formnyx to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/formnyx/formnyx)

Use a GitHub account and a Cloudflare account that can create Workers, a D1 database, a Queue and a scheduled trigger. The button opens Cloudflare’s [guided deployment flow](https://developers.cloudflare.com/workers/platform/deploy-buttons/). It copies the public source into your own repository and prepares a build. Review the resources before confirming. This project is in preview. Use a fresh test installation and synthetic responses.

## 1. Prepare your keys

Run this once in a private local terminal with Node.js 24. Do not run it in a build job, shared terminal or logged chat.

```sh
node -e "const {randomBytes}=require('node:crypto'); for (const k of ['BOOTSTRAP_SECRET','APP_MASTER_KEY']) console.log(k+'='+randomBytes(32).toString('base64url'))"
```

Store the results separately in a password manager. Each secret must be a different 43-character base64url value. Never commit either key or reuse the local development file.

## 2. Review the setup screen

1. Click **Deploy to Cloudflare**, choose your accounts and create a new repository and Worker. Do not use the name of a deployed application.
2. Choose a **new** D1 database for `DB`. Keep `JOBS` and the queue consumer attached to the same **new** Queue. Confirm the rate-limit namespaces are unique for the installation. Leave version previews disabled.
3. Enter the two private values as Worker secrets. The template uses `.dev.vars.example` for the secret prompts. If prompts are absent, add them to the Worker under **Settings → Variables and Secrets** as encrypted secrets before claiming. Do not put them in plaintext build variables.
4. Check the root directory is the repository root. Choose `npm run build` for build and `npm run deploy` for deploy. The deploy script applies remote D1 migrations to binding `DB` before publishing the Worker. The project pins Node 24.
5. Inspect the generated configuration for the actual D1 ID and queue names. If a binding is missing or names another installation, stop and correct the mapping before applying migrations. Select a stable HTTPS origin before the first claim.

## 3. Claim and check

Visit `/healthz` on your deployed origin. Expect `{"ready":true}`. Open `/setup` there and enter your bootstrap secret, name, email and password. Create a recovery code under **Account**. Sign out and sign back in before removing the bootstrap binding. Keep the master key stable.

Publish a sample contact form. Submit fictional data and confirm the response appears in **Inbox**. Check **Safety Net** for the scheduler and queue, then [configure email](email.md) if desired. No external email credentials are needed for core collection.

## Updating safely

A connected build can deploy future changes. Review your own build triggers and protect the deployment branch. Keep previews isolated. Confirm the origin, master key, database, queue and migration order on every update. Review [operations](../OPERATIONS.md) before rollback. A code rollback doesn’t reverse a migration.

## Common problems

| Symptom | Check |
|---|---|
| Setup unavailable | Confirm both distinct secrets are installed on the runtime and migrations ran on the correct D1 database. |
| Health returns `503` | Verify all migrations applied, the installation is outside maintenance, and the original master key and origin match. Before claiming, check both key formats and make sure the keys differ. |
| Login works on one host only | Use the HTTPS origin used for the owner claim. |
| No automatic jobs | Check the queue producer and consumer names, scheduled trigger and recent Worker logs. |
| Alert is pending | Wait for the scheduled sweep and verify the project destination remains active. |
| No deployment prompts | Check repository access and use the root Wrangler template. Keep the setup guide open while reviewing the generated configuration. |

## Public project site

The project page is separate from the dashboard. For a public launch, replace the sample origin with the final HTTPS domain of the marketing site.

```sh
npm run build:site -- https://www.example.org
```

Publish only the freshly generated `site-dist/` directory at that host's root. The build writes a canonical URL, local social image references, structured data, `robots.txt` and `sitemap.xml`. It publishes nothing by itself. Keep the dashboard, customer deployments and sandbox separate. Apply `X-Robots-Tag: noindex, nofollow` to any preview.

After deployment, check that the page, sitemap and `/assets/social.png` load over HTTPS. Confirm the canonical URL matches the public page and submit its sitemap from a verified Search Console property. Use the public domain for the GitHub About link and `site/assets/social.png` for the repository social preview.

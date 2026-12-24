# Deploy Formnyx to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/formnyx/formnyx)

**No terminal or keys required.** Formnyx creates the private keys on the first deploy. For your first sign-in, open a private setup link from your Cloudflare dashboard. Anyone can visit a public Worker URL, so the link protects the first owner account. Start with fictional data during preview.

## Deploy

1. Click **Deploy to Cloudflare** above. Connect GitHub and Cloudflare if asked. [Cloudflare’s deploy flow](https://developers.cloudflare.com/workers/platform/deploy-buttons/) creates your own copy of the repository.
2. Choose a new Worker, D1 database and queue. Keep the suggested build and deploy commands, `npm run build` and `npm run deploy`. Confirm the deployment.
3. Open the deployed site at the HTTPS address you plan to keep. The first visit creates your private setup link.

## Create your workspace

1. Click **Open Cloudflare Studio**. If the dashboard asks, select the account you used to deploy. You can also open [D1](https://dash.cloudflare.com/?to=/:account/workers/d1/), choose the database listed under your Worker’s **Bindings → DB** and open **Studio**.
2. Select the **formnyx_setup** table. Open the **setup_link** on your deployed domain or copy it into **Paste a link or use a backup code**. Keep the link private. It expires in 15 minutes.
3. After you see **Cloudflare ownership verified**, enter your name, email and a password of at least 12 characters. Choose **Create workspace**. The link and backup code are deleted. Future visits use your usual email and password.

If an older installation still shows **Owner code**, use the **code** value in the same table. Never send your private link or code to another person.

Save a recovery code from **Account** and check sign-in. Publish a test form, submit a fictional response and find it in **Inbox**. Check **Safety Net** for the scheduler and queue. [Email alerts](email.md) are optional.

## Updates and key storage

The deploy script applies D1 migrations and checks the Worker for existing secrets. On a fresh install it sends two independent keys directly to [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/) during upload. They stay out of Git and the browser. Updates preserve the existing secrets and sign-in. Older unclaimed deployments with a manual bootstrap secret still accept that secret.

Keep the same Worker, origin, D1 binding and queue across updates. Protect the connected branch and keep previews isolated. Cloudflare does not display the generated master key later. Deleting the Worker or replacing that key can make encrypted settings inaccessible. An account recovery code cannot restore a lost master key. If your organization requires offline key escrow, provision your own separate `APP_MASTER_KEY` and `BOOTSTRAP_SECRET` as Worker secrets before deploying manually, and store protected copies. Each must be 32 random bytes encoded as unpadded base64url.

## Troubleshooting

| Symptom | What to do |
|---|---|
| Cloudflare still requests two secrets | Close the old setup tab and reopen the button from the current Formnyx README. Check that you selected the latest template, especially if you copied an earlier version. |
| No link in Studio | Open your deployed site first, then refresh Studio and check the Worker’s DB binding. A completed setup removes the link. |
| Incorrect or expired link | Refresh the setup page, then refresh Studio. Use the latest link on your own deployment. If you have multiple domains, use the one shown in the link. |
| Initial upload failed | Review the build error and check that the build token can manage this Worker and D1. A failed first upload holds an initialization lock for up to 15 minutes. Retry after it expires. |
| Health returns `503` | Check `/healthz`, the migration log, maintenance status, original Worker secrets and origin. A claimed installation will refuse a new master key. |
| No automatic jobs | Confirm the queue producer and consumer use the same queue. Check the scheduled trigger and recent Worker logs. |

See [operations](../OPERATIONS.md) before rollback. Reverting code does not reverse data migrations.

## Public project site

The project page is separate from the dashboard. For a public launch, replace the sample origin with the final HTTPS domain of the marketing site.

```sh
npm run build:site -- https://www.example.org
```

Publish only the freshly generated `site-dist/` directory at that host's root. The build writes a canonical URL, local social image references, structured data, `robots.txt` and `sitemap.xml`. It publishes nothing by itself. Keep the dashboard, customer deployments and sandbox separate. Apply `X-Robots-Tag: noindex, nofollow` to any preview.

After deployment, check that the page, sitemap and `/assets/social.png` load over HTTPS. Confirm the canonical URL matches the public page and submit its sitemap from a verified Search Console property. Use the public domain for the GitHub About link and `site/assets/social.png` for the repository social preview.

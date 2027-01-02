# Deploy Formnyx to Cloudflare

## Check schedule capacity before deploying

Reserve one Cron Trigger for each installation. If Cloudflare reports a partial trigger update, the site may already be reachable. Keep the existing Worker, D1, queue and secrets. Check **Settings → Triggers** for the five-minute schedule and the queue consumer. Resolve the account limit before retrying the same deployment. Leave other installations untouched. A reachable site alone does not verify recovery cleanup, retention, delivery retries or digests. See [Cloudflare account limits](https://developers.cloudflare.com/workers/platform/limits/#account-plan-limits).

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/formnyx/formnyx)

**No terminal or keys required.** Formnyx creates the private keys on the first deploy. Choose a unique owner password during deployment. Only someone who knows it can create the first account. Start with fictional data during preview.

## Deploy

1. Click **Deploy to Cloudflare** above. Connect GitHub and Cloudflare if asked. [Cloudflare’s deploy flow](https://developers.cloudflare.com/workers/platform/deploy-buttons/) creates your own copy of the repository.
2. Select **Create private Git repository** to keep your copy private. Choose a new Worker, D1 database and queue. Keep the suggested build and deploy commands, `npm run build` and `npm run deploy`. Set **OWNER_SETUP_PASSWORD** to a unique password of 12–128 characters. Save it in your password manager and confirm the deployment.
3. Open the deployed site at the HTTPS address you plan to keep.

### Installing a second workspace

Choose a new Worker name and **Create new** for both D1 and the queue. If Cloudflare selects a database claimed by another Worker on a different `workers.dev` Worker name, the first deployment automatically creates a dedicated database and queue. This needs permission and quota to create both. Check the build log for their names. A failed build may leave unused resources.

The generated repository may still show the original bindings. Use **npm run deploy** for future builds. The installer restores the generated bindings from the Worker's `FORMNYX_RESOURCES_…` secret name. Keep it with the original keys. Before running manual migrations, previews or direct Wrangler deployments, align your copy of `wrangler.jsonc` with the actual Worker bindings, including both queue entries.

For custom domains, unknown tables or a missing key on the same Worker, setup stops. Leave the original database and secrets intact. Select fresh resources with unused names or [update the existing installation](updates.md) through its original Worker.

## Cloudflare settings

Cloudflare hosts the [deployment screen](https://developers.cloudflare.com/workers/platform/deploy-buttons/). Check the options before deploying.

| Setting | Recommended for a public form |
|---|---|
| Git account and repository | Choose your GitHub account. Tick **Create private Git repository**. This controls who sees your copy of the code. Your existing repositories stay unchanged. |
| Project name | Use a unique name such as `myshop-forms`. Your copy has its own deployment branch. |
| DB | Select **Create new**, name it `myshop-forms-db`, keep location automatic and leave read replication off. D1 stores forms and responses. |
| JOBS | Select **Create new** and use a unique name such as `myshop-forms-jobs`. The queue handles background work. |
| Commands and path | Keep `npm run build`, `npm run deploy` and root `/`. Leave extra variables blank for a standard install. |
| Preview builds | Switch off if you don’t need branch previews. Otherwise keep the suggested preview command and isolate preview resources. |
| Protect with Cloudflare Access | Leave off or choose **Previews only**. **All traffic** also protects published forms and POST endpoints, so anonymous visitors may get a login prompt. |
| Authentication policy | Optional for protected previews. **Cloudflare account** admits account members. **Email domain** admits verified addresses across the chosen domain. Avoid shared public email domains. Session duration controls the Access sign-in period. |
| API token | Use a dedicated build token for the intended account. Check the failing operation in the build log before expanding a token. Formnyx needs Worker deployment, D1 migrations and queue access. The standard install does not configure certificates, AI Search, artifacts or email routing rules. |

[Cloudflare Access](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) gates traffic. To give someone inbox or form permissions, use [Formnyx Members](usage.md#invite-a-teammate) after setup. They do not need a separate deployment or GitHub access.

## Create your workspace

1. Open the deployed site. Enter only the **Owner setup password** you chose during deployment. Select **Create workspace**.
2. Sign in from another browser to confirm your password works. Save a recovery code from Account in a private password manager. Existing email accounts and invited members still use email sign-in. New password-only owners use an internal identifier, `owner@formnyx.invalid`, which cannot receive mail. Configure notification recipients separately. Formnyx now uses the account password hash and rejects all further setup attempts.
3. Remove only **OWNER_SETUP_PASSWORD** from the Worker's **Settings → Variables and Secrets** and deploy the change. Cloudflare retains this separate copy until removed, even if you change your account password. Keep all other Worker secrets. Removing the setup secret after signup does not affect sign-in.

Forgot the password before signup? Replace **OWNER_SETUP_PASSWORD** with a new secret in the Worker settings and deploy the change. After signup, use account recovery instead. Never put a password in Git or in a plain-text variable.

### Older installations and manual deployments

If you see **Connect your workspace**, this installation uses a private link instead. An unclaimed Worker running the new code can switch to password setup by adding **OWNER_SETUP_PASSWORD** as a Worker secret and deploying the change.

1. Click **Open Cloudflare Studio**. If the dashboard asks, select the account you used to deploy. You can also open [D1](https://dash.cloudflare.com/?to=/:account/workers/d1/), choose the database listed under your Worker’s **Bindings → DB** and open **Studio**.
2. Select the **formnyx_setup** table. Open the **setup_link** on your deployed domain or copy it and click **Paste and verify** on the setup page. If clipboard access is blocked, paste the link manually and choose **Continue**. Keep the link private. It expires in 15 minutes.
3. After you see **Cloudflare ownership verified**, enter your name, email and a password of at least 12 characters. Choose **Create workspace**. The link and backup code are deleted. Future visits use your usual email and password.

If an older installation still shows **Owner code**, use the **code** value in the same table. Never send your private link or code to another person.

Save a recovery code from **Account** and check sign-in. Publish a test form, submit a fictional response and find it in **Inbox**. Check **Safety Net** for the scheduler and queue. [Email alerts](email.md) are optional.

## Updates and key storage

Cloudflare builds from the repository it created in your account. An update to the Formnyx template does not change that copy. Review updates on a branch and keep the generated Worker name, D1 ID, queue names and deployment settings. For the external submission receipt fix alone, compare [worker/public.ts](https://github.com/formnyx/formnyx/blob/main/worker/public.ts) with your version. Apply the response change and deploy from your connected branch. Check the result using a new fictional submission.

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

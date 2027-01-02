# Usage and limits

The installation owner opens **Usage** from the dashboard. Local counters include all projects, update on refresh and reload every five minutes while visible. Today starts at midnight UTC. Deleting a response or retrying a failed alert can change retained counts. One response sent to three email addresses can produce three accepted alerts. Acceptance is not delivery confirmation. Verification emails and digests are outside these alert counters.

## Include other Workers

The installation cannot infer account usage from its own database. To enable aggregate estimates, create a Cloudflare API token with **Account → Account Analytics → Read** scoped to this account. In the Formnyx Worker’s **Settings → Variables and Secrets**, configure the following, preserve them on future deploys and refresh Usage.

| Setting | Value |
| --- | --- |
| `USAGE_ACCOUNT_ID` | Your 32-character Cloudflare account ID |
| `USAGE_ANALYTICS_TOKEN` | Encrypted Worker secret with the scoped read permission. Never put it in source or browser code |
| `USAGE_PLAN` | Set to `paid` for Workers Paid. Otherwise the page uses Free reference limits |
| `USAGE_BILLING_DAY` | Paid cycle start day in UTC, 1–31. Shorter months use their last day. Without it, only daily numbers appear |
| `USAGE_EMAIL_DAILY_LIMIT` | Optional current daily quota for non-verified recipients. Update it when Cloudflare adjusts the quota |

Plan settings are operator supplied. Change them when upgrading or downgrading. Formnyx does not request billing access. Revoke the token and remove the secret to disconnect. Delivery continues without analytics.

The Worker queries [account analytics](https://developers.cloudflare.com/analytics/graphql-api/) without filtering by script, queue or database. No submitted answers or addresses are sent. Unsupported dates, missing permissions or failed queries show as unavailable. Sampling, lag, different reset times and message sizes can affect estimates. Use Cloudflare’s dashboard for billing, storage, CPU and shared AI neuron consumption. Local AI request and upload limits are separate safeguards.

[Verified destinations](https://developers.cloudflare.com/email-service/platform/limits/) are exempt from the daily sending quota. Workers Free requires them. Formnyx verification is separate. On Paid, the [included email allowance](https://developers.cloudflare.com/email-service/platform/pricing/) and daily reputation limit differ. Paid overages may incur charges. Email events are an estimate, not guaranteed capacity.

Reference allowances come from [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [D1](https://developers.cloudflare.com/d1/platform/pricing/) and [Queues](https://developers.cloudflare.com/queues/platform/pricing/). The [queue metric](https://developers.cloudflare.com/queues/observability/metrics/) uses the sum of billable operations, including reads, writes and deletes.

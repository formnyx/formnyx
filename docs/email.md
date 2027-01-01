# Cloudflare Email alerts

Formnyx sends notifications through Cloudflare Email. Each project has one email destination. The project owner sets it up. Form responses stay in the inbox even when email fails.

## Connect your inbox

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/), select the account that owns your Worker. Open **Compute → Email Service → Email Routing → Destination Addresses**. Add the inbox that should receive alerts. Confirm it if Cloudflare asks. Workers Free requires a [verified destination](https://developers.cloudflare.com/email-service/configuration/destination-addresses/).
2. Open **Alerts** in Formnyx. Look for **Cloudflare Email binding detected**. The native Worker binding needs no API key.
3. Keep the suggested sender. For a Worker at `contact.myteam.workers.dev`, use `alerts@myteam.workers.dev`. Use the account subdomain, omitting the Worker name. This works for verified destinations without a custom domain. If your site uses a custom URL, enter the account sender manually or use a domain configured for [Email Sending](https://developers.cloudflare.com/email-service/get-started/send-emails/).
4. Enter the verified recipient and click **Save and send verification email**. Open **Verify your Formnyx email alerts**. Enter the eight-character code in Formnyx and choose **Verify and enable**. This separate step confirms mailbox access.
5. Submit a live form in the same project. Check **Inbox** and the delivery history in **Alerts**. The subject includes the published form name and a short response reference. The body shows the project, UTC time and a sign-in protected link to the response.

### Customize response emails

New email connections include answers by default. For an existing connection the project owner can enable **Alerts → Edit email content → Submitted answers → All submitted fields** without reconnecting. Confirm the verified mailbox is trusted to receive answers from every form in the project. The preference applies at send time, including queued alerts and manual retries. Previously delivered copies remain in the recipient's mailbox even after deletion in Formnyx.

Open **Alerts → Edit email content** after verification. Change the subject, opening message and button text, or hide the project name and timestamp. Use `{form}`, `{project}` and `{id}` in the subject and opening message. The preview uses synthetic data. The response link always opens your installation and requires sign-in.

Choose **Selected fields only** to include exact, case-sensitive field keys, one per line, across the project. A selected object includes its nested values. New fields stay out unless they match a selected key. Choose **No answers** to send only a summary. Choose **Restore defaults** and **Save email content** to return to the branded design with all answers. Cancel discards the draft. Verification, weekly digests and Slack messages are separate.

Answers use labels from the submitted version and keys for undeclared fields. Large responses are shortened with a notice and a link to the complete record. Internal notes and file contents stay in Formnyx. Verification codes, Slack alerts and weekly summaries never carry submitted answers.

## Existing installations

Older copies keep their own Worker configuration. Add the following top-level entry to your installation’s `wrangler.jsonc` and redeploy the same Worker, preserving its existing database, queue and secrets. If you already have a restricted EMAIL binding, keep its restrictions.

```json
"send_email": [{ "name": "EMAIL" }]
```

An installation without the binding can still use Cloudflare’s REST API with an onboarded sender domain, account ID and scoped Email Sending token. The workers.dev sender needs the native binding. Legacy non-Cloudflare credentials are no longer used. Disconnect an unavailable email destination and set up Cloudflare Email. Revoke any retired credentials with their issuer.

## Troubleshooting

- **No message** — Check both Cloudflare destination verification and the Formnyx verification step. Check spam, mailbox filters and suppression settings. Accepted means Cloudflare took the request. Inbox delivery is separate.
- **Invalid code** — Use the latest code within 15 minutes. The screen shows the expiry time and remaining attempts. Five wrong guesses invalidate it. Wait 30 seconds between verification requests. Requesting another code replaces the old one.
- **Wrong sender** — Gmail can receive alerts. It cannot act as your Cloudflare sending domain. Check any `EMAIL_FROM` or `EMAIL_TO` restrictions and the [binding configuration](https://developers.cloudflare.com/email-service/configuration/send-bindings/).
- **Settings unavailable** — Sign in again as the project owner before changing a destination. Check the scheduler and queue in Safety Net if a live submission never leaves the queue.

## When delivery is uncertain

Accepted means the provider took the message. If the outcome is unknown, check provider records before retrying. Formnyx never retries an unknown result automatically. An owner with a fresh session can use **Review and retry** to acknowledge the risk of duplicate mail. This action is audited. If a queue wake fails, look for DELIVERY_WAKE_FAILED in Worker logs. The scheduled scan can pick up pending work without another form submission.

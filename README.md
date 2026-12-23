# Formnyx

**An open-source form builder, HTML form backend and shared inbox for Cloudflare Workers.** Publish a hosted contact form or connect an existing website. Collect responses in your own D1 database and get email notifications through **Amazon SES, Cloudflare Email or Resend**.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/formnyx/formnyx)

[Deployment guide](docs/deploy.md) · [Email setup](docs/email.md) · [Examples](docs/usage.md) · [Testing](verification/evidence.md) · [Roadmap](todo.md)

> **Preview release** — the Free sandbox has been exercised with synthetic data. Review the [remaining release checks](todo.md) before accepting customer data.

![Formnyx Studio with a published contact form, HTML endpoint and embed settings](site/assets/studio.png)

## What you can do

- Build forms from templates. Preview drafts, publish versions and restore an earlier draft.
- Use a hosted page, iframe, HTML POST or JSON API. Retry the same submission with its original idempotency key.
- Share an inbox with your team. Assign responses, add private notes, apply rules, filter tags and export CSV or JSON.
- Connect one email provider per project, verify its mailbox and track delivery. Slack is optional.
- Recover deleted responses, keep an optional offline mirror and verify an encrypted installation snapshot.

## Connect your first website

Create an **Endpoint** in the dashboard, publish it and replace the example URL below with the POST endpoint from **Share**.

```html
<form action="https://forms.example.org/f/YOUR_PUBLIC_ID" method="post">
  <label>Your email <input name="email" type="email" required></label>
  <label>Message <textarea name="message" required></textarea></label>
  <button type="submit">Send message</button>
</form>
```

Open **Inbox** to view the response. To receive notifications, choose **Alerts**, select a provider, save the sender and recipient, then confirm the code sent to the recipient.

![Project email setup for Cloudflare Email, Amazon SES and Resend](site/assets/alerts.png)

## Run locally

Use Node.js 24, npm and Git. Python 3.12+ is optional for offline tools.

```sh
git clone https://github.com/formnyx/formnyx.git
cd formnyx
npm ci
npm run setup
npm run dev
```

Open [127.0.0.1:5173](http://127.0.0.1:5173) and use the bootstrap value from the ignored `.dev.vars` file. Keep this origin stable after claiming. Use separate keys for every installation. Follow the [local testing guide](docs/usage.md#verify).

## Repository map

| Path | Purpose |
|---|---|
| [src](src) | React dashboard, form studio and team inbox |
| [worker](worker) | Hono routes, D1 operations, email providers and queue consumers |
| [shared](shared) | Form validation, rules and provider definitions |
| [migrations](migrations) | Ordered D1 schema changes |
| [public](public) | Hosted form client and static security headers |
| [site](site) | Standalone project site and public screenshots |
| [tools](tools) | Optional Python mirror and recovery utilities |
| [tests](tests) · [scripts](scripts) | Browser tests, provider simulations and local setup |

## Guides and support

[Operations and backups](OPERATIONS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

If Formnyx helps with your project, share an example in [GitHub Issues](https://github.com/formnyx/formnyx/issues). Remove personal data and credentials before posting.

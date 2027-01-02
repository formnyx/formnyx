<p align="center"><img src="site/assets/icon.svg" alt="" width="60"></p>

# Formnyx

**Turn an HTML form into a shared inbox on your own Cloudflare account.**

Formnyx is an open-source form builder and HTML form backend for Cloudflare Workers.

Keep your site and change one form action. Starting from scratch? Describe the form you want, pick a template or build it yourself. Every published form gets a POST endpoint. Hosted forms also get a page you can share.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/formnyx/formnyx)

[Quick start](#deploy-your-first-form) · [Try locally](#run-locally) · [AI builder](#describe-your-form) · [Migrate from Formspree](docs/compare.md) · [Update an installation](docs/updates.md)

**MIT licensed · No monthly Formnyx submission cap · No per-response license fee**

Responses live in your D1 database. You manage access, upgrades and backups. [Cloudflare quotas, rate limits and provider charges](docs/compare.md#is-formnyx-unlimited) still apply.

> **Preview** · Use fictional data while evaluating. [What we've tested](verification/evidence.md) · [Open checks before v1.0](todo.md)

![Formnyx Studio showing the form preview, share links and POST endpoint](site/assets/studio.png)

## Deploy your first form

1. **Deploy.** Use the button above. Select **Create private Git repository**, name your Worker and create a new D1 database and queue. For public forms, leave Cloudflare Access off or choose **Previews only**.
2. **Claim your workspace.** Set a unique `OWNER_SETUP_PASSWORD` of 12–128 characters. Open the deployed URL, enter that password and [remove the setup secret](docs/deploy.md#create-your-workspace).
3. **Choose a starting point.** Open **Forms** and pick a path below. Review your draft in Studio, publish and open **Share**.
4. **Check delivery.** Send a fictional response through the published page or your website. Find it in **Inbox**. [Connect Cloudflare Email](docs/email.md) to route alerts by project or form. [Check usage](docs/limits.md) across your installation and optionally your Cloudflare account.

| What you have | Where to start |
| --- | --- |
| A contact form on your website | **New form → Endpoint**. Copy the POST URL into your existing HTML. |
| A brief or screenshot | **Build with AI**. Preview the generated fields and edit them in Studio. |
| A blank page | **New form**. Start with one of [17 hosted templates](docs/templates.md). |
| A form that works for another client | Import its reusable template into a separate project. |

[Full deployment guide](docs/deploy.md) · [Check setup](docs/setup-center.md) · [Optional Cloudflare features](docs/cloudflare-options.md)

## Connect your first website

Replace the example URL with the endpoint from **Share**. A native HTML form works without a JavaScript SDK.

```html
<form action="https://forms.example.org/f/YOUR_PUBLIC_ID" method="post">
  <label>Your email <input name="email" type="email" required></label>
  <label>Message <textarea name="message" required></textarea></label>
  <button type="submit">Send message</button>
</form>
```

Using React, a static site generator or an AI website builder? [See integration examples, allowed origins and retry handling](docs/usage.md). Open **Share → Published field keys** on a published form with declared fields. Copy the fields as JSON and give your site builder the public endpoint and field definitions. Keep dashboard credentials private.

## Describe your form

Try this in **Forms → Build with AI**.

> Create a workshop signup. Ask for a name, email and a choice of morning or evening. Make dietary preferences optional. Label the button “Reserve my seat” and confirm the booking request was received.

![Formnyx AI builder with a workshop prompt, optional image upload and Generate preview button](docs/ai-builder.png)

Choose **Granite 4.0 H Micro** (the low-cost default) or **Mistral Small 3.1** for text. Attach a reference to switch to **Llama Vision**. Choose **Generate preview** and try the controls. Go back to revise your prompt or open the draft in Studio. Reopening the same preview in the dialog uses no extra AI requests. Check the labels, choices and required fields. **You decide when to publish.**

Standard production builds add Workers AI with five draft requests per installation per UTC day by default. Generating sends your prompt and any reference image to Cloudflare. Remove personal information first. Using a reference image requires accepting the vision model terms. [Configure limits or disable AI](docs/cloudflare-options.md#build-a-form-with-ai). Manual editing and templates work without AI.

## What happens after someone clicks Send?

- **Triage together.** Assign an inquiry, tag it, add private notes or route it with rules. Invite teammates to individual projects.
- **Get the right email.** Verify your mailbox, edit the subject and choose all answers, selected fields or a summary. Preview the message before saving.
- **Keep a way back.** Compare form versions, recover deleted responses, export CSV or JSON and [rehearse recovery](OPERATIONS.md).

## Formnyx or a managed form backend?

Pick Formnyx when you want the endpoint, dashboard and response database in your own account. If you prefer a provider to operate the service, compare [Formspree](https://help.formspree.io/articles/account-management/account-limits), [Web3Forms](https://web3forms.com/pricing) and [Formspark](https://formspark.io/pricing). [Compare allowances and see the migration steps](docs/compare.md).

## Run locally

For a quick demo, open [site/index.html](site/index.html) in a browser after cloning. Its sample submission stays on your device.

For the full app, use Node.js 24, npm and Git. Python 3.12+ is optional for offline tools.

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
| [src](src) | React and Astryx dashboard, form studio and team inbox |
| [worker](worker) | Hono routes, D1 operations, email alerts and queue consumers |
| [shared](shared) | Form validation, rules and provider definitions |
| [migrations](migrations) | Ordered D1 schema changes |
| [public](public) | Hosted form client and static security headers |
| [site](site) | Standalone project site and public screenshots |
| [tools](tools) | Optional Python mirror and recovery utilities |
| [tests](tests) · [scripts](scripts) | Browser tests, provider simulations and local setup |

## Guides and support

[Operations and backups](OPERATIONS.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

Found a setup problem? [Open an issue](https://github.com/formnyx/formnyx/issues) with a fictional example. Keep personal data and credentials private.

If Formnyx helps your team, star the repository to find it again or [share the project](docs/discovery.md#share-copy) with someone building a form. [Download the social preview](site/assets/social.png).

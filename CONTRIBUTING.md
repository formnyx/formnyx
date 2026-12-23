# Contributing to Formnyx

Use Node.js 24 and the [local setup](README.md#run-locally). Work from a branch and use fictional records. Never commit credentials, local databases, exported responses or production bindings.

Before opening a change, run [the verification steps](docs/usage.md#verify). Keep migration files append-only. Test a fresh database and a compatible upgrade when the schema changes. Include a regression test and describe any release implications. Use [private reporting](SECURITY.md) for security issues.

The static project page lives in `site/`. It has no analytics, runtime account access or submission backend. Run `npm run test:site` to check the local interactive sample. Refresh the social preview with `node tests/site.mjs --cover` after visual changes. The [site publishing guide](docs/deploy.md#public-project-site) explains how to build for a specific domain.

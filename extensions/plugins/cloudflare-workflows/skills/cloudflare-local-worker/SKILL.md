---
name: cloudflare-local-worker
description: Build and test a Cloudflare Worker locally, review Wrangler configuration and bindings, and avoid production resources.
---

# Cloudflare local Worker workflow

1. Inspect the selected workspace's Wrangler configuration (TOML or JSON/JSONC), package manifest, lockfile, Worker entry point, tests, environment names and resource binding types. Note compatibility date and runtime assumptions; do not change them just to silence errors.
2. Find a pinned project-local Wrangler installation and project scripts. If tooling is absent, explain prerequisites and obtain explicit approval before downloading packages.
3. Use the local workerd development runtime and synthetic data only. Inspect configuration and scripts before running them; do not use remote mode, remote bindings, deployment commands or production environment identifiers. Skip unexplained remote dependencies rather than contacting them. Prefer the project's test script and local fixtures.
4. Verify request handlers, routing, errors, and relevant binding behavior using local tests. Use a local development server only if needed and stop only the process owned by this task. Confirm test URLs are loopback.
5. Report local results and differences between emulated and production behavior. A successful local test does not prove the remote Worker is deployed.

Official reference: [Workers local development](https://developers.cloudflare.com/workers/local-development/), [Wrangler commands](https://developers.cloudflare.com/workers/wrangler/commands/).

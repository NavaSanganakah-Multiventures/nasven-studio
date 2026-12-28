---
name: cloudflare-deployment-review
description: Review Cloudflare environments, deployment plan and resource usage without deploying or changing account settings.
---

# Cloudflare deployment review

- Match the exact account, project, Worker, environment and release commit stated by the user. Review Wrangler environments and bindings for resource selection differences, especially D1, R2, KV, Queues and Durable Objects. Review local migration files but do not run them against remote resources.
- Run review-safe local build and tests using installed tool versions. A Wrangler dry-run bundle is optional only after verifying that the pinned version and project scripts do not perform remote operations or invoke unapproved code.
- Provide proposed changes, binding prerequisites, resource and spend implications, and a rollback plan. Do not assume a free quota or claim a successful deployment based on a dry run.
- Never include API token values or secrets in commands, patches, logs, chat, or fixtures. Keep secrets in provider-approved configuration. Do not create tokens, update domains, change permissions, create resources or deploy without explicit user authorization identifying the account, target and effect.
- Official Cloudflare MCP is separate; review remote transport and authorization compatibility first. This workflow bundle does not install, authenticate or start MCP, or provide a cloud connection. Do not route around client limitations.

Official reference: [Wrangler Workers commands](https://developers.cloudflare.com/workers/wrangler/commands/workers/), [Cloudflare MCP servers](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/).

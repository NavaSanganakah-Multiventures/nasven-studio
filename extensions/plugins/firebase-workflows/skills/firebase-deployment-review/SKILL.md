---
name: firebase-deployment-review
description: Prepare and review Firebase Hosting, App Hosting, Functions or rules deployments without deploying, changing billing, or reading secret values.
---

# Firebase deployment review

A deployment review is not authorization to change cloud resources.

- Inspect `firebase.json`, project aliases, App Hosting configuration, environment variable names, and the repository's deployment workflow. Distinguish Hosting, App Hosting and Functions; do not substitute one for another.
- Identify the exact intended project, service, region, build/commit and deployment target. Flag ambiguity. Verify local tests and build outputs; use synthetic emulator tests where available.
- Review configuration diffs, expected effects, rollback plan, and possible charges. Keep actual keys and service-account credentials out of chat, tool arguments, patches and logs. Prefer managed credential configuration documented by the provider.
- Output a reviewable plan and verification checklist. Before any live operation obtain explicit approval for the named project, resources, command/effect and expense risk, even when workspace permission mode is Full Auto. Do not proceed on implicit approval, create projects or keys, enable services, change quota/billing, or deploy automatically.
- The official Firebase MCP server can be configured separately by the user; it inherits Firebase CLI authorization and can access cloud resources. This bundle does not configure, start, or authenticate it. If the user asks for that setup, review the official guide and client compatibility first.

Official reference: [Firebase CLI deployments](https://firebase.google.com/docs/cli), [Deploy targets](https://firebase.google.com/docs/cli/targets), [Firebase MCP server](https://firebase.google.com/docs/ai-assistance/mcp-server).

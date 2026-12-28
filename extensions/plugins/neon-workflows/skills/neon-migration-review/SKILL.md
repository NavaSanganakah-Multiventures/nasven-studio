---
name: neon-migration-review
description: Prepare a reviewable PostgreSQL migration and rollback plan before any authorized Neon schema change.
---

# Neon migration review

- Identify the existing migration tool, migration order and intended schema and database branch. Review the local diff for backwards-compatible rollout, application compatibility, locking, data preservation and recovery strategy.
- Validate against a disposable local schema with synthetic fixtures using the repository's existing tools; require explicit confirmation before starting any cloud tests. Do not execute remote SQL, apply migration commands to an unverified database, or query real user records.
- Record forward and rollback risks, limitations of rollback for data transforms, required backup or recovery preparation, and a verification checklist. Present exact affected tables and proposed change, not secret values.
- Request approval for any named Neon project/branch operation and potential cost before connecting or changing it, regardless of Full Auto mode. Do not provision, reset or delete a branch, role, database or credential automatically.
- Neon provides an official MCP server and additional client setup guidance. This bundle does not configure or authenticate MCP and cannot claim compatible OAuth support; review the documentation and choose a supported least-privilege setup only on explicit request.

Official reference: [Neon branching](https://neon.com/docs/introduction/branching), [Neon MCP overview](https://neon.com/docs/ai/neon-mcp-server), [Other MCP clients](https://neon.com/docs/ai/connect-mcp-clients-to-neon).

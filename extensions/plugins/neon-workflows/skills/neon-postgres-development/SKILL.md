---
name: neon-postgres-development
description: Review a Neon PostgreSQL app connection and schema; test with local synthetic data rather than a live database.
---

# Neon PostgreSQL development

1. Read project dependency metadata, ORM/database configuration, local schema/migration files and example environment variable **names**. Never read, print, copy or transmit a real `DATABASE_URL`, password or API key.
2. Determine the application runtime, driver, pooling requirements and migration tool from the repository. Neon offers direct and pooled connection options; select based on the actual driver's documented requirements rather than guessing. Keep runtime credentials separate from migration credentials, using the least privileged role needed.
3. Prefer a disposable local PostgreSQL database with synthetic fixtures, a repository-defined test container already available locally, or mocks if the database/runtime is unavailable. Verify tests against the intended schema and transaction behavior. If a test script may connect remotely, do not run it until the target has been verified to be local.
4. If Neon-specific behavior cannot be verified locally, document the limitation and the exact proposed separately authorized development-branch test. A Neon development branch may contain inherited parent data and can incur usage charges; never create, access or copy it without approval.
5. Report detected stack, local test results and needed configuration names only. Do not claim live service connectivity.

Official reference: [Connect from an application](https://neon.com/docs/connect/connect-from-any-app), [Neon branching](https://neon.com/docs/introduction/branching).

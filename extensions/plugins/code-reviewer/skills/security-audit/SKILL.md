---
name: security-audit
description: Perform a thorough security audit checking input validation, injection risks, secret exposure, auth checks, and path traversal.
---

# Security Audit Workflow

1. Check for **hardcoded secrets** or API keys committed in source code.
2. Verify **path resolution** prevents directory traversal outside allowed roots.
3. Validate **all external inputs** (HTTP bodies, query strings, CLI arguments, file names).
4. Inspect **command execution** calls for shell injection risks.
5. Check **HTML rendering** for XSS vectors (sanitize markdown/HTML before inserting).
6. Summarize findings with severity (`High`, `Medium`, `Low`), exact file path, and fix suggestion.

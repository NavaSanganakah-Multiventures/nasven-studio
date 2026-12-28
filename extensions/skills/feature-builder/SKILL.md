---
name: feature-builder
description: Build complete production features step-by-step: inspect codebase, plan minimal changes, implement cleanly, write tests, verify diff, and report results.
---

# Feature Builder Workflow

Follow this disciplined engineering loop for every new feature:

1. **Discover first**: Call `list_dir`, `find_files`, or `search_files` to understand existing structure and conventions. Never guess file paths or APIs.
2. **Inspect symbols**: Use `get_file_outline` and `read_file` to read only the exact files you need.
3. **Plan steps**: Call `update_steps` with 3-6 clear steps before making multi-file edits.
4. **Make minimal, surgical edits**: Prefer `replace_in_file` or `multi_replace_in_file` over overwriting whole files. Keep changes focused on the request.
5. **Verify**: Run tests/build via `run_command` and inspect `get_diff` to confirm clean code with zero unintended changes.
6. **Summarize**: Explain exact files changed, verification performed, and any follow-up steps.

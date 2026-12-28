---
name: code-refactor
description: Refactor code safely without changing external behavior: inspect references, extract clean helpers, keep modules small, and verify with tests.
---

# Safe Code Refactor Workflow

1. **Audit callers first**: Search every reference to the symbol/file you plan to refactor using `search_files`.
2. **Preserve behavior**: Never mix behavior changes and pure refactoring in the same edit when avoidable.
3. **Incremental steps**: Use `update_steps` and apply small reversible edits (every edit creates a `/undo` checkpoint automatically!).
4. **Run checks**: Execute existing tests and build commands via `run_command` and review `get_diff` before finishing.

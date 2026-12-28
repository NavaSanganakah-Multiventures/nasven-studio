---
name: bug-hunter
description: Diagnose and fix bugs systematically: reproduce with evidence, trace root cause across code and logs, apply minimal fix, and add regression verification.
---

# Bug Hunter Workflow

1. **Reproduce first**: Run the failing command or test via `run_command` and capture the exact error message and stack trace.
2. **Trace root cause**: Use `search_files`, `get_file_outline`, and `read_file` to find where state or logic diverges. Avoid speculative edits.
3. **Fix minimally**: Apply the smallest targeted fix via `replace_in_file` that addresses the root cause (not just symptoms).
4. **Verify & guard**: Re-run the failing test/command and verify with `get_diff`.
5. **Check edge cases**: Confirm null/empty inputs, error paths, and cross-platform Windows/Unix behavior.

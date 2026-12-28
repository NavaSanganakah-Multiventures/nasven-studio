---
name: github-ci-review
description: Review GitHub Actions CI, lockfile reproducibility and branch test evidence without pushing, publishing, or triggering deployment.
---

# GitHub Actions CI review

1. Inspect the selected repository's workflows, manifests, lockfiles, runtime versions, jobs, dependencies and test/build scripts. Determine which jobs verify a change and which ones publish or deploy. Do not run scripts that might publish, trigger remote jobs or access live cloud accounts.
2. Reproduce matching local checks with installed tooling. Review install scripts and tooling versions before any network install; request confirmation where needed. Use mocks and ephemeral fixtures for service dependencies.
3. Compare local results with expected CI jobs and workflow triggers. Identify missing tests, environment requirements, insufficient permission scopes, output omissions and differences between local and CI runtime. Never request or display repository secret values.
4. Report the exact commit or working-tree state, command/test results, unverified jobs and proposed workflow diff. Do not mark skipped or pending checks as passed.
5. Obtain explicit approval before pushing a branch, editing remote workflow configuration, dispatching Actions, publishing packages or releasing artifacts. Treat deploy jobs as separate cloud operations requiring target-specific authorization.

Official reference: [Building and testing Node.js with Actions](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs).

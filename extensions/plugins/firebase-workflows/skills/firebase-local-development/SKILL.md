---
name: firebase-local-development
description: Review Firebase app, authentication, Firestore and hosting configuration; validate local emulators before using a cloud project.
---

# Firebase local development

Operate only inside the selected workspace. This workflow is guidance, not a connected Firebase account.

1. Inspect the repository's package manifest, lockfile, `firebase.json`, `.firebaserc`, SDK initialization, emulator wiring and rules. Identify the exact SDK, app, and configured services. Inspect variable names and examples, not credential values. Do not create a Firebase project simply because a config is missing.
2. Determine whether Firebase CLI is already installed as a project dependency or trusted local executable. Prefer the pinned tool and documented project scripts; do not download or install code, sign in, or access an external account without explicit permission.
3. Use an isolated **demo project ID** (prefix `demo-`) and local synthetic fixtures. Check that client/server SDKs point to their matching local emulators. Verify the relevant services are configured; a missing emulator must not silently point at production. Start the local suite only after reviewing the intended command and dependencies. First-use binaries may need a separately approved download.
4. Run the repository's local build, tests and appropriate emulator tests. For auth and data access, test intended permitted operations and denied access in local fixtures. Never use real users or production records as test data.
5. Report the project configuration, emulator/test results, missing prerequisites and whether deployment readiness is known. Do not invent a deployed URL or connectivity status.

Official reference: [Firebase CLI](https://firebase.google.com/docs/cli), [Local Emulator Suite](https://firebase.google.com/docs/emulator-suite/install_and_configure), [Cloud Firestore emulator](https://firebase.google.com/docs/emulator-suite/connect_firestore).

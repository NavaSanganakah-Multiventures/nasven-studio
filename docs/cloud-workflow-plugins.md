# Cloud workflow plugins

Nasven Studio includes four built-in, **skills-only** plugin bundles:

| Plugin | Skills |
| --- | --- |
| Firebase | `firebase-local-development`, `firebase-deployment-review` |
| Cloudflare | `cloudflare-local-worker`, `cloudflare-deployment-review` |
| Neon PostgreSQL | `neon-postgres-development`, `neon-migration-review` |
| GitHub Actions | `github-ci-review` |

Choose the intended project in the workspace selector. Open **Plugins & Extensions** to see the bundles and toggle them; open **Skills** to read or run an individual workflow (or mention `@skill-name` in chat). The built-in agent loads the actual skill instructions on demand. For a review without edits use Plan or Review mode.

These are Nasven-authored guides informed by official documentation, not vendor-provided authenticated connectors. They have no executable hooks, MCP configuration, or embedded credentials. Installing Studio or enabling a bundle neither signs in nor connects to a remote account, installs a third-party CLI, makes a paid call, creates cloud resources, or deploys anything. A workflow inspects local files and proposes project-appropriate actions; use already installed, trusted tooling and synthetic local test data. Third-party downloads, account connections, resources and live operations need explicit, target-specific authorization. Full Auto workspace mode is not cloud deployment authorization; keep actual credentials out of prompts, tool arguments, files to commit and logs.

## Optional vendor tools

If you need live vendor tool access, configure a separate connection only after reviewing its official guide and confirming that the client supports the transport and authorization method. Firebase's official MCP server runs with Firebase CLI authorization; Cloudflare and Neon offer remote MCP with provider authentication. Studio's current generic MCP client is not a complete OAuth/Streamable HTTP client, so these bundles do not preconfigure connections or promise live compatibility. Do not put bearer tokens into untrusted tools/configuration or import an executable plugin without reviewing it.

- [Firebase official MCP](https://firebase.google.com/docs/ai-assistance/mcp-server) and [emulator suite](https://firebase.google.com/docs/emulator-suite/install_and_configure)
- [Cloudflare official MCP](https://developers.cloudflare.com/agents/model-context-protocol/cloudflare/servers-for-cloudflare/) and [Workers local development](https://developers.cloudflare.com/workers/local-development/)
- [Neon official MCP](https://neon.com/docs/ai/neon-mcp-server) and [branching](https://neon.com/docs/introduction/branching)
- [GitHub Actions CI guide](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)

# Coding workbench

Start a new conversation and choose Plan, Implement, Fix or Review. The card switches modes and fills a draft for review. Check the active mode before sending. Use the activity panel to follow steps, review file changes and approve requested operations. Keep permission mode on Ask.

## Plugin tools

The built-in agent receives tools from enabled plugins. Open the plugin tool count in the composer and select a tool to add it to a prompt. Try these requests individually in Local Demo without credentials.

- `Use plugin_project_map` groups the first 500 workspace entries by directory and extension.
- `Use plugin_impact_scan: render` lists line numbers for a literal substring. This is bounded text search, not a dependency graph.
- `Use plugin_test_map` finds test files and configuration by common naming patterns.
- `Use plugin_change_report` returns Git status and unstaged diff size.
- `Use plugin_runtime_info` reports the Node runtime and platform.

The demo runs one named tool per turn. For autonomous tool selection and edits choose a tool-capable model in Settings. External CLI agents maintain separate tool registries.

In Plugins, choose New Plugin, select multiple read-only tools and optionally bundle a skill and rule. Shared tools appear once and remain available while any enabled plugin provides them. The default coding-workbench bundle includes all five. Disable it when curating a smaller selection. A plugin manifest can declare `"tools": ["project_map", "test_map"]`.

For new operations outside the catalog, add a trusted stdio MCP server to the plugin folder's mcp_config.json under mcpServers. Configure command and args for the machine running Studio. Connect in MCP Servers and inspect advertised tools. See extensions/mcp_config.json and extensions/mcp/system-info-mcp.mjs. Only run reviewed extensions. MCP processes run with the service account's access.

## Private cloud host

Use one isolated machine per trusted user. With Node 22 or 24, run the following in the repository.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
AGENT_STUDIO_DATA_DIR=/workspace/nasven-private PORT=4110 npm run start:cloud
```

The server binds loopback. Open it in a browser on the same machine or use authenticated SSH local forwarding to port 4110. Verify /api/health returns ok and the workspace shows Private cloud. Select your project folder on that machine. The initial workspace is a sample. Keep the data directory on persistent private storage outside the source checkout. Without the override it defaults to ~/.nasven-cloud.

This runs one Studio instance on an existing host. It does not provision workers, provide tenant isolation, or authenticate public requests. Keep it off the public internet. A restart preserves saved settings and conversations on disk, but interrupts active tasks.

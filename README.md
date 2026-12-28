# Nasven Studio (by NavaSanganakah Multiventures)

A self-hosted, fully rebrandable AI coding agent workspace inspired by modular agent platforms — built with **Node.js, Express, Electron, React, Vite, and Vanilla CSS**.

Works on **Windows 10/11**, **macOS**, and **Linux** — both as a **Desktop App (`.exe`)** and as a **Local Web App (`http://localhost:4100`)**.

---

## Features (v1.6.0)

- **Focused Workspace**: workspace overview, conversation navigation and search, with accessibility improvements.
- **Agent Turn Reliability**: incomplete turns are reported explicitly and Activity steps settle consistently.
- **Updated Desktop Runtime**: Electron and desktop packaging dependencies updated.

- **Vedic Science UI/UX**: Cosmic-indigo void + saffron/yantra-gold identity (subtle mandala dot-grid backdrop, serif display headings, Devanagari accent) with warm-ivory Light mode and a deeper Vedic theme — switchable in **Settings & Brand**, fully white-label via CSS tokens. Includes a **Command Palette (`Ctrl+K`)**, VS Code-style **Status Bar**, live **Activity Timeline**, **Mission Control** progress, onboarding checklist, and keyboard shortcuts (`Ctrl+B/J/N`, `?` help).
- **Pre-Approval Diff Preview**: In Ask permission mode, write/delete tools now show the *exact* unified diff before you approve — no more blind approvals.
- **Smarter Context**: `@file/path.js` attaches a workspace file excerpt to the prompt, `@skill` invokes skills, and subagents receive real file excerpts (not just filenames).
- **Hardened Agent Bridge**: ACP permission routing fixed (server requests no longer swallowed as responses), headless external agents (Gemini/Kilo CLI) refuse read-only Plan/Review turns instead of silently writing, Kilo `--auto` only in Full-Auto mode, MCP tool dispatch handles underscores in server/tool names, manual quick-editor saves now create `/undo` checkpoints, and Windows background-task stop kills the whole process tree.
- **Antigravity-Grade Coding Toolset**: `list_dir`, `find_files`, `search_files`, `get_file_outline` (JS/TS/Python/Go/Rust symbols), `read_file`, `write_file`, `replace_in_file`, `multi_replace_in_file`, `delete_file`, `get_diff`, `run_command`, `manage_task`, `list_skills`, `lookup_skill`, `update_steps`, `create_artifact`, and `spawn_subagent`.
- **Gemini 2.5 / 3 / 4 Native Tool Compatibility**: Full verbatim `thoughtSignature` preservation and parallel `functionResponse` grouping (fixes HTTP 400 `missing thought_signature` errors).
- **Live Unified Diffs & Built-in Quick Editor**: Colored `+`/`-` diffs appear inline in chat tool cards and the **Files** tab; click any file in the workspace tree to view and edit it live!
- **Persistent Shell & Background Processes**: `cd`-tracking workspace shell with `↑/↓` command history, plus a **Tasks** manager to start, inspect live logs, and stop long-running dev servers/watchers.
- **Built-in Coding Mastery Skills**: Ships with `feature-builder`, `bug-hunter`, `code-refactor`, `security-audit`, `modern-ui-craft`, and `commit-conventions` — invoke via `@skill-name` in chat or click **Run** in **Skills**.
- **Auto Repo Stack Context**: Automatically detects Node/React/Vite/Electron/Python/Go/Rust, npm scripts, and Git branch/status into the agent prompt.
- **10+ LLM Provider & Gateway Presets**: **Google Gemini API**, **Kilo AI Gateway** (`https://ai-gateway.kilo.ai/api/v1`), **OpenCode**, **OpenRouter**, **Groq**, **OpenAI**, **Anthropic Claude**, **Ollama**, **LM Studio**, Custom OpenAI-compatible, and **Local Demo Mode**.
- **External Agents Hub (ACP / CLI Bridge)**: Connect **OpenCode CLI**, **Gemini CLI**, **Cline CLI**, and **Kilo Code CLI** with `readOnly` & `permissionMode` enforcement.
- **White-Label Branding, Checkpoints `/undo`, Universal Extension Installer & Security Hardening**: Loopback-only (`127.0.0.1`), strict CORS, Electron single-instance lock, symlink/path-traversal guards, and automated `npm test` CI suite.

---

## Run on Windows (Local PC)

### Option 1 — Download Ready `.exe` Installer (Recommended)
The **Build Desktop App (Windows)** GitHub Actions workflow automatically runs tests and builds both:
- `Nasven Studio-1.6.0-x64-Setup.exe` (Windows Installer)
- `Nasven Studio-1.6.0-x64-Portable.exe` (No-install Portable App)

Download from **[Releases](https://github.com/NavaSanganakah-Multiventures/nasven-studio/releases)** or **Actions → latest workflow run → Artifacts → `windows-desktop-app`**.

### Option 2 — One-Click Run from Source (Windows)
1. Install **Node.js 22 LTS** from https://nodejs.org/
2. Clone this repo:
   ```cmd
   git clone https://github.com/NavaSanganakah-Multiventures/nasven-studio.git
   cd nasven-studio
   ```
3. Double-click **`start-windows.bat`** (automatically runs `npm install`, builds the UI, and opens the Desktop App!).

### Option 3 — Build Your Own Windows `.exe` Locally
1. Rename `"productName"` and `"appId"` inside `package.json` under `"build"` (and replace `build/icon.png` with your own 512×512 logo).
2. Double-click **`build-windows-exe.bat`** (or run `npm run dist:win`).
3. Grab your `.exe` installer from the `release\` folder!

### Option 4 — Run as Local Web App (Any OS)
```bash
npm install
npm run build
npm start
```
Open `http://localhost:4100`.

For frontend hot reload during development:
```bash
npm run dev:full
```

---

## White-Label Rebranding Guide

1. **In-App Live Branding**: Open **Settings & Brand** → edit App Name, Short Name, Logo Monogram, Tagline, Accent Color, Theme, and Config Folder Name (`.mybrand`).
2. **Windows `.exe` Installer Name & Icon**:
   - Edit `build.productName` and `build.appId` in `package.json`.
   - Replace `build/icon.png` (512×512 PNG) with your custom logo.
   - Re-run `npm run dist:win` (or push a new tag `v1.0.1` to GitHub).

## Automatic model routing (built-in agent)

In **Settings & Brand**, configure and save your primary provider and any fallback providers with their own credentials. Enable **Automatic model fallback** and enter the ordered list of provider:model pairs (up to five). Only configured routes are tried; HTTP 404, 408, 429 and selected transient server failures can move to the next route. The exact failed route, HTTP status, safe reason, known provider code and available numeric retry delay are visible in Activity. Auth, billing, invalid requests and cancellation stop. A successful fallback stays active for the remainder of the turn, without replaying completed tools. External CLI agents are not automatically restarted or switched. The selected provider/model appears in chat and fallback events appear in Activity.

Cloudflare AI Gateway is available as its own preset. Use the authenticated gateway URL `https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/compat`, its token and your configured model ID, e.g. `dynamic/my-route`. Set provider keys and budgets in Cloudflare first; Studio does not assume the route is free. See [Cloudflare dynamic routes](https://developers.cloudflare.com/ai-gateway/features/routing/dynamic-routing/usage/). Gateway test validates configuration locally only; verify live inference separately.

## Multiple workspaces

The sidebar lists saved workspace folders. Browse to an existing project, or enter a folder path and choose Open / create. Each workspace has its own conversation list; switching roots requires the current agent turn to finish or stop first. Older conversations without workspace metadata are attached to the previously selected folder on the first switch, preserving history. Checkpoint restore is restricted to files in the original recorded workspace; unbound legacy checkpoints are retained but cannot be automatically restored.

For an existing Git clone, select the clone's root directory rather than attempting to change to it from the sample workspace. Use a separate cd command for subfolders inside the selected root.

## Continuing incomplete tasks

If a built-in agent reaches its bounded turn limit, has unfinished checklist items, or returns no final answer, the latest resumable incomplete message offers **Continue task**. It is an explicit user action, preserves the recorded checklist and results, and runs one new turn under the existing step and permission settings. Repeated deterministic directory failures stop early with actionable guidance instead of wasting remaining model calls. A workspace mismatch is not resumable in the wrong project: select the intended folder using the workspace controls and start a conversation there. Studio does not automatically change workspace boundaries or replay completed tools; continuation passes the existing results to the model and instructs it not to redo completed work.

## Security Notes

- API keys are stored only inside `config/settings.json` (on Desktop: inside `%APPDATA%\<AppName>\workspace-data\config\settings.json`) and are never sent raw to the renderer.
- `config/settings.json`, `data/`, and `release/` are excluded via `.gitignore`.

## Agent workbench and mobile preview

- Choose Plan, Implement, Fix or Review to draft a task. Use the plugin tool picker to add a tool. See [coding workflows and private cloud setup](docs/coding-workbench.md).
- In the desktop app, the **Agent** menu opens the command palette, coding workspace, plugins, skills, MCP and model settings. Run `npm ci`, then `npm run desktop`. With a graphical display, `npm run build && npm run test:desktop` checks a complete demo turn in a disposable Electron profile.
- [Voice controls](docs/voice-workflow.md) support Hindi and English where browser speech services are available.
- [Android embedded preview](android/README.md) packages Termux inside Nasven Studio. The separate [Termux installer](docs/termux.md) is also available for browser use.

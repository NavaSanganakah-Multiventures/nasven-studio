# Nasven Studio (by NavaSanganakah Multiventures)

A self-hosted, fully rebrandable AI coding agent workspace inspired by modular agent platforms — built with **Node.js, Express, Electron, React, Vite, and Vanilla CSS**.

Works on **Windows 10/11**, **macOS**, and **Linux** — both as a **Desktop App (`.exe`)** and as a **Local Web App (`http://localhost:4100`)**.

---

## Features

- **White-Label Branding (`config/brand.json` & live UI editor)**: Rename the app, change logo monogram, tagline, accent color, dark/light theme, custom config folder name (default `.nasven`), and agent persona live.
- **Modular Plugin System (`plugin.json`)**: Bundle skills, rules, hooks, and MCP server configs together; toggle or create plugins directly from the UI.
- **Progressive Skills (`SKILL.md`)**: Only names & descriptions load into context until the agent calls `lookup_skill`.
- **Rules & Lifecycle Hooks (`AGENTS.md`, `rules/*.md`, `hooks.json`)**: Always-on & model-decision rules, plus cross-platform Node/shell lifecycle hooks (`on_user_message`, `pre_tool_use`, `post_tool_use`) with live event log.
- **Real MCP Client (`mcp_config.json`)**: Live stdio and HTTP JSON-RPC 2.0 client (includes built-in `system-info` stdio MCP server for instant testing).
- **Subagents, Artifacts & Interactive Approvals**: Delegate tasks to specialist subagents, preview HTML/Markdown artifacts live, inspect workspace files/diffs, run workspace shell commands, and Approve/Reject writes & commands in Ask Mode.
- **Multi-Provider LLM Engine**: **Local Demo Mode** (zero API key needed), **Google Gemini**, **OpenAI** (+ compatible Groq/OpenRouter/vLLM), **Anthropic Claude**, and **Ollama**.
- **Native Desktop Integration (Electron)**: Embedded local backend, native `File → Choose Workspace Folder…` (`Ctrl+O`) dialog, `Browse…` button in Settings, and automatic writable `userData` persistence on Windows.

---

## Run on Windows (Local PC)

### Option 1 — Download Ready `.exe` Installer (Recommended)
The **Build Desktop App (Windows)** GitHub Actions workflow automatically builds both:
- `Nasven Studio-1.0.0-x64-Setup.exe` (Windows Installer)
- `Nasven Studio-1.0.0-x64-Portable.exe` (No-install Portable App)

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

## Security Notes

- API keys are stored only inside `config/settings.json` (on Desktop: inside `%APPDATA%\<AppName>\workspace-data\config\settings.json`) and are never sent raw to the renderer.
- `config/settings.json`, `data/`, and `release/` are excluded via `.gitignore`.

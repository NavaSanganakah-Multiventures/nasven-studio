# Nasven Studio (by NavaSanganakah Multiventures)

A self-hosted, fully rebrandable AI coding agent workspace inspired by modular agent platforms — built with **Node.js, Express, Electron, React, Vite, and Vanilla CSS**.

Works on **Windows 10/11**, **macOS**, and **Linux** — both as a **Desktop App (`.exe`)** and as a **Local Web App (`http://localhost:4100`)**.

---

## Features (v1.2.0)

- **White-Label Branding (`config/brand.json` & live UI editor)**: Rename the app, change logo monogram, tagline, accent color, dark/light theme, custom config folder name (default `.nasven`), and agent persona live.
- **10+ LLM Provider & Gateway Presets**: **Google Gemini API**, **Kilo AI Gateway** (`https://ai-gateway.kilo.ai/api/v1`), **OpenCode**, **OpenRouter**, **Groq**, **OpenAI**, **Anthropic Claude**, **Ollama**, **LM Studio**, Custom OpenAI-compatible, and **Local Demo Mode** — with live **Test & Fetch Models** and 120s request timeouts.
- **External Agents Hub (ACP / CLI Bridge)**: Auto-detects and connects **OpenCode CLI** (`opencode acp`), **Gemini CLI** (`stream-json`), **Cline CLI** (`--acp`), and **Kilo Code CLI** as your primary chat engine or subagent delegate, enforcing `readOnly` and `permissionMode`!
- **Active `@skill` Invocation & Plugin Runner**: Type `@` in chat to autocomplete & load any installed `SKILL.md` on demand, or click **Run** on any skill card. Plugin cards highlight bundled executable hooks and MCP servers.
- **Universal Plugin & Extension Installer**: Install `plugin.json`, **Gemini CLI** (`gemini-extension.json`), or shared **`SKILL.md`** bundles directly from a **GitHub URL (ZIP — no git needed on Windows)** or a local folder (with symlink & path-traversal protection), plus 1-click **Import Local MCPs**.
- **Cross-Tool Discovery**: Automatically shares skills & rules from `.nasven/`, `.agents/`, `.opencode/`, `.gemini/`, `.kilocode/`, and `.clinerules` (toggleable in **Agents** tab).
- **Agent Modes (`Code`, `Plan`, `Debug`, `Review`, `Ask`)** & **File Checkpoints / `/undo`**.
- **Production Security & Automated Tests**: Loopback-only (`127.0.0.1`) binding, strict localhost CORS, HTTP security headers (`nosniff`, `DENY`, `no-referrer`), Electron single-instance lock, and built-in `npm test` suite executed on every CI run.

---

## Run on Windows (Local PC)

### Option 1 — Download Ready `.exe` Installer (Recommended)
The **Build Desktop App (Windows)** GitHub Actions workflow automatically runs tests and builds both:
- `Nasven Studio-1.2.0-x64-Setup.exe` (Windows Installer)
- `Nasven Studio-1.2.0-x64-Portable.exe` (No-install Portable App)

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

# Android • Nasven Studio in Termux

Download Nasven-Studio-Termux.sh to the phone's Download directory. In an up-to-date Termux run `termux-setup-storage` once and grant file access. Then run

```bash
bash ~/storage/downloads/Nasven-Studio-Termux.sh
```

The installer installs missing Node.js, Git, gzip and tar through Termux packages. Internet access is required for missing packages. It includes the built web UI, pure JavaScript runtime dependencies, backend, source, sample, extensions, tests and docs. Desktop Electron binaries are excluded. No root is required.

Open Chrome at http://127.0.0.1:4100 if it doesn't open automatically. The initial workspace is the sample. Open a trusted project under your Termux home for real work. Select a provider in Settings for cloud coding. Demo can run `Use plugin_project_map` offline. Cloud AI requires a network connection and provider configuration. Speech depends on Chrome, permissions and available speech services. No offline model is bundled.

Stop with Ctrl+C. Restart with `bash ~/.nasven-studio/start`. If another app already uses port 4100, use `PORT=4110 bash ~/.nasven-studio/start`. Keep Termux running while working. Android may suspend background apps. Keep the service private and approvals enabled.

The current release is under ~/.nasven-studio/current. Settings, extensions, sample workspace and history live under ~/.nasven-studio/state. Reinstalling keeps state and previous releases. Back up before clearing Termux data. Keep projects outside releases. Desktop-specific external agents and MCP servers require Android-compatible executables installed separately.

Maintainers can build the self-extracting package from the development checkout with `bash scripts/termux/package.sh` after installing development dependencies.

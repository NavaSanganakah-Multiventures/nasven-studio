# Voice tasks in Nasven Studio

Use a speech-enabled browser on localhost or HTTPS. Select the agent, mode and permissions before starting. Keep approvals on for changes you want to review. Choose Hindi or Indian English and press **Speak**. Allow microphone access. Review the transcript, then send. **Cancel listening** discards the current recording.

**Auto-send** submits one utterance after a pause if the draft is empty. It also turns on **Speak reports**. Start each new turn with Speak. A recognition mistake can trigger a task, so use draft mode for sensitive actions. Approvals still require the usual controls. Stop audio only silences playback. Stop cancels the agent run.

With the built-in agent, choose a skill to prefix the request with its exact mention. The agent can look up enabled skills and use connected MCP tools. Enabled plugin rules and hooks follow normal chat settings. External CLI agents handle their own capabilities. Select a model supporting tool use for live work.

Reports read the last assistant reply for the current turn, skipping fenced code and limiting long replies to a 650-character excerpt. Ask for a short final report in your preferred language. Speech language selects recognition and playback, without translating the reply. Replay is available for the latest report in the active session.

Browser speech services may send audio or text off-device. Browser, installed voices and permissions determine support. Use text when unavailable. This is turn-based speech, with no always-on microphone.

## Engineering review

Automated inventory covered 94 working files before this document, including parser checks on 53 JavaScript-family files and 13 JSON files. Vite built the UI and Node ran 52 tests. Focused review followed the composer through App, streamChat, server agent dispatch, skill discovery, tool lookup and turn completion. No line-by-line review of every file was performed.

- The external-agent branch in server/agent.js returns before the built-in skill prompt. The voice skill picker is therefore limited to the built-in agent.
- src/lib/api.js catches both JSON decoding and event handler failures together. A failed handler can discard a report silently. Separate parsing and delivery errors in a follow-up.
- src/App.jsx uses a shared running flag across turns. Recheck delayed stop responses before supporting concurrent agent sessions.
- Browser testing simulated recognition, synthesis and a completed chat stream. Real microphone, external providers, Electron speech support and live plugin execution still need device or integration checks.

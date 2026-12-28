# Voice tasks in Nasven Studio

Use a speech-enabled browser on localhost or HTTPS. Select the agent, mode and permissions before starting. Keep approvals on for changes you want to review. Choose Hindi or Indian English and press **Speak**. Allow microphone access. Review the transcript, then send. **Cancel listening** discards the current recording.

**Auto-send** submits one utterance after a pause if the draft is empty. It also turns on **Speak reports**. Start each new turn with Speak. A recognition mistake can trigger a task, so use draft mode for sensitive actions. Approvals still require the usual controls. Stop audio only silences playback. Stop cancels the agent run.

With the built-in agent, choose a skill to prefix the request with its exact mention. The agent can look up enabled skills and use connected MCP tools. Enabled plugin rules and hooks follow normal chat settings. External CLI agents handle their own capabilities. Select a model supporting tool use for live work.

Reports read the last assistant reply for the current turn, skipping fenced code and limiting long replies to a 650-character excerpt. Ask for a short final report in your preferred language. Speech language selects recognition and playback, without translating the reply. Replay is available for the latest report in the active session.

Browser speech services may send audio or text off-device. Browser, installed voices and permissions determine support. Use text when unavailable. This is turn-based speech, with no always-on microphone.

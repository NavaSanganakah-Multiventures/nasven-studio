import crypto from 'node:crypto';
import { runExternalAgentTurn, stopExternalAgent } from './acpClient.js';
import { discoverAll, runLifecycleHooks } from './customizations.js';
import { callLLM } from './llm.js';
import { canFallback, createRoutingState, ProviderHttpError } from './routing.js';
import { getAllConnectedMcpTools } from './mcpClient.js';
import { getMode } from './modes.js';
import { formatRepoContextForPrompt } from './repoContext.js';
import {
  getBrand,
  getConversation,
  getWorkspaceConversation,
  getSettingsRaw,
  resolveWorkspaceDir,
  updateConversation,
} from './store.js';
import {
  APPROVAL_REQUIRED_TOOLS,
  executeTool,
  getAllAvailableTools,
  previewWriteDiff,
  readWorkspaceFileRaw,
} from './tools.js';

const activeRuns = new Map();
const pendingApprovals = new Map();
let settlingTurns = 0;
export function hasActiveAgentTurns() { return settlingTurns > 0; }

export function resolveApproval(approvalId, approved) {
  const entry = pendingApprovals.get(approvalId);
  if (!entry) return false;
  pendingApprovals.delete(approvalId);
  entry.resolve(Boolean(approved));
  return true;
}

export function stopRun(convId) {
  stopExternalAgent(convId);
  const controller = activeRuns.get(convId);
  if (!controller) return false;
  controller.abort();
  // Keep the controller registered while an in-flight tool settles.
  return true;
}

export function buildSystemPrompt() {
  const brand = getBrand();
  const settings = getSettingsRaw();
  const mode = getMode(settings.activeMode);
  const discovered = discoverAll();
  const wsDir = resolveWorkspaceDir();
  const mcpTools = getAllConnectedMcpTools();

  const persona = (brand.assistantPersona || 'You are {appName}, a helpful AI coding agent.').replaceAll(
    '{appName}',
    brand.appName
  );

  const activeSkills = discovered.skills.filter((s) => s.enabled);
  const alwaysOnRules = discovered.rules.filter((r) => r.trigger === 'always_on');
  const decisionRules = discovered.rules.filter((r) => r.trigger !== 'always_on');

  const sections = [
    persona,
    `## Coding Discipline\n- Inspect files with \`find_files\`, \`search_files\`, \`get_file_outline\`, and \`read_file\` before editing.\n- Prefer surgical \`replace_in_file\` / \`multi_replace_in_file\` edits over rewriting whole files.\n- Use \`update_steps\` for multi-step tasks and \`manage_task\` for long-running servers/watchers.\n- Verify changes with \`get_diff\` and test/build commands before summarizing.\n- Use \`list_skills\` and \`lookup_skill\` to load relevant \`SKILL.md\` workflows on demand.`,
    `## Active Mode: ${mode.name} (${mode.readOnly ? 'Read-Only' : 'Read/Write'})\n${mode.instructions}`,
    formatRepoContextForPrompt(),
    `## Environment\n- Brand Name: ${brand.appName}\n- Active Workspace: ${wsDir}\n- Custom Config Dir: ${brand.configDirName || '.nasven'}`,
  ];

  if (alwaysOnRules.length) {
    sections.push(
      `## Active Rules (Always On)\n` +
        alwaysOnRules.map((r) => `### Rule: ${r.name}${r.plugin ? ` (plugin: ${r.plugin})` : ''}\n${r.body}`).join('\n\n')
    );
  }

  if (decisionRules.length) {
    sections.push(
      `## Conditional Rules\n` +
        decisionRules.map((r) => `- **${r.name}** (${r.trigger}): ${r.description || 'Apply when relevant'}`).join('\n')
    );
  }

  if (activeSkills.length) {
    sections.push(
      `## Available Skills (Progressive Disclosure)\nOnly names and descriptions are loaded here. Call \`lookup_skill\` with the exact skill name to read its full instructions before executing a multi-step workflow.\n` +
        activeSkills
          .map((s) => `- **${s.name}**${s.plugin ? ` [plugin:${s.plugin}]` : ''}: ${s.description}`)
          .join('\n')
    );
  }

  if (mcpTools.length) {
    sections.push(
      `## Connected MCP Tools\n` + mcpTools.map((t) => `- \`${t.qualifiedName}\`: ${t.description}`).join('\n')
    );
  }

  return sections.join('\n\n');
}

function buildConversationMessagesForLLM(conv) {
  const out = [];
  for (const m of conv.messages || []) {
    if (m.role === 'user') {
      out.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      out.push({
        role: 'assistant',
        content: m.content || '',
        routeProvider: m.routeProvider || m.provider, routeModel: m.routeModel || m.model,
        ...(Array.isArray(m.geminiParts) ? { geminiParts: m.geminiParts } : {}),
        toolCalls: (m.toolCalls || []).map((tc) => ({
          id: tc.id,
          name: tc.name,
          args: tc.args || {},
          ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
          ...(tc.geminiId ? { geminiId: tc.geminiId } : {}),
        })),
      });
      for (const tc of m.toolCalls || []) {
        if (tc.result !== undefined) {
          out.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            routeProvider: m.routeProvider || m.provider, routeModel: m.routeModel || m.model,
            ...(tc.geminiId ? { geminiId: tc.geminiId } : {}),
            content: typeof tc.result === 'string' ? tc.result : JSON.stringify(tc.result),
          });
        }
      }
    }
  }
  return out;
}

function waitForApproval(approvalId, signal) {
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      pendingApprovals.delete(approvalId);
      resolve(false);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    pendingApprovals.set(approvalId, {
      resolve: (approved) => {
        signal?.removeEventListener('abort', onAbort);
        resolve(approved);
      },
    });
  });
}

export async function runAgentTurn(input) {
  if (!getWorkspaceConversation(input.convId)) throw new Error('Open the conversation in its own workspace before running the agent.');
  if (hasActiveAgentTurns()) throw new Error('Wait for the current agent turn to finish or stop.');
  settlingTurns++;
  try { return await runAgentTurnInternal(input); }
  finally {
    activeRuns.delete(input.convId);
    settlingTurns--;
  }
}

export function getContinuation(conversation, messageId) {
  const last = conversation?.messages?.at(-1);
  if (!messageId || last?.id !== messageId || last.role !== 'assistant' || last.statusNote !== true || last.continuation?.allowed !== true) return null;
  return last.continuation;
}

async function runAgentTurnInternal({ convId, userMessage, sendEvent, continuationId }) {
  const settings = getSettingsRaw();
  const mode = getMode(settings.activeMode);
  const conv = getConversation(convId);
  if (!conv) throw new Error('Conversation not found');
  const continuation = continuationId ? getContinuation(conv, continuationId) : null;
  if (continuationId && (!continuation || (settings.activeAgent || 'builtin') !== 'builtin')) {
    throw new Error('This incomplete turn is no longer available to continue with the built-in agent.');
  }

  const controller = new AbortController();
  activeRuns.set(convId, controller);

  const userMsgObj = {
    id: crypto.randomUUID(),
    role: 'user',
    content: userMessage,
    createdAt: new Date().toISOString(),
  };

  const newTitle =
    conv.messages.length === 0
      ? userMessage.slice(0, 48).trim() + (userMessage.length > 48 ? '…' : '')
      : conv.title;

  updateConversation(convId, (c) => ({
    ...c,
    title: newTitle,
    messages: [...(c.messages || []), userMsgObj],
  }));

  sendEvent('user_message', { message: userMsgObj, title: newTitle });

  await runLifecycleHooks('on_user_message', { convId, text: userMessage }, (evt) => {
    sendEvent('hook_event', evt);
  });

  // External Agent Bridge routing (OpenCode / Gemini CLI / Cline / Kilo Code)
  const activeAgent = settings.activeAgent || 'builtin';
  if (activeAgent !== 'builtin') {
    const assistantMsg = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: '',
      thinking: '',
      toolCalls: [],
      createdAt: new Date().toISOString(),
      provider: `agent:${activeAgent}`,
      model: activeAgent,
    };
    updateConversation(convId, (c) => ({ ...c, messages: [...c.messages, assistantMsg] }));
    sendEvent('assistant_message', { message: assistantMsg });

    try {
      const promptWithMode = mode.readOnly
        ? `[Mode: ${mode.name} — Read-Only, do not modify files]\n\n${userMessage}`
        : userMessage;

      const extRes = await runExternalAgentTurn({
        convId,
        agentId: activeAgent,
        prompt: promptWithMode,
        cwd: resolveWorkspaceDir(),
        readOnlyMode: Boolean(mode.readOnly),
        permissionMode: settings.permissionMode || 'ask',
        onText: (chunk) => {
          assistantMsg.content += chunk;
          sendEvent('assistant_delta', { messageId: assistantMsg.id, delta: chunk });
        },
        onThought: (chunk) => {
          assistantMsg.thinking += chunk;
          sendEvent('thinking', { messageId: assistantMsg.id, thinking: assistantMsg.thinking });
        },
        onToolEvent: (evt) => {
          const running = ['in_progress', 'pending', 'running'].includes(String(evt.status || '').toLowerCase());
          const tc = {
            id: evt.toolCallId || evt.id || crypto.randomUUID(),
            name: evt.title || evt.name || evt.toolName || 'external_tool',
            args: evt.rawInput || evt.args || evt.input || {},
            status: running ? 'running' : evt.status === 'failed' ? 'error' : 'done',
            result: evt.rawOutput || evt.output || evt.content || evt,
          };
          const idx = assistantMsg.toolCalls.findIndex((t) => t.id === tc.id);
          if (idx >= 0) assistantMsg.toolCalls[idx] = tc;
          else assistantMsg.toolCalls.push(tc);
          sendEvent(running ? 'tool_start' : 'tool_result', { messageId: assistantMsg.id, toolCall: tc });
        },
        signal: controller.signal,
      });

      const finalText = extRes.text || assistantMsg.content;
      updateConversation(convId, (c) => ({
        ...c,
        messages: c.messages.map((m) =>
          m.id === assistantMsg.id
            ? { ...m, content: finalText, thinking: assistantMsg.thinking, toolCalls: assistantMsg.toolCalls }
            : m
        ),
      }));
      sendEvent('done', { conversation: getConversation(convId) });
    } catch (err) {
      if (err.name === 'AbortError') {
        sendEvent('stopped', { reason: 'Cancelled by user' });
      } else {
        updateConversation(convId, (c) => ({
          ...c,
          messages: c.messages.map((m) =>
            m.id === assistantMsg.id
              ? { ...m, content: `⚠️ **External agent error (\`${activeAgent}\`):**\n\n${err.message}` }
              : m
          ),
        }));
        sendEvent('error', { message: err.message });
      }
    } finally {
      activeRuns.delete(convId);
    }
    return;
  }

  // Built-in Nasven Agent Loop
  const mentionMatches = Array.from(userMessage.matchAll(/@([a-z0-9_-]+)/gi)).map((m) => m[1].toLowerCase());
  const basePrompt = buildSystemPrompt();

  // @file references (e.g. @src/app.js) — inject capped excerpts directly into this turn's prompt (v1.4.0)
  const fileRefMatches = Array.from(userMessage.matchAll(/@([\w./-]+\.[a-z0-9]{1,10})\b/gi))
    .map((m) => m[1])
    .filter((p) => p.includes('/') || p.includes('.'));
  const fileExcerpts = [];
  for (const relPath of [...new Set(fileRefMatches)].slice(0, 3)) {
    try {
      const raw = readWorkspaceFileRaw(relPath);
      const lines = raw.content.split(/\r?\n/).slice(0, 200);
      fileExcerpts.push(`### @${relPath}\n\`\`\`\n${lines.join('\n')}\n\`\`\``);
    } catch {
      // Not a readable workspace file (maybe a skill name) — ignore silently
    }
  }

  const systemPrompt = [
    basePrompt,
    continuation ? '## Explicit task continuation\nResume the prior task using recorded evidence. Preserve completed checklist entries, update unresolved items, and do not repeat completed writes or commands. Keep the current turn limit and permission rules.' : '',
    mentionMatches.length
      ? `## User-Requested Skills This Turn\nThe user explicitly tagged: ${mentionMatches.map((m) => `\`${m}\``).join(', ')}. Call \`lookup_skill\` for any matching skill before responding.`
      : '',
    fileExcerpts.length ? `## User-Referenced Files This Turn (@file)\n${fileExcerpts.join('\n\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  const tools = getAllAvailableTools({
    includeSubagents: settings.enableSubagents !== false,
    readOnlyMode: Boolean(mode.readOnly),
  });
  const maxSteps = Math.max(1, Math.min(20, Number(settings.maxSteps) || 12));

  const updatedConv = getConversation(convId);
  const llmMessages = buildConversationMessagesForLLM(updatedConv);

  let stepsUsed = 0;
  let endReason = 'step_limit';
  // Only a checklist explicitly updated in this turn can determine its outcome.
  // Keep earlier conversation checklists intact for the user to reference.
  let turnChecklist = continuation && Array.isArray(continuation.checklist) ? continuation.checklist : null;
  let directoryFailures = 0;
  let outsideWorkspaceSeen = false;
  let directoryStop = null;
  try {
    const routingState = createRoutingState(settings);
    for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
      if (controller.signal.aborted) break;
      stepsUsed = stepIdx + 1;
      let stepFailed = false;
      sendEvent('status', { state: 'thinking', step: stepsUsed });
      if (controller.signal.aborted) break;

      const response = await callLLM({
        settings,
        systemPrompt,
        messages: llmMessages,
        tools,
        signal: controller.signal,
        routingState,
        onFallback: event => sendEvent('provider_fallback', event),
      });

      const assistantMsg = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: response.text || '',
        thinking: response.thinking || '',
        ...(Array.isArray(response.geminiParts) ? { geminiParts: response.geminiParts } : {}),
        toolCalls: [],
        createdAt: new Date().toISOString(),
        provider: response.route.actualProvider || response.route.provider,
        model: response.route.actualModel || response.route.model,
        routeProvider: response.route.provider,
        routeModel: response.route.model,
        mode: mode.id,
      };

      if (assistantMsg.thinking) {
        sendEvent('thinking', { messageId: assistantMsg.id, thinking: assistantMsg.thinking });
      }
      if (assistantMsg.content) {
        sendEvent('assistant_text', { messageId: assistantMsg.id, content: assistantMsg.content });
      }

      updateConversation(convId, (c) => ({
        ...c,
        messages: [...c.messages, assistantMsg],
      }));
      sendEvent('assistant_message', { message: assistantMsg });

      const toolCalls = response.toolCalls || [];
      if (toolCalls.length === 0) {
        if (controller.signal.aborted) break;
        const pending = (turnChecklist || []).some((entry) => entry.status !== 'done');
        endReason = pending ? 'pending_tasks' : assistantMsg.content.trim() ? 'response' : 'empty_response';
        sendEvent('step_finished', { step: stepsUsed, status: endReason === 'empty_response' ? 'incomplete' : 'done' });
        break;
      }

      llmMessages.push({
        role: 'assistant',
        content: assistantMsg.content,
        routeProvider: assistantMsg.routeProvider, routeModel: assistantMsg.routeModel,
        ...(Array.isArray(response.geminiParts) ? { geminiParts: response.geminiParts } : {}),
        toolCalls,
      });

      for (const tc of toolCalls) {
        if (controller.signal.aborted) break;

        const callRecord = {
          id: tc.id || crypto.randomUUID(),
          name: tc.name,
          args: tc.args || {},
          ...(tc.thoughtSignature ? { thoughtSignature: tc.thoughtSignature } : {}),
          ...(tc.geminiId ? { geminiId: tc.geminiId } : {}),
          status: 'running',
          startedAt: new Date().toISOString(),
        };

        const skipped = Boolean(directoryStop);
        if (!skipped) await runLifecycleHooks('pre_tool_use', { convId, tool: tc.name, args: tc.args }, (evt) => {
          sendEvent('hook_event', evt);
        });

        if (controller.signal.aborted) break;

        const needsApproval =
          !skipped && !mode.readOnly && settings.permissionMode === 'ask' && APPROVAL_REQUIRED_TOOLS.has(tc.name);

        let approved = true;
        if (needsApproval) {
          const approvalId = crypto.randomUUID();
          callRecord.status = 'awaiting_approval';
          callRecord.approvalId = approvalId;
          // Pre-approval diff preview — the user sees the exact change before approving (v1.4.0)
          const preview = previewWriteDiff(tc.name, tc.args || {});
          if (preview) callRecord.previewDiff = preview;
          sendEvent('tool_approval_required', {
            approvalId,
            messageId: assistantMsg.id,
            toolCall: callRecord,
          });
          approved = await waitForApproval(approvalId, controller.signal);
          if (controller.signal.aborted) approved = false;
        }

        if (skipped) {
          callRecord.status = 'error';
          callRecord.result = { ok: false, error: 'Not executed: repeated directory failure stopped this turn.' };
          callRecord.durationMs = 0;
        } else if (!approved) {
          callRecord.status = 'rejected';
          callRecord.result = { ok: false, error: 'Rejected by user.' };
          callRecord.durationMs = 0;
        } else {
          callRecord.status = 'running';
          sendEvent('tool_start', { messageId: assistantMsg.id, toolCall: callRecord });
          const t0 = Date.now();
          try {
            const result = await executeTool(tc.name, tc.args || {}, {
              convId,
              messageId: assistantMsg.id,
              readOnlyMode: Boolean(mode.readOnly),
              onSteps: (steps) => {
                turnChecklist = steps;
                updateConversation(convId, (c) => ({ ...c, steps }));
                sendEvent('steps_update', { steps });
              },
              onArtifact: (artifact) => {
                updateConversation(convId, (c) => ({
                  ...c,
                  artifacts: [artifact, ...(c.artifacts || [])],
                }));
                sendEvent('artifact_created', { artifact });
              },
              onCheckpoint: (checkpoint) => {
                sendEvent('checkpoint_created', { checkpoint });
              },
              onSubagent: (sub) => {
                updateConversation(convId, (c) => {
                  const list = [...(c.subagents || [])];
                  const idx = list.findIndex((x) => x.id === sub.id);
                  if (idx >= 0) list[idx] = sub;
                  else list.unshift(sub);
                  return { ...c, subagents: list };
                });
                sendEvent('subagent_update', { subagent: sub });
              },
              runSubagent: async (sub, files) => {
                // Delegate directly to external agent CLI (opencode/gemini/cline/kilo) if requested
                const targetAgent = tc.args?.agent;
                if (targetAgent && targetAgent !== 'builtin') {
                  try {
                    const ext = await runExternalAgentTurn({
                      convId: `${convId}-sub-${sub.id}`,
                      agentId: targetAgent,
                      prompt: sub.task,
                      cwd: resolveWorkspaceDir(),
                      signal: controller.signal,
                    });
                    return ext.text;
                  } catch (extErr) {
                    return `Could not delegate to ${targetAgent}: ${extErr.message}`;
                  }
                }
                if (settings.provider === 'demo') {
                  const preview = files.slice(0, 12).map((f) => f.path).join(', ');
                  return `Completed focused check for "${sub.task}". Scanned ${files.length} workspace items (${preview || 'none'}). Structure is clean and ready for modular extensions.`;
                }
                const withExcerpts = files.filter((f) => f.excerpt);
                const fileContext = withExcerpts.length
                  ? withExcerpts.map((f) => `--- ${f.path} (excerpt) ---\n${f.excerpt}`).join('\n\n')
                  : files.map((f) => `${f.type}: ${f.path}`).join('\n');
                const subRes = await callLLM({
                  settings,
                  systemPrompt: `You are a focused subagent acting as "${sub.role}". Answer concisely based on the provided workspace files.`,
                  messages: [
                    {
                      role: 'user',
                      content: `Task: ${sub.task}\n\nWorkspace files & excerpts:\n${fileContext}`,
                    },
                  ],
                  tools: [],
                  signal: controller.signal,
                  routingState,
                  onFallback: event => sendEvent('provider_fallback', event),
                });
                return subRes.text || 'Subagent completed task.';
              },
            });
            callRecord.status = result?.ok === false ? 'error' : 'done';
            callRecord.result = result;
            callRecord.durationMs = Date.now() - t0;
          } catch (err) {
            callRecord.status = 'error';
            callRecord.result = { ok: false, error: err.message };
            callRecord.durationMs = Date.now() - t0;
          }
        }

        updateConversation(convId, (c) => {
          const msgs = c.messages.map((m) => {
            if (m.id !== assistantMsg.id) return m;
            return { ...m, toolCalls: [...(m.toolCalls || []), callRecord] };
          });
          return { ...c, messages: msgs };
        });

        sendEvent('tool_result', { messageId: assistantMsg.id, toolCall: callRecord });
        if (callRecord.status !== 'done') stepFailed = true;
        // Stop repeated deterministic directory failures, rather than spending
        // all remaining model steps on the same invalid workspace/command.
        if (!skipped && tc.name === 'run_command' && callRecord.result?.ok === false) {
          const code = callRecord.result.errorCode;
          if (['WORKSPACE_OUTSIDE', 'DIRECTORY_COMMAND_INVALID', 'DIRECTORY_NOT_FOUND'].includes(code)) {
            directoryFailures++;
            if (code === 'WORKSPACE_OUTSIDE') outsideWorkspaceSeen = true;
            if (directoryFailures >= 2) directoryStop = outsideWorkspaceSeen ? 'WORKSPACE_OUTSIDE' : code;
          }
        }

        if (!skipped) await runLifecycleHooks(
          'post_tool_use',
          { convId, tool: tc.name, status: callRecord.status, durationMs: callRecord.durationMs },
          (evt) => sendEvent('hook_event', evt)
        );

        // Abort during approval/tool run must end the turn, not continue to the next LLM step (v1.4.0)
        if (controller.signal.aborted) break;

        llmMessages.push({
          role: 'tool',
          toolCallId: tc.id,
          name: tc.name,
          routeProvider: assistantMsg.routeProvider, routeModel: assistantMsg.routeModel,
          ...(tc.geminiId ? { geminiId: tc.geminiId } : {}),
          content: JSON.stringify(callRecord.result),
        });
      }
      if (controller.signal.aborted) break;
      sendEvent('step_finished', { step: stepsUsed, status: stepFailed ? 'error' : 'done' });
      if (directoryStop) {
        endReason = directoryStop === 'WORKSPACE_OUTSIDE' ? 'blocked_workspace' : 'repeated_directory_error';
        break;
      }
    }

    if (controller.signal.aborted) {
      sendEvent('stopped', { reason: 'Cancelled by user', conversation: getConversation(convId) });
    } else if (endReason === 'response') {
      sendEvent('done', { reason: endReason, conversation: getConversation(convId) });
    } else {
      const pending = (turnChecklist || []).filter((entry) => entry.status !== 'done');
      const reason = endReason === 'step_limit'
        ? `The turn reached its ${maxSteps}-step limit before a final response.`
        : endReason === 'pending_tasks' ? 'The task checklist still has unfinished items.'
        : endReason === 'blocked_workspace' ? 'Repeated attempts to enter another workspace were blocked. Open the intended project folder in the Workspace selector before running a new task there.'
        : endReason === 'repeated_directory_error' ? 'Repeated directory commands failed. Review the recorded error and correct the folder path or command before continuing.'
        : 'The model returned no final response.';
      const remaining = pending.length
        ? `\n\nRemaining checklist (${pending.length}):\n${pending.slice(0, 8).map((entry) => `- ${entry.title}`).join('\n')}`
        : '';
      const allowed = endReason !== 'blocked_workspace';
      const nextAction = allowed
        ? 'Review the recorded tool results and choose Continue task when ready. The next turn has its own bounded step budget.'
        : 'The conversation remains in this workspace. Start a conversation in the correct project folder to avoid editing unrelated files.';
      const message = {
        id: crypto.randomUUID(), role: 'assistant', content: `**Turn incomplete.** ${reason} Steps used: ${stepsUsed}.${remaining}\n\n${nextAction}`,
        toolCalls: [], createdAt: new Date().toISOString(), provider: settings.provider, model: settings.model, statusNote: true,
        continuation: { allowed, reason: endReason, checklist: Array.isArray(turnChecklist) ? structuredClone(turnChecklist) : null },
      };
      updateConversation(convId, (c) => ({ ...c, messages: [...c.messages, message] }));
      sendEvent('incomplete', { reason: endReason, message: reason, stepsUsed, conversation: getConversation(convId) });
    }
  } catch (err) {
    if (controller.signal.aborted || err.name === 'AbortError') {
      sendEvent('stopped', { reason: 'Cancelled by user', conversation: getConversation(convId) });
    } else {
      // The final unsuccessful request may follow successful tools. Preserve a
      // durable note and the turn checklist instead of losing it in a toast.
      // Retryable availability failures can be resumed only by an explicit user click.
      const providerError = err instanceof ProviderHttpError;
      const reason = providerError ? err.message : 'Agent turn failed before a final response.';
      const allowed = canFallback(err, controller.signal);
      const nextAction = allowed
        ? 'Check provider availability, quota and settings before choosing Continue task. No request is sent automatically.'
        : 'Check provider settings and the Activity log before starting another task.';
      const message = {
        id: crypto.randomUUID(), role: 'assistant', content: `**Turn incomplete.** ${reason} Steps used: ${stepsUsed}.\n\n${nextAction}`,
        toolCalls: [], createdAt: new Date().toISOString(), provider: settings.provider, model: settings.model, statusNote: true,
        continuation: { allowed, reason: 'provider_error', checklist: Array.isArray(turnChecklist) ? structuredClone(turnChecklist) : null },
      };
      updateConversation(convId, c => ({ ...c, messages: [...c.messages, message] }));
      sendEvent('error', { message: reason, conversation: getConversation(convId) });
    }
  } finally {
    if (activeRuns.get(convId) === controller) activeRuns.delete(convId);
  }
}

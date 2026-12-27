import crypto from 'node:crypto';
import { discoverAll, runLifecycleHooks } from './customizations.js';
import { callLLM } from './llm.js';
import { getAllConnectedMcpTools } from './mcpClient.js';
import {
  getBrand,
  getConversation,
  getSettingsRaw,
  resolveWorkspaceDir,
  updateConversation,
} from './store.js';
import { APPROVAL_REQUIRED_TOOLS, executeTool, getAllAvailableTools } from './tools.js';

// Active runs for aborting
const activeRuns = new Map();
// Pending user approvals keyed by approvalId
const pendingApprovals = new Map();

export function resolveApproval(approvalId, approved) {
  const entry = pendingApprovals.get(approvalId);
  if (!entry) return false;
  pendingApprovals.delete(approvalId);
  entry.resolve(Boolean(approved));
  return true;
}

export function stopRun(convId) {
  const controller = activeRuns.get(convId);
  if (!controller) return false;
  controller.abort();
  activeRuns.delete(convId);
  return true;
}

export function buildSystemPrompt() {
  const brand = getBrand();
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
    `## Environment\n- Brand Name: ${brand.appName}\n- Active Workspace: ${wsDir}\n- Custom Config Dir: ${brand.configDirName || '.myagent'}`,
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
        toolCalls: (m.toolCalls || []).map((tc) => ({
          id: tc.id,
          name: tc.name,
          args: tc.args || {},
        })),
      });
      for (const tc of m.toolCalls || []) {
        if (tc.result !== undefined) {
          out.push({
            role: 'tool',
            toolCallId: tc.id,
            name: tc.name,
            content: typeof tc.result === 'string' ? tc.result : JSON.stringify(tc.result),
          });
        }
      }
    }
  }
  return out;
}

function waitForApproval(approvalId, signal) {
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

export async function runAgentTurn({ convId, userMessage, sendEvent }) {
  const settings = getSettingsRaw();
  const conv = getConversation(convId);
  if (!conv) throw new Error('Conversation not found');

  // Abort any prior run on the same conversation
  stopRun(convId);
  const controller = new AbortController();
  activeRuns.set(convId, controller);

  // Append user message
  const userMsgObj = {
    id: crypto.randomUUID(),
    role: 'user',
    content: userMessage,
    createdAt: new Date().toISOString(),
  };

  // Auto-title first message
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

  // Run on_user_message hooks
  await runLifecycleHooks('on_user_message', { convId, text: userMessage }, (evt) => {
    sendEvent('hook_event', evt);
  });

  const systemPrompt = buildSystemPrompt();
  const tools = getAllAvailableTools({ includeSubagents: settings.enableSubagents !== false });
  const maxSteps = Math.max(1, Math.min(20, Number(settings.maxSteps) || 12));

  // Working LLM message history
  const updatedConv = getConversation(convId);
  const llmMessages = buildConversationMessagesForLLM(updatedConv);

  try {
    for (let stepIdx = 0; stepIdx < maxSteps; stepIdx++) {
      if (controller.signal.aborted) {
        sendEvent('stopped', { reason: 'Cancelled by user' });
        break;
      }

      sendEvent('status', { state: 'thinking', step: stepIdx + 1 });

      const response = await callLLM({
        settings,
        systemPrompt,
        messages: llmMessages,
        tools,
        signal: controller.signal,
      });

      const assistantMsg = {
        id: crypto.randomUUID(),
        role: 'assistant',
        content: response.text || '',
        thinking: response.thinking || '',
        toolCalls: [],
        createdAt: new Date().toISOString(),
        provider: settings.provider,
        model: settings.model,
      };

      if (assistantMsg.thinking) {
        sendEvent('thinking', { messageId: assistantMsg.id, thinking: assistantMsg.thinking });
      }
      if (assistantMsg.content) {
        sendEvent('assistant_text', { messageId: assistantMsg.id, content: assistantMsg.content });
      }

      // Persist assistant shell message before running tools
      updateConversation(convId, (c) => ({
        ...c,
        messages: [...c.messages, assistantMsg],
      }));
      sendEvent('assistant_message', { message: assistantMsg });

      const toolCalls = response.toolCalls || [];
      if (toolCalls.length === 0) {
        break;
      }

      // Record assistant turn for next LLM call
      llmMessages.push({
        role: 'assistant',
        content: assistantMsg.content,
        toolCalls,
      });

      for (const tc of toolCalls) {
        if (controller.signal.aborted) break;

        const callRecord = {
          id: tc.id || crypto.randomUUID(),
          name: tc.name,
          args: tc.args || {},
          status: 'running',
          startedAt: new Date().toISOString(),
        };

        // Pre-tool hook
        await runLifecycleHooks('pre_tool_use', { convId, tool: tc.name, args: tc.args }, (evt) => {
          sendEvent('hook_event', evt);
        });

        // Permission check
        const needsApproval =
          settings.permissionMode === 'ask' && APPROVAL_REQUIRED_TOOLS.has(tc.name);

        let approved = true;
        if (needsApproval) {
          const approvalId = crypto.randomUUID();
          callRecord.status = 'awaiting_approval';
          callRecord.approvalId = approvalId;
          sendEvent('tool_approval_required', {
            approvalId,
            messageId: assistantMsg.id,
            toolCall: callRecord,
          });
          approved = await waitForApproval(approvalId, controller.signal);
        }

        if (!approved) {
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
              onSteps: (steps) => {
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
                if (settings.provider === 'demo') {
                  const preview = files.slice(0, 12).map((f) => f.path).join(', ');
                  return `Completed focused check for "${sub.task}". Scanned ${files.length} workspace items (${preview || 'none'}). Structure is clean and ready for modular extensions.`;
                }
                const subRes = await callLLM({
                  settings,
                  systemPrompt: `You are a focused subagent acting as "${sub.role}". Answer concisely based on the provided workspace files.`,
                  messages: [
                    {
                      role: 'user',
                      content: `Task: ${sub.task}\n\nWorkspace files:\n${files.map((f) => `${f.type}: ${f.path}`).join('\n')}`,
                    },
                  ],
                  tools: [],
                  signal: controller.signal,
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

        // Persist tool result inside assistant message
        updateConversation(convId, (c) => {
          const msgs = c.messages.map((m) => {
            if (m.id !== assistantMsg.id) return m;
            return { ...m, toolCalls: [...(m.toolCalls || []), callRecord] };
          });
          return { ...c, messages: msgs };
        });

        sendEvent('tool_result', { messageId: assistantMsg.id, toolCall: callRecord });

        // Post-tool hook
        await runLifecycleHooks(
          'post_tool_use',
          { convId, tool: tc.name, status: callRecord.status, durationMs: callRecord.durationMs },
          (evt) => sendEvent('hook_event', evt)
        );

        llmMessages.push({
          role: 'tool',
          toolCallId: tc.id,
          name: tc.name,
          content: JSON.stringify(callRecord.result),
        });
      }
    }

    sendEvent('done', { conversation: getConversation(convId) });
  } catch (err) {
    if (err.name === 'AbortError') {
      sendEvent('stopped', { reason: 'Cancelled by user' });
    } else {
      sendEvent('error', { message: err.message || 'Agent turn failed' });
    }
  } finally {
    activeRuns.delete(convId);
  }
}

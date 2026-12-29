import { pluginReport } from './pluginTools.js';
import { discoverAll } from './customizations.js';
import { getAllConnectedMcpTools } from './mcpClient.js';
import {
  getProviderPreset,
  resolveProviderApiKey,
  resolveProviderBaseUrl,
  validateCloudflareBaseUrl,
} from './providers.js';
import { createRoutingState, providerHttpError, runWithFallback } from './routing.js';

/**
 * Multi-provider LLM adapter using native fetch (zero external SDK lock-in).
 * Supports Gemini, Kilo AI Gateway, OpenCode, OpenRouter, Groq, OpenAI, Anthropic, Ollama, LM Studio, Custom & Demo.
 * Returns normalized response: { text, thinking, toolCalls: [{ id, name, args }], usage }
 */
export async function callLLM({ settings, systemPrompt, messages, tools, signal, routingState, onFallback }) {
  return runWithFallback({
    state: routingState || createRoutingState(settings),
    signal,
    onFallback,
    attempt: route => callProvider({ settings: { ...settings, ...route }, systemPrompt, messages, tools, signal }),
  });
}

async function callProvider({ settings, systemPrompt, messages, tools, signal }) {
  const provider = settings.provider || 'demo';
  const preset = getProviderPreset(provider);

  if (preset.protocol === 'gemini') {
    return callGemini({ settings, systemPrompt, messages, tools, signal });
  }
  if (preset.protocol === 'openai') {
    return callOpenAI({ settings, systemPrompt, messages, tools, signal, providerId: provider });
  }
  if (preset.protocol === 'anthropic') {
    return callAnthropic({ settings, systemPrompt, messages, tools, signal });
  }
  if (preset.protocol === 'ollama') {
    return callOllama({ settings, systemPrompt, messages, tools, signal });
  }
  return callDemoAgent({ messages, tools });
}

function toJsonSchemaProps(schema) {
  if (!schema || typeof schema !== 'object') return { type: 'object', properties: {} };
  return schema;
}

// Gemini's function parameters accept a smaller schema than plugin/MCP JSON Schema.
// Drop validation keywords such as minLength and additionalProperties that can
// make an otherwise valid generateContent request fail with HTTP 400.
export function toGeminiSchema(schema, depth = 0) {
  if (!schema || typeof schema !== 'object' || depth > 8) return { type: 'string' };
  const rawType = Array.isArray(schema.type) ? schema.type.find(t => t !== 'null') : schema.type;
  const type = ['string', 'number', 'integer', 'boolean', 'array', 'object'].includes(rawType)
    ? rawType : schema.properties ? 'object' : schema.items ? 'array' : 'string';
  const result = { type };
  if (typeof schema.description === 'string') result.description = schema.description;
  if (Array.isArray(schema.enum) && schema.enum.length && schema.enum.every(v => typeof v === 'string')) {
    result.enum = schema.enum;
  }
  if (type === 'array') result.items = toGeminiSchema(schema.items || { type: 'string' }, depth + 1);
  if (type === 'object') {
    result.properties = Object.fromEntries(Object.entries(schema.properties || {})
      .filter(([name, value]) => name && value && typeof value === 'object')
      .map(([name, value]) => [name, toGeminiSchema(value, depth + 1)]));
    const required = (Array.isArray(schema.required) ? schema.required : [])
      .filter(name => Object.hasOwn(result.properties, name));
    if (required.length) result.required = required;
  }
  return result;
}

function combineSignal(userSignal, timeoutMs = 120000) {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!userSignal) return timeout;
  return typeof AbortSignal.any === 'function' ? AbortSignal.any([userSignal, timeout]) : userSignal;
}

/* -------------------- GOOGLE GEMINI -------------------- */
export function buildGeminiContents(messages) {
  const contents = [];

  for (const m of messages) {
    if (m.role === 'user') {
      contents.push({ role: 'user', parts: [{ text: m.content }] });
    } else if (m.role === 'assistant') {
      // Verbatim replay preserves exact Gemini thoughtSignature, thought parts, and parallel functionCall order
      if (Array.isArray(m.geminiParts) && m.geminiParts.length > 0) {
        contents.push({ role: 'model', parts: m.geminiParts });
        continue;
      }

      const parts = [];
      if (m.content) parts.push({ text: m.content });
      const calls = m.toolCalls || [];
      calls.forEach((tc, idx) => {
        const fc = { name: tc.name, args: tc.args || {} };
        if (tc.geminiId) fc.id = tc.geminiId;
        const part = { functionCall: fc };
        if (tc.thoughtSignature) {
          part.thoughtSignature = tc.thoughtSignature;
        } else if (idx === 0) {
          // Official Gemini fallback for legacy/cross-model history lacking a thought_signature
          part.thoughtSignature = 'skip_thought_signature_validator';
        }
        parts.push(part);
      });
      if (parts.length) contents.push({ role: 'model', parts });
    } else if (m.role === 'tool') {
      let responseObj;
      try {
        const parsed = typeof m.content === 'string' ? JSON.parse(m.content) : m.content;
        responseObj = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? parsed
          : { result: parsed };
      } catch {
        responseObj = { result: m.content };
      }
      const fr = { name: m.name, response: responseObj };
      if (m.geminiId) fr.id = m.geminiId;
      const frPart = { functionResponse: fr };

      // Gemini requires parallel functionResponse parts grouped inside a single user turn
      const prev = contents[contents.length - 1];
      if (prev && prev.role === 'user' && prev.parts.every((p) => p.functionResponse)) {
        prev.parts.push(frPart);
      } else {
        contents.push({ role: 'user', parts: [frPart] });
      }
    }
  }

  return contents;
}

async function callGemini({ settings, systemPrompt, messages, tools, signal }) {
  const apiKey = resolveProviderApiKey(settings, 'gemini');
  if (!apiKey) throw new Error('Gemini API key missing. Add it in Settings & Brand.');
  const base = resolveProviderBaseUrl(settings, 'gemini');
  const model = settings.model || 'gemini-2.5-flash';
  const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const contents = buildGeminiContents(messages.map(message => {
    if (!message.routeProvider || (message.routeProvider === 'gemini' && message.routeModel === model)) return message;
    const { geminiParts, geminiId, ...plain } = message;
    if (plain.toolCalls) plain.toolCalls = plain.toolCalls.map(({ thoughtSignature, geminiId, ...call }) => call);
    return plain;
  }));

  const functionDeclarations = tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters: toGeminiSchema(t.parameters),
  }));

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    tools: functionDeclarations.length ? [{ functionDeclarations }] : undefined,
    generationConfig: {
      temperature: Number(settings.temperature ?? 0.2),
    },
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: combineSignal(signal),
  });

  if (!res.ok) {
    throw await providerHttpError('Gemini', res);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  let text = '';
  let thinking = '';
  const toolCalls = [];

  for (const p of parts) {
    if (p.thought && p.text) {
      thinking += p.text;
    } else if (p.text) {
      text += p.text;
    } else if (p.functionCall) {
      const sig = p.thoughtSignature || p.thought_signature;
      toolCalls.push({
        id: p.functionCall.id || `call_${Date.now()}_${toolCalls.length}`,
        geminiId: p.functionCall.id || undefined,
        name: p.functionCall.name,
        args: p.functionCall.args || {},
        ...(sig ? { thoughtSignature: sig } : {}),
      });
    }
  }

  return { text, thinking, toolCalls, geminiParts: parts };
}

/* -------------------- OPENAI & COMPATIBLE (KILO, OPENCODE, OPENROUTER, GROQ, LM STUDIO, CUSTOM) -------------------- */
async function callOpenAI({ settings, systemPrompt, messages, tools, signal, providerId = 'openai' }) {
  const preset = getProviderPreset(providerId);
  const apiKey = resolveProviderApiKey(settings, providerId);
  if (preset.requiresKey && !apiKey) {
    throw new Error(`${preset.label} API key missing. Add it in Settings & Brand.`);
  }
  const base = providerId === 'cloudflare'
    ? validateCloudflareBaseUrl(resolveProviderBaseUrl(settings, providerId))
    : resolveProviderBaseUrl(settings, providerId);
  if (!base) {
    throw new Error(`${preset.label} Base URL is required. Configure it in Settings & Brand.`);
  }
  const model = settings.model || preset.defaultModel;
  if (!model) throw new Error(`${preset.label} model ID is required.`);

  const oaiMessages = [{ role: 'system', content: systemPrompt }];
  for (const m of messages) {
    if (m.role === 'user') {
      oaiMessages.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      oaiMessages.push({
        role: 'assistant',
        content: m.content || null,
        tool_calls: (m.toolCalls || []).length
          ? m.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: { name: tc.name, arguments: JSON.stringify(tc.args || {}) },
            }))
          : undefined,
      });
    } else if (m.role === 'tool') {
      oaiMessages.push({
        role: 'tool',
        tool_call_id: m.toolCallId,
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      });
    }
  }

  const body = {
    model,
    messages: oaiMessages,
    temperature: Number(settings.temperature ?? 0.2),
    tools: tools.length
      ? tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: toJsonSchemaProps(t.parameters),
          },
        }))
      : undefined,
  };

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) {
    // Cloudflare's native fetch example explicitly uses this authenticated gateway header.
    if (providerId === 'cloudflare') headers['cf-aig-authorization'] = `Bearer ${apiKey}`;
    else headers.Authorization = `Bearer ${apiKey}`;
  }
  if (providerId === 'openrouter') {
    headers['HTTP-Referer'] = 'https://github.com/NavaSanganakah-Multiventures/nasven-studio';
    headers['X-Title'] = 'Nasven Studio';
  }

  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers,
    ...(providerId === 'cloudflare' ? { redirect: 'error' } : {}),
    body: JSON.stringify(body),
    signal: combineSignal(signal),
  });

  if (!res.ok) {
    throw await providerHttpError(preset.label, res);
  }

  const data = await res.json();
  const msg = data.choices?.[0]?.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc) => {
    let args = {};
    try {
      args = JSON.parse(tc.function?.arguments || '{}');
    } catch {
      args = {};
    }
    return {
      id: tc.id || `call_${Date.now()}`,
      name: tc.function?.name,
      args,
    };
  });

  return {
    text: msg.content || '',
    thinking: msg.reasoning_content || '',
    toolCalls,
    ...(providerId === 'cloudflare' ? { route: {
      actualProvider: res.headers.get('cf-aig-provider') || null,
      actualModel: res.headers.get('cf-aig-model') || data.model || null,
    } } : {}),
  };
}

/* -------------------- ANTHROPIC CLAUDE -------------------- */
async function callAnthropic({ settings, systemPrompt, messages, tools, signal }) {
  const apiKey = settings.apiKeys?.anthropic || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('Anthropic API key missing. Add it in Settings & Brand.');
  const model = settings.model || 'claude-3-7-sonnet-latest';

  const antMessages = [];
  for (const m of messages) {
    if (m.role === 'user') {
      antMessages.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant') {
      const blocks = [];
      if (m.content) blocks.push({ type: 'text', text: m.content });
      for (const tc of m.toolCalls || []) {
        blocks.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.args || {} });
      }
      if (blocks.length) antMessages.push({ role: 'assistant', content: blocks });
    } else if (m.role === 'tool') {
      const block = {
        type: 'tool_result',
        tool_use_id: m.toolCallId,
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      };
      const prev = antMessages[antMessages.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        prev.content.push(block);
      } else {
        antMessages.push({ role: 'user', content: [block] });
      }
    }
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      system: systemPrompt,
      messages: antMessages,
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        input_schema: toJsonSchemaProps(t.parameters),
      })),
    }),
    signal: combineSignal(signal),
  });

  if (!res.ok) {
    throw await providerHttpError('Anthropic', res);
  }

  const data = await res.json();
  let text = '';
  let thinking = '';
  const toolCalls = [];
  for (const block of data.content || []) {
    if (block.type === 'text') text += block.text;
    else if (block.type === 'thinking') thinking += block.thinking;
    else if (block.type === 'tool_use') {
      toolCalls.push({ id: block.id, name: block.name, args: block.input || {} });
    }
  }
  return { text, thinking, toolCalls };
}

/* -------------------- OLLAMA (LOCAL) -------------------- */
async function callOllama({ settings, systemPrompt, messages, tools, signal }) {
  const base = (settings.ollamaUrl || 'http://localhost:11434').replace(/\/+$/, '');
  const model = settings.model || 'llama3.1';

  const olMessages = [{ role: 'system', content: systemPrompt }];
  for (const m of messages) {
    if (m.role === 'user' || m.role === 'assistant') {
      olMessages.push({ role: m.role, content: m.content || '' });
    } else if (m.role === 'tool') {
      olMessages.push({
        role: 'tool',
        content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
      });
    }
  }

  const res = await fetch(`${base}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      messages: olMessages,
      tools: tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: toJsonSchemaProps(t.parameters),
        },
      })),
    }),
    signal: combineSignal(signal),
  });

  if (!res.ok) {
    throw await providerHttpError('Ollama', res);
  }

  const data = await res.json();
  const msg = data.message || {};
  const toolCalls = (msg.tool_calls || []).map((tc, i) => ({
    id: `ol_${Date.now()}_${i}`,
    name: tc.function?.name,
    args: tc.function?.arguments || {},
  }));
  return { text: msg.content || '', thinking: '', toolCalls };
}

/* -------------------- BUILT-IN LOCAL DEMO AGENT -------------------- */
function callDemoAgent({ messages, tools = [] }) {
  // Find latest user message and how many tool turns happened after it
  let lastUserIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'user') {
      lastUserIdx = i;
      break;
    }
  }
  const userText = (messages[lastUserIdx]?.content || '').trim();
  const lower = userText.toLowerCase();
  const toolsAfter = messages.slice(lastUserIdx + 1).filter((m) => m.role === 'tool');
  const step = toolsAfter.length;

  const discovered = discoverAll();
  const mcpTools = getAllConnectedMcpTools();

  const command = userText.match(/^use\s+(plugin_[a-z_]+)(?:\s*:\s*(.+))?$/i);
  const requested = command?.[1].toLowerCase();
  if (requested) {
    if (!tools.some(t => t.name === requested)) return { text: 'This plugin tool is unavailable. Check Plugins.', toolCalls: [] };
    const query = requested === 'plugin_impact_scan' ? command[2]?.trim() : undefined;
    if (requested === 'plugin_impact_scan' && !query) {
      return { text: 'Specify a search term, for example plugin_impact_scan: render', toolCalls: [] };
    }
    if (!step) return { text: '', toolCalls: [{ id: 'demo_' + requested, name: requested, args: query ? { query } : {} }] };
    const result = toolsAfter.find(t => t.name === requested);
    if (!result) return { text: 'No result received.', toolCalls: [] };
    const summary = pluginReport(requested, JSON.parse(result.content));
    return { text: summary + '\n\n```json\n' + result.content + '\n```', toolCalls: [] };
  }

  // Case 0: Explicit @skill-name invocation (progressive disclosure!)
  const mentionMatch = userText.match(/@([a-z0-9_-]+)/i);
  if (mentionMatch) {
    const targetSkill = discovered.skills.find(
      (s) => s.enabled && s.name.toLowerCase() === mentionMatch[1].toLowerCase()
    );
    if (targetSkill) {
      if (step === 0) {
        return {
          thinking: `User explicitly invoked skill "@${targetSkill.name}". Calling lookup_skill to load its full SKILL.md instructions.`,
          text: '',
          toolCalls: [
            {
              id: `demo_mention_${Date.now()}`,
              name: 'lookup_skill',
              args: { skill_name: targetSkill.name },
            },
          ],
        };
      }
      const loaded = JSON.parse(toolsAfter[0]?.content || '{}');
      return {
        thinking: `Loaded SKILL.md for ${targetSkill.name}.`,
        text: `### Activated Skill: \`${targetSkill.name}\`${targetSkill.plugin ? ` _(plugin: ${targetSkill.plugin})_` : ''}\n\n${loaded.instructions || targetSkill.body}\n\n> Ready to follow this workflow! Ask me to run this against any file in your workspace.`,
        toolCalls: [],
      };
    }
  }

  // Case 0b: File outline / diff / find_files demo
  if (/\b(outline|symbols|functions)\b/i.test(lower)) {
    if (step === 0) {
      return {
        thinking: 'Extracting code outline symbols from src/app.js using get_file_outline.',
        text: '',
        toolCalls: [{ id: 'demo_outline_1', name: 'get_file_outline', args: { path: 'src/app.js' } }],
      };
    }
    const res = JSON.parse(toolsAfter[0]?.content || '{}');
    const syms = (res.symbols || []).map((s) => `- line \`${s.line}\` **${s.kind}** \`${s.name}\``).join('\n');
    return {
      thinking: 'Outline extracted.',
      text: `### Outline for \`${res.path || 'src/app.js'}\`\n\n${syms || '_No symbols found_'}`,
      toolCalls: [],
    };
  }
  if (/\b(diff|changes|status)\b/i.test(lower) && !/\b(mcp|system|time)\b/i.test(lower)) {
    if (step === 0) {
      return {
        thinking: 'Checking workspace git status and diff via get_diff.',
        text: '',
        toolCalls: [{ id: 'demo_diff_1', name: 'get_diff', args: {} }],
      };
    }
    const res = JSON.parse(toolsAfter[0]?.content || '{}');
    return {
      thinking: 'Reporting workspace diff.',
      text: res.diff
        ? `### Workspace Diff\n\`\`\`diff\n${res.diff.slice(0, 2000)}\n\`\`\``
        : `Workspace has **${(res.status || []).length}** tracked/changed entries (${res.isGitRepo ? 'git repo' : 'non-git folder'}).`,
      toolCalls: [],
    };
  }

  // Case 1: Subagent delegation demo
  if (/\b(subagent|delegate|research|review|audit)\b/i.test(lower)) {
    if (step === 0) {
      return {
        thinking: 'Spawning a specialized subagent to inspect the workspace and report findings.',
        text: '',
        toolCalls: [
          {
            id: 'demo_sub_1',
            name: 'spawn_subagent',
            args: {
              role: 'Workspace Analyst',
              task: userText,
            },
          },
        ],
      };
    }
    const subRes = JSON.parse(toolsAfter[0]?.content || '{}');
    return {
      thinking: 'Subagent returned its report.',
      text: `### Subagent Report — **${subRes.subagent?.role || 'Specialist'}**\n\n${subRes.subagent?.summary || 'Analysis completed.'}\n\nOpen the **Subagents** tab in the right panel to inspect its live state and summary.`,
      toolCalls: [],
    };
  }

  // Case 2: Create Artifact / HTML preview
  if (/\b(artifact|report|plan|diagram|html|preview|banao|generate)\b/i.test(lower)) {
    if (step === 0) {
      const wantsHtml = /\b(html|preview|page|widget|ui)\b/i.test(lower);
      return {
        thinking: 'Creating a live artifact visible in the right Auxiliary Pane.',
        text: '',
        toolCalls: [
          {
            id: 'demo_art_1',
            name: 'create_artifact',
            args: wantsHtml
              ? {
                  title: 'Live Architecture Preview',
                  filename: 'architecture-preview.html',
                  type: 'html',
                  content: `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body{font-family:Inter,system-ui,sans-serif;background:#0f1419;color:#e6edf3;padding:24px;margin:0}h2{margin:0 0 8px;color:#2ea08f}p{color:#94a3b8;line-height:1.55;font-size:13px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin-top:16px}.card{background:#161d24;border:1px solid #26313d;border-radius:10px;padding:12px}.card strong{display:block;color:#e6edf3;margin-bottom:4px;font-size:13px}.card span{font-size:11.5px;color:#94a3b8}</style></head><body><h2>Custom Agent Engine</h2><p>Self-hosted, white-label architecture inspired by modular agent workspaces.</p><div class="grid"><div class="card"><strong>Plugins</strong><span>Bundled skills, rules, hooks & MCP</span></div><div class="card"><strong>Skills</strong><span>Progressive SKILL.md disclosure</span></div><div class="card"><strong>MCP Client</strong><span>Live stdio & HTTP JSON-RPC 2.0</span></div><div class="card"><strong>Subagents</strong><span>Delegated specialist tasks</span></div></div></body></html>`,
                }
              : {
                  title: 'Implementation Blueprint',
                  filename: 'implementation-blueprint.md',
                  type: 'markdown',
                  content: `# Implementation Blueprint\n\nRequest: **${userText}**\n\n## Loaded Extensions\n- Plugins: **${discovered.plugins.length}**\n- Skills: **${discovered.skills.length}**\n- Rules: **${discovered.rules.length}**\n- Hooks: **${discovered.hooks.length}**\n\n## Suggested Next Steps\n1. Rename this platform under **Settings & Brand**.\n2. Connect your API key (Gemini, OpenAI, Anthropic, or local Ollama).\n3. Create custom \`SKILL.md\` workflows or bundle them into a \`plugin.json\` plugin.\n4. Connect external tools via \`mcp_config.json\`.`,
                },
          },
        ],
      };
    }
    const artRes = JSON.parse(toolsAfter[0]?.content || '{}');
    return {
      thinking: 'Artifact created successfully.',
      text: `Created artifact **${artRes.title}** (\`${artRes.filename}\`). Check the **Artifacts** tab on the right panel to preview, copy, or download it!`,
      toolCalls: [],
    };
  }

  // Case 3: Inspect Plugins, Skills, Rules, Hooks, MCP
  if (/\b(plugin|plugins|skill|skills|rule|rules|hook|hooks|mcp|extension|extensions)\b/i.test(lower)) {
    if (step === 0 && discovered.skills.some((s) => s.enabled)) {
      const firstSkill = discovered.skills.find((s) => s.enabled);
      return {
        thinking: `Demonstrating progressive skill disclosure by calling lookup_skill for "${firstSkill.name}" and listing connected MCP tools.`,
        text: '',
        toolCalls: [
          {
            id: 'demo_skill_load',
            name: 'lookup_skill',
            args: { skill_name: firstSkill.name },
          },
        ],
      };
    }
    const pluginList = discovered.plugins
      .map((p) => `- **${p.name}** \`v${p.version}\` — ${p.enabled ? 'Enabled' : 'Disabled'} (${p.skills.length} skills, ${p.rules.length} rules)`)
      .join('\n');
    const skillList = discovered.skills
      .map((s) => `- \`${s.name}\` ${s.plugin ? `_(plugin: ${s.plugin})_` : ''} — ${s.description}`)
      .join('\n');
    const ruleList = discovered.rules
      .map((r) => `- \`${r.name}\` (${r.trigger})`)
      .join('\n');
    const mcpLine = mcpTools.length
      ? `Connected MCP Tools: ${mcpTools.map((t) => `\`${t.qualifiedName}\``).join(', ')}`
      : `MCP Servers configured: ${Object.keys(discovered.mcpServers).length} (go to **MCP Servers** tab and click **Connect** to test the live local stdio MCP server!)`;

    return {
      thinking: 'Skill loaded on demand. Presenting the full customization hierarchy summary.',
      text: `### Active Customization Architecture\n\n**Plugins (${discovered.plugins.length})**\n${pluginList || '_None_'}\n\n**Skills — Progressive Disclosure (${discovered.skills.length})**\n${skillList || '_None_'}\n\n**Rules (${discovered.rules.length})**\n${ruleList || '_None_'}\n\n**Hooks (${discovered.hooks.length})** · ${mcpLine}\n\nI just called \`lookup_skill\` live to demonstrate how full \`SKILL.md\` instructions are fetched only when needed — saving context tokens.`,
      toolCalls: [],
    };
  }

  // Case 4: Inspect workspace files
  if (/\b(list|files|workspace|folder|dir|structure|dikhao|dekho)\b/i.test(lower)) {
    if (step === 0) {
      return {
        thinking: 'The user wants to explore the active workspace. I will update the task checklist and call list_dir.',
        text: '',
        toolCalls: [
          {
            id: 'demo_steps_1',
            name: 'update_steps',
            args: {
              steps: [
                { title: 'Scan workspace directory', status: 'in_progress' },
                { title: 'Summarize project structure', status: 'pending' },
              ],
            },
          },
          { id: 'demo_ls_1', name: 'list_dir', args: { path: '.' } },
        ],
      };
    }
    if (step === 2) {
      const lsResult = JSON.parse(toolsAfter[1]?.content || '{}');
      const entries = lsResult.entries || [];
      const listing = entries.map((e) => `- ${e.type === 'dir' ? '📁' : '📄'} \`${e.path}\``).join('\n');
      return {
        thinking: 'Directory scan succeeded. Marking steps complete and presenting a concise overview.',
        text: `I scanned your active workspace (\`${lsResult.workspace || 'sample-workspace'}\`). Found **${entries.length} entries**:\n\n${listing || '_Empty workspace_'}\n\n> **Demo Mode Active:** Switch to **Gemini / OpenAI / Anthropic / Ollama** in **Settings & Brand** anytime to plug in a live LLM — all tools, plugins, skills, hooks, and MCP servers work identically.`,
        toolCalls: [
          {
            id: 'demo_steps_2',
            name: 'update_steps',
            args: {
              steps: [
                { title: 'Scan workspace directory', status: 'done' },
                { title: 'Summarize project structure', status: 'done' },
              ],
            },
          },
        ],
      };
    }
    return { text: '', thinking: '', toolCalls: [] };
  }

  // Case 5: Create a real file in workspace
  const writeMatch = userText.match(/(?:write|create|save)\s+(?:file\s+)?`?([a-zA-Z0-9._/-]+\.[a-zA-Z0-9]+)`?/i);
  if (writeMatch && step === 0) {
    return {
      thinking: `Writing ${writeMatch[1]} inside the active workspace. In Ask mode this will trigger the interactive approval bar.`,
      text: '',
      toolCalls: [
        {
          id: 'demo_write_1',
          name: 'write_file',
          args: {
            path: writeMatch[1],
            content: `// Created by your custom agent studio\nexport const message = "Hello from your own rebrandable agent!";\n`,
          },
        },
      ],
    };
  }

  if (step === 0 && mcpTools.length > 0 && /system|time|info|status/i.test(lower)) {
    return {
      thinking: 'Using connected MCP tool to fetch live system info.',
      text: '',
      toolCalls: [{ id: 'demo_mcp_1', name: mcpTools[0].qualifiedName, args: {} }],
    };
  }

  if (step > 0) {
    const lastRes = toolsAfter[toolsAfter.length - 1]?.content || '';
    return {
      thinking: 'Formatting tool output.',
      text: `Done! Here is the tool result:\n\n\`\`\`json\n${lastRes.slice(0, 1500)}\n\`\`\``,
      toolCalls: [],
    };
  }

  // Default helpful welcome response with interactive prompt ideas
  return {
    thinking: 'Ready in built-in Demo Mode with all tools active.',
    text: `Namaste! Main aapke **khud ke white-label AI Agent** ke **Local Demo Mode** me chal raha hoon.\n\nAap turant ye try kar sakte ho (bina API key ke):\n- **"List workspace files"** — real \`list_dir\` tool + live task checklist\n- **"Show plugins, skills, and MCP"** — real progressive \`lookup_skill\` disclosure\n- **"Spawn a subagent to audit workspace"** — delegated subagent card\n- **"Create an HTML preview artifact"** — live preview in right **Artifacts** panel\n- **"Create file hello.js"** — interactive **Approve / Reject** permission flow (in Ask mode)\n\nApna khud ka naam, logo, color, aur real LLM API key (**Gemini / OpenAI / Anthropic / Ollama**) set karne ke liye left sidebar me **Settings & Brand** kholein.`,
    toolCalls: [],
  };
}

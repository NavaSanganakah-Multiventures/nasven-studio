import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { detectExternalAgents } from './acpClient.js';
import {
  buildSystemPrompt,
  hasActiveAgentTurns,
  getContinuation,
  resolveApproval,
  runAgentTurn,
  stopRun,
} from './agent.js';
import {
  listCheckpoints,
  restoreCheckpoint,
  undoLatestCheckpoint,
} from './checkpoints.js';
import {
  createPlugin,
  createSkill,
  deletePlugin,
  deleteRule,
  deleteSkillFile,
  discoverAll,
  getEditableHooksConfig,
  getEditableMcpConfig,
  saveEditableHooksConfig,
  saveEditableMcpConfig,
  saveRule,
  togglePlugin,
  toggleSkill,
  updateSkillFile,
} from './customizations.js';
import {
  importLocalMcpConfigs,
  installFromGitHubUrl,
  installFromLocalFolder,
} from './installer.js';
import {
  callMcpTool,
  connectMcpServer,
  disconnectAllMcpServers,
  disconnectMcpServer,
  getMcpStatuses,
} from './mcpClient.js';
import { getModes, saveModes } from './modes.js';
import { callLLM } from './llm.js';
import {
  fetchProviderModels,
  listProviderPresets,
  testProviderConnection,
} from './providers.js';
import {
  ROOT_DIR,
  clearHookEvents,
  createConversation,
  deleteConversation,
  getBrand,
  getWorkspaceConversation,
  getWorkspaceConversations,
  sameWorkspace,
  getHookEvents,
  getSettingsPublic,
  getSettingsRaw,
  resolveWorkspaceDir,
  saveBrand,
  saveSettings,
  updateConversation,
} from './store.js';
import { collectRepoContext } from './repoContext.js';
import {
  getBackgroundTask,
  getShellState,
  killAllBackgroundTasks,
  killBackgroundTask,
  listBackgroundTasks,
  startBackgroundTask,
} from './terminal.js';
import {
  getWorkspaceGitDiff,
  getAllAvailableTools,
  listWorkspaceFiles,
  readWorkspaceFileRaw,
  runShellInWorkspace,
  writeWorkspaceFileRaw,
} from './tools.js';

export const app = express();
const PORT = Number(process.env.PORT || 4100);

// Restrict CORS strictly to local loopback origins to prevent drive-by CSRF from external websites
const ALLOWED_ORIGIN_RE = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i;
app.use(
  cors({
    origin(origin, cb) {
      if (!origin || ALLOWED_ORIGIN_RE.test(origin)) return cb(null, true);
      return cb(new Error('Blocked cross-origin request from untrusted origin'));
    },
    credentials: false,
  })
);
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json({ limit: '4mb' }));

// Health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, brand: getBrand().appName, time: new Date().toISOString() });
});

/* ---------------- BRANDING (WHITE-LABEL) ---------------- */
app.get('/api/brand', (_req, res) => {
  res.json(getBrand());
});

app.put('/api/brand', (req, res) => {
  try {
    const updated = saveBrand(req.body || {});
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/* ---------------- SETTINGS ---------------- */
app.get('/api/settings', (_req, res) => {
  res.json(getSettingsPublic());
});

app.put('/api/settings', (req, res) => {
  try {
    if (Object.hasOwn(req.body || {}, 'workspaceDir') && hasActiveAgentTurns() && !sameWorkspace(getSettingsRaw().workspaceDir, req.body.workspaceDir)) {
      return res.status(409).json({ error: 'Stop and let the current agent turn finish before changing workspace.' });
    }
    const updated = saveSettings(req.body || {});
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/system-prompt-preview', (_req, res) => {
  res.json({ systemPrompt: buildSystemPrompt() });
});

/* ---------------- CONVERSATIONS ---------------- */
app.get('/api/conversations', (_req, res) => {
  const list = getWorkspaceConversations().map((c) => ({
    id: c.id,
    title: c.title,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    messageCount: (c.messages || []).length,
    artifactCount: (c.artifacts || []).length,
  }));
  res.json(list);
});

app.post('/api/conversations', (req, res) => {
  const conv = createConversation(req.body?.title || 'New Conversation');
  res.status(201).json(conv);
});

app.get('/api/conversations/:id', (req, res) => {
  const conv = getWorkspaceConversation(req.params.id);
  if (!conv) return res.status(404).json({ error: 'Conversation not found' });
  res.json(conv);
});

app.patch('/api/conversations/:id', (req, res) => {
  if (!getWorkspaceConversation(req.params.id)) return res.status(404).json({ error: 'Conversation not found in current workspace' });
  const updated = updateConversation(req.params.id, (c) => ({
    ...c,
    title: typeof req.body?.title === 'string' ? req.body.title.trim() || c.title : c.title,
  }));
  if (!updated) return res.status(404).json({ error: 'Conversation not found' });
  res.json(updated);
});

app.delete('/api/conversations/:id', (req, res) => {
  if (hasActiveAgentTurns()) return res.status(409).json({ error: 'Wait for the current agent turn to finish before deleting a conversation.' });
  if (!getWorkspaceConversation(req.params.id)) return res.status(404).json({ error: 'Conversation not found in current workspace' });
  const ok = deleteConversation(req.params.id);
  if (!ok) return res.status(404).json({ error: 'Conversation not found' });
  res.json({ deleted: true });
});

/* ---------------- STREAMING CHAT RUN ---------------- */
app.post('/api/conversations/:id/chat', async (req, res) => {
  const convId = req.params.id;
  if (hasActiveAgentTurns()) return res.status(409).json({ error: 'Wait for the current agent turn to finish or stop.' });
  const message = String(req.body?.message || '').trim();
  if (!message) return res.status(400).json({ error: 'Message is required' });
  const conversation = getWorkspaceConversation(convId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const continuationId = req.body?.continuationId;
  if (continuationId && (!getContinuation(conversation, continuationId) || (getSettingsRaw().activeAgent || 'builtin') !== 'builtin')) {
    return res.status(409).json({ error: 'This incomplete turn is no longer available to continue with the built-in agent.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event, data) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  res.on('close', () => {
    // Only stop if client disconnected mid-response unexpectedly
    if (!res.writableEnded) stopRun(convId);
  });

  try { await runAgentTurn({ convId, userMessage: message, sendEvent, continuationId }); }
  catch (err) { sendEvent('error', { message: err.message }); }
  finally { res.end(); }
});

app.post('/api/conversations/:id/stop', (req, res) => {
  const stopped = stopRun(req.params.id);
  res.json({ stopped });
});

app.post('/api/approvals/:approvalId', (req, res) => {
  const ok = resolveApproval(req.params.approvalId, req.body?.approved === true);
  if (!ok) return res.status(404).json({ error: 'Approval request not found or expired' });
  res.json({ ok: true, approved: req.body?.approved === true });
});

/* ---------------- WORKSPACE & TERMINAL ---------------- */
app.get('/api/workspace/files', (_req, res) => {
  try {
    res.json({ workspace: resolveWorkspaceDir(), files: listWorkspaceFiles('.', 200) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/workspace/diff', async (_req, res) => {
  const diff = await getWorkspaceGitDiff();
  res.json(diff);
});

app.get('/api/workspace/context', (_req, res) => {
  try {
    res.json(collectRepoContext());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/workspace/file', (req, res) => {
  try {
    res.json(readWorkspaceFileRaw(String(req.query?.path || '')));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/workspace/file', (req, res) => {
  try {
    if (req.body?.conversationId && !getWorkspaceConversation(req.body.conversationId)) return res.status(409).json({ error: 'Conversation belongs to a different workspace.' });
    res.json(
      writeWorkspaceFileRaw(String(req.body?.path || ''), req.body?.content ?? '', {
        convId: req.body?.conversationId || undefined,
      })
    );
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/workspace/terminal/state', (_req, res) => {
  res.json(getShellState());
});

app.post('/api/workspace/terminal', async (req, res) => {
  const command = String(req.body?.command || '').trim();
  if (!command) return res.status(400).json({ error: 'Command is required' });
  const result = await runShellInWorkspace(command);
  res.json(result);
});

/* ---------------- BACKGROUND TASKS ---------------- */
app.get('/api/tasks', (_req, res) => {
  res.json({ tasks: listBackgroundTasks() });
});

app.post('/api/tasks', (req, res) => {
  try {
    const task = startBackgroundTask(req.body?.command, req.body?.label);
    res.status(201).json({ task });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/tasks/:id', (req, res) => {
  const task = getBackgroundTask(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  res.json({ task });
});

app.post('/api/tasks/:id/kill', (req, res) => {
  const task = killBackgroundTask(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  res.json({ task });
});

/* ---------------- CUSTOMIZATIONS: PLUGINS, SKILLS, RULES, HOOKS ---------------- */
app.get('/api/customizations', (_req, res) => {
  res.json({
    ...discoverAll(),
    cloudRuntime: process.env.NASVEN_RUNTIME === 'cloud',
    editableHooks: getEditableHooksConfig(),
    editableMcp: getEditableMcpConfig(),
    hookEvents: getHookEvents(),
    mcpStatuses: getMcpStatuses(),
  });
});

app.post('/api/plugins', (req, res) => {
  try {
    const created = createPlugin(req.body || {});
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/plugins/:name/toggle', (req, res) => {
  togglePlugin(req.params.name, Boolean(req.body?.enabled));
  res.json({ ok: true, customizations: discoverAll() });
});

app.delete('/api/plugins/:name', (req, res) => {
  try {
    res.json(deletePlugin(req.params.name));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/skills', (req, res) => {
  try {
    res.status(201).json(createSkill(req.body || {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/skills/file', (req, res) => {
  try {
    res.json(updateSkillFile(req.body?.path, req.body?.raw));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/skills/:name/toggle', (req, res) => {
  toggleSkill(req.params.name, Boolean(req.body?.enabled));
  res.json({ ok: true });
});

app.delete('/api/skills/file', (req, res) => {
  try {
    res.json(deleteSkillFile(req.body?.path));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/rules', (req, res) => {
  try {
    res.status(201).json(saveRule(req.body || {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/rules/file', (req, res) => {
  try {
    res.json(deleteRule(req.body?.path));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.put('/api/hooks', (req, res) => {
  try {
    res.json(saveEditableHooksConfig(req.body || {}));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/hooks/events', (_req, res) => {
  clearHookEvents();
  res.json({ ok: true });
});

/* ---------------- MCP SERVERS ---------------- */
app.get('/api/mcp', (_req, res) => {
  res.json({ config: getEditableMcpConfig(), statuses: getMcpStatuses() });
});

app.put('/api/mcp', (req, res) => {
  try {
    const saved = saveEditableMcpConfig(req.body || {});
    res.json({ config: saved, statuses: getMcpStatuses() });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/mcp/:name/connect', async (req, res) => {
  try {
    const session = await connectMcpServer(req.params.name);
    res.json({ ok: true, session, statuses: getMcpStatuses() });
  } catch (err) {
    res.status(500).json({ error: err.message, statuses: getMcpStatuses() });
  }
});

app.post('/api/mcp/:name/disconnect', (req, res) => {
  disconnectMcpServer(req.params.name);
  res.json({ ok: true, statuses: getMcpStatuses() });
});

app.post('/api/mcp/:name/call', async (req, res) => {
  try {
    const result = await callMcpTool(req.params.name, req.body?.tool, req.body?.args || {});
    res.json({ ok: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ---------------- PROVIDERS, MODES & MODELS ---------------- */
app.get('/api/providers', (_req, res) => {
  res.json({ presets: listProviderPresets() });
});

app.post('/api/providers/:id/test', async (req, res) => {
  try {
    const raw = getSettingsRaw();
    const merged = {
      ...raw,
      provider: req.params.id,
      model: req.body?.model || raw.model,
      baseUrl: req.body?.baseUrl ?? raw.baseUrl,
      ollamaUrl: req.body?.ollamaUrl ?? raw.ollamaUrl,
      providerBaseUrls: {
        ...(raw.providerBaseUrls || {}),
        ...(req.body?.baseUrl ? { [req.params.id]: req.body.baseUrl } : {}),
      },
      apiKeys: {
        ...(raw.apiKeys || {}),
        ...(req.body?.apiKey ? { [req.params.id === 'lmstudio' ? 'custom' : req.params.id]: req.body.apiKey } : {}),
      },
    };
    const result = await testProviderConnection(merged, req.params.id);
    if(result.ok && req.params.id === 'gemini'){
      try{
        const tools=getAllAvailableTools({ includeSubagents: merged.enableSubagents !== false });
        await callLLM({
          settings: { ...merged, fallbackEnabled: false },
          systemPrompt: 'Connection check. Reply OK without calling tools.',
          messages: [{ role: 'user', content: 'OK?' }],
          tools,
          signal: AbortSignal.timeout(20000),
        });
        result.message=`Gemini model and ${tools.length} tool declarations verified.`;
      }catch(err){
        result.ok=false;
        result.message=err.message;
      }
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

app.get('/api/providers/:id/models', async (_req, res) => {
  try {
    const result = await fetchProviderModels(getSettingsRaw(), _req.params.id);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message, models: [] });
  }
});

app.get('/api/modes', (_req, res) => {
  res.json({ modes: getModes() });
});

app.put('/api/modes', (req, res) => {
  try {
    res.json({ modes: saveModes(req.body?.modes) });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/* ---------------- EXTERNAL AGENTS (ACP / CLI BRIDGE) ---------------- */
app.get('/api/agents', async (_req, res) => {
  try {
    const agents = await detectExternalAgents();
    res.json({ agents, activeAgent: getSettingsRaw().activeAgent || 'builtin' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ---------------- EXTENSION INSTALLER & IMPORTER ---------------- */
app.post('/api/extensions/install-github', async (req, res) => {
  try {
    const result = await installFromGitHubUrl(req.body?.url);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/extensions/install-local', (req, res) => {
  try {
    const result = installFromLocalFolder(req.body?.folderPath);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/extensions/import-mcp', (_req, res) => {
  try {
    res.json(importLocalMcpConfigs());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/* ---------------- CHECKPOINTS & /UNDO ---------------- */
app.get('/api/conversations/:id/checkpoints', (req, res) => {
  if (!getWorkspaceConversation(req.params.id)) return res.status(404).json({ error: 'Conversation not found in current workspace' });
  res.json({ checkpoints: listCheckpoints(req.params.id) });
});

app.post('/api/conversations/:id/checkpoints/:cpId/restore', (req, res) => {
  if (!getWorkspaceConversation(req.params.id)) return res.status(404).json({ error: 'Conversation not found in current workspace' });
  try {
    res.json(restoreCheckpoint(req.params.id, req.params.cpId));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/conversations/:id/undo', (req, res) => {
  if (!getWorkspaceConversation(req.params.id)) return res.status(404).json({ error: 'Conversation not found in current workspace' });
  try {
    res.json(undoLatestCheckpoint(req.params.id));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

/* ---------------- API 404 & ERROR HANDLER ---------------- */
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found' });
});

app.use((err, _req, res, _next) => {
  const status = err.message?.includes('untrusted origin') ? 403 : 500;
  res.status(status).json({ error: err.message || 'Internal server error' });
});

/* ---------------- STATIC FRONTEND ---------------- */
const distDir = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.type('text/plain').send('Frontend build not found yet. Run "npm run build" or "npm run dev:full".');
  });
}

export function startServer({ port = PORT, host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : port;
      const url = `http://127.0.0.1:${actualPort}`;
      const brand = getBrand();
      console.log(`\n🚀 ${brand.appName} server running at ${url}`);
      console.log(`   Workspace: ${resolveWorkspaceDir()}`);
      console.log(`   Config Dir: ${brand.configDirName}\n`);
      resolve({ app, server, port: actualPort, url });
    });
    server.on('error', reject);
  });
}

export function stopAllServices() {
  disconnectAllMcpServers();
  killAllBackgroundTasks();
}

// Start automatically only when invoked directly via `node server/index.js`
import { pathToFileURL } from 'node:url';
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  startServer({ port: PORT, host: process.env.HOST || '127.0.0.1' })
    .then(({ server }) => {
      const shutdown = () => {
        stopAllServices();
        server.close(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start server:', err);
      process.exit(1);
    });
}

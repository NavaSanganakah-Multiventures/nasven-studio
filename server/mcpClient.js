import { spawn } from 'node:child_process';
import path from 'node:path';
import { discoverAll } from './customizations.js';
import { ROOT_DIR, USER_DATA_ROOT } from './store.js';

// Active stdio MCP server sessions keyed by server name
const sessions = new Map();

function createStdioSession(name, config) {
  const isWin = process.platform === 'win32';
  const rawCmd = String(config.command || '');
  const isElectron = Boolean(process.versions?.electron);
  const useElectronAsNode = isElectron && rawCmd === 'node';
  const cmd = useElectronAsNode ? process.execPath : rawCmd;
  const cwd = config.cwd ? path.resolve(config.cwd) : USER_DATA_ROOT || ROOT_DIR;
  const needsShell = isWin && /^(npx|npm|pnpm|yarn)$/i.test(rawCmd);

  const child = spawn(cmd, Array.isArray(config.args) ? config.args : [], {
    cwd,
    env: {
      ...process.env,
      ...(useElectronAsNode ? { ELECTRON_RUN_AS_NODE: '1' } : {}),
      ...(config.env || {}),
    },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    shell: needsShell,
  });

  let nextId = 1;
  let buffer = '';
  const pending = new Map();
  let stderrLog = '';

  child.stderr.on('data', (chunk) => {
    stderrLog = (stderrLog + chunk.toString()).slice(-2000);
  });

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString('utf8');
    let newlineIdx;
    while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newlineIdx).trim();
      buffer = buffer.slice(newlineIdx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        if (msg.id !== undefined && pending.has(msg.id)) {
          const { resolve, reject, timer } = pending.get(msg.id);
          clearTimeout(timer);
          pending.delete(msg.id);
          if (msg.error) {
            reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          } else {
            resolve(msg.result);
          }
        }
      } catch {
        // Ignore non-JSON stdout noise
      }
    }
  });

  child.on('exit', () => {
    for (const [, p] of pending.entries()) {
      clearTimeout(p.timer);
      p.reject(new Error(`MCP server "${name}" exited. ${stderrLog}`));
    }
    pending.clear();
    sessions.delete(name);
  });

  function request(method, params = {}, timeoutMs = 8000) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP request "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n';
      child.stdin.write(payload);
    });
  }

  function notify(method, params = {}) {
    const payload = JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n';
    child.stdin.write(payload);
  }

  return {
    name,
    type: 'stdio',
    child,
    request,
    notify,
    tools: [],
    status: 'connecting',
    serverInfo: null,
    error: null,
    getStderr: () => stderrLog,
    close: () => {
      try {
        child.kill();
      } catch {
        // ignore
      }
      sessions.delete(name);
    },
  };
}

async function httpMcpRequest(url, headers, method, params = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(headers || {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
  });
  if (!res.ok) {
    throw new Error(`MCP HTTP ${res.status}: ${await res.text()}`);
  }
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || JSON.stringify(data.error));
  return data.result;
}

export async function connectMcpServer(name) {
  const { mcpServers } = discoverAll();
  const cfg = mcpServers[name];
  if (!cfg) throw new Error(`MCP server "${name}" not found in config`);

  // Close existing session if reconnecting
  if (sessions.has(name)) {
    const prev = sessions.get(name);
    prev.close?.();
    sessions.delete(name);
  }

  if (cfg.url) {
    // HTTP JSON-RPC MCP
    const init = await httpMcpRequest(cfg.url, cfg.headers, 'initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'my-agent-studio', version: '1.0.0' },
    });
    const listRes = await httpMcpRequest(cfg.url, cfg.headers, 'tools/list', {});
    const session = {
      name,
      type: 'http',
      url: cfg.url,
      headers: cfg.headers || {},
      status: 'connected',
      serverInfo: init?.serverInfo || { name },
      tools: listRes?.tools || [],
      error: null,
      close: () => sessions.delete(name),
    };
    sessions.set(name, session);
    return serializeSession(session);
  }

  if (!cfg.command) {
    throw new Error(`MCP server "${name}" needs either "command" (stdio) or "url" (http)`);
  }

  const session = createStdioSession(name, cfg);
  sessions.set(name, session);

  try {
    const init = await session.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'my-agent-studio', version: '1.0.0' },
    });
    session.notify('notifications/initialized', {});
    const listRes = await session.request('tools/list', {});
    session.serverInfo = init?.serverInfo || { name };
    session.tools = listRes?.tools || [];
    session.status = 'connected';
    return serializeSession(session);
  } catch (err) {
    session.status = 'error';
    session.error = err.message;
    session.close();
    throw err;
  }
}

export function disconnectMcpServer(name) {
  if (sessions.has(name)) {
    sessions.get(name).close?.();
    sessions.delete(name);
  }
  return { name, status: 'disconnected' };
}

export async function callMcpTool(serverName, toolName, args = {}) {
  let session = sessions.get(serverName);
  if (!session || session.status !== 'connected') {
    await connectMcpServer(serverName);
    session = sessions.get(serverName);
  }
  if (!session) throw new Error(`MCP server "${serverName}" could not be connected`);

  if (session.type === 'http') {
    return await httpMcpRequest(session.url, session.headers, 'tools/call', {
      name: toolName,
      arguments: args,
    });
  }
  return await session.request('tools/call', {
    name: toolName,
    arguments: args,
  });
}

function serializeSession(s) {
  return {
    name: s.name,
    type: s.type,
    status: s.status,
    serverInfo: s.serverInfo,
    tools: s.tools || [],
    error: s.error,
  };
}

export function getMcpStatuses() {
  const { mcpServers } = discoverAll();
  return Object.values(mcpServers).map((cfg) => {
    const active = sessions.get(cfg.name);
    return {
      ...cfg,
      status: active ? active.status : 'disconnected',
      serverInfo: active?.serverInfo || null,
      tools: active?.tools || [],
      error: active?.error || null,
    };
  });
}

export function disconnectAllMcpServers() {
  for (const name of Array.from(sessions.keys())) {
    disconnectMcpServer(name);
  }
}

export function getAllConnectedMcpTools() {
  const out = [];
  for (const session of sessions.values()) {
    if (session.status !== 'connected') continue;
    for (const t of session.tools || []) {
      out.push({
        serverName: session.name,
        toolName: t.name,
        qualifiedName: `mcp__${session.name}__${t.name}`,
        description: `[MCP:${session.name}] ${t.description || t.name}`,
        parameters: t.inputSchema || { type: 'object', properties: {} },
      });
    }
  }
  return out;
}

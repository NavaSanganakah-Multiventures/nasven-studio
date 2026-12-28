import { execFile, spawn } from 'node:child_process';
import { resolveWorkspaceDir } from './store.js';

/**
 * Registry of supported external coding agent CLIs that can be plugged into Nasven Studio
 * via ACP (Agent Client Protocol over stdio JSON-RPC 2.0) or headless CLI streaming.
 */
export const EXTERNAL_AGENTS = [
  {
    id: 'opencode',
    name: 'OpenCode CLI',
    command: 'opencode',
    protocol: 'acp',
    acpArgs: ['acp'],
    headlessArgs: (prompt) => ['run', prompt],
    description: 'Open-source coding agent supporting 200+ models, MCP, skills, and native ACP server.',
    installCmd: 'npm install -g opencode-ai',
    docsUrl: 'https://opencode.ai/docs/cli/acp/',
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    command: 'gemini',
    protocol: 'stream-json',
    acpArgs: ['--experimental-acp'],
    headlessArgs: (prompt) => ['-p', prompt, '--output-format', 'stream-json'],
    description: 'Google Gemini terminal agent with extensions, GEMINI.md, MCP servers, and stream-json output.',
    installCmd: 'npm install -g @google/gemini-cli',
    docsUrl: 'https://github.com/google-gemini/gemini-cli',
  },
  {
    id: 'cline',
    name: 'Cline CLI',
    command: 'cline',
    protocol: 'acp',
    acpArgs: ['--acp'],
    headlessArgs: (prompt) => [prompt],
    description: 'Autonomous coding agent with ACP editor support, MCP servers, and parallel agents.',
    installCmd: 'npm install -g cline',
    docsUrl: 'https://docs.cline.bot/',
  },
  {
    id: 'kilo',
    name: 'Kilo Code CLI',
    command: 'kilo',
    altCommands: ['kilocode'],
    protocol: 'headless',
    acpArgs: ['acp'],
    headlessArgs: (prompt, opts = {}) => (opts.auto === false ? [prompt] : ['--auto', prompt]),
    description: 'Kilo Code terminal agent with Code/Plan/Debug modes and 500+ Kilo Gateway models.',
    installCmd: 'npm install -g @kilocode/cli',
    docsUrl: 'https://kilo.ai/',
  },
];

const activeProcesses = new Map();

function probeCommand(cmd) {
  const isWin = process.platform === 'win32';
  const locator = isWin ? 'where' : 'which';
  return new Promise((resolve) => {
    execFile(locator, [cmd], { timeout: 3000, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const firstLine = String(stdout).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
      if (!firstLine) return resolve(null);
      execFile(
        cmd,
        ['--version'],
        { timeout: 3000, shell: isWin, windowsHide: true },
        (vErr, vOut, vErrOut) => {
          const version = String(vOut || vErrOut || '').split(/\r?\n/)[0]?.trim().slice(0, 80) || '';
          resolve({ path: firstLine, version: vErr ? '' : version });
        }
      );
    });
  });
}

export async function detectExternalAgents() {
  const results = await Promise.all(
    EXTERNAL_AGENTS.map(async (agent) => {
      const candidates = [agent.command, ...(agent.altCommands || [])];
      let found = null;
      let resolvedCmd = agent.command;
      for (const cmd of candidates) {
        const probe = await probeCommand(cmd);
        if (probe) {
          found = probe;
          resolvedCmd = cmd;
          break;
        }
      }
      return {
        id: agent.id,
        name: agent.name,
        command: resolvedCmd,
        protocol: agent.protocol,
        description: agent.description,
        installCmd: agent.installCmd,
        docsUrl: agent.docsUrl,
        installed: Boolean(found),
        binaryPath: found?.path || null,
        version: found?.version || '',
      };
    })
  );
  return results;
}

export function stopExternalAgent(convId) {
  const proc = activeProcesses.get(convId);
  if (!proc) return false;
  try {
    proc.kill();
  } catch {
    // ignore
  }
  activeProcesses.delete(convId);
  return true;
}

/**
 * Run a prompt through an external agent (ACP JSON-RPC over stdio or headless CLI stream-json).
 * Streams normalized text & tool events back via callbacks.
 */
export async function runExternalAgentTurn({
  convId,
  agentId,
  prompt,
  cwd,
  mode = 'auto',
  readOnlyMode = false,
  permissionMode = 'ask',
  onText,
  onToolEvent,
  onThought,
  signal,
}) {
  const detected = await detectExternalAgents();
  const info = detected.find((a) => a.id === agentId);
  const spec = EXTERNAL_AGENTS.find((a) => a.id === agentId);
  if (!spec || !info) throw new Error(`Unknown external agent: ${agentId}`);
  if (!info.installed) {
    throw new Error(
      `${spec.name} is not installed on this PC. Install it with: ${spec.installCmd}`
    );
  }

  const workDir = cwd || resolveWorkspaceDir();
  const isWin = process.platform === 'win32';
  const useAcp = mode === 'acp' || (mode === 'auto' && spec.protocol === 'acp');

  if (useAcp) {
    return runViaAcp({
      convId,
      command: info.command,
      args: spec.acpArgs,
      cwd: workDir,
      prompt,
      isWin,
      readOnlyMode,
      permissionMode,
      onText,
      onToolEvent,
      onThought,
      signal,
    });
  }

  // Headless CLIs cannot enforce our read-only modes — safe-stop instead of silent writes (v1.4.0)
  if (readOnlyMode) {
    throw new Error(
      `${spec.name} is running via headless CLI which cannot enforce Plan/Review/Ask read-only mode. ` +
        `Switch to Code/Debug mode, or use an ACP agent (OpenCode / Cline) for read-only turns.`
    );
  }

  return runViaHeadlessCli({
    convId,
    command: info.command,
    args: spec.headlessArgs(prompt, { auto: permissionMode === 'auto' }),
    cwd: workDir,
    isWin,
    onText,
    onToolEvent,
    signal,
  });
}

function runViaAcp({
  convId,
  command,
  args,
  cwd,
  prompt,
  isWin,
  readOnlyMode,
  permissionMode,
  onText,
  onToolEvent,
  onThought,
  signal,
}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: isWin,
      windowsHide: true,
    });
    activeProcesses.set(convId, child);

    let nextId = 1;
    let buffer = '';
    let stderrBuf = '';
    let fullText = '';
    let settled = false;
    const pending = new Map();

    const cleanup = () => {
      activeProcesses.delete(convId);
      for (const [, p] of pending.entries()) {
        clearTimeout(p.timer);
      }
      pending.clear();
      try {
        child.kill();
      } catch {
        // ignore
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const finish = (text) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ text: text || fullText || '(Completed with no text output)', stderr: stderrBuf.slice(-800) });
    };

    signal?.addEventListener('abort', () => fail(Object.assign(new Error('Cancelled'), { name: 'AbortError' })), {
      once: true,
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf = (stderrBuf + chunk.toString('utf8')).slice(-4000);
    });

    child.on('error', (err) => fail(err));

    child.on('exit', (code) => {
      if (!settled) {
        if (fullText) finish(fullText);
        else fail(new Error(`ACP agent "${command}" exited (code ${code}). ${stderrBuf.slice(-400)}`));
      }
    });

    function rpcRequest(method, params = {}, timeoutMs = 45000) {
      return new Promise((res, rej) => {
        const id = nextId++;
        const timer = setTimeout(() => {
          pending.delete(id);
          rej(new Error(`ACP "${method}" timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        pending.set(id, { resolve: res, reject: rej, timer });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });
    }

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      let nl;
      while ((nl = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        // Server-initiated permission request — MUST be checked before pending-response matching,
        // because a request reusing id 1..n would otherwise be swallowed as a response (v1.4.0)
        if (msg.method === 'session/request_permission' && msg.id !== undefined) {
          const opts = msg.params?.options || [];
          const rejectOpt = opts.find((o) => String(o.kind || '').includes('reject'));
          const allowOpt = opts.find((o) => String(o.kind || '').includes('allow'));
          const chosen = !readOnlyMode && permissionMode === 'auto' ? allowOpt : rejectOpt || null;
          child.stdin.write(
            JSON.stringify({
              jsonrpc: '2.0',
              id: msg.id,
              result: {
                outcome: chosen
                  ? { outcome: 'selected', optionId: chosen.optionId }
                  : { outcome: 'cancelled' },
              },
            }) + '\n'
          );
          continue;
        }
        // Response to our RPC request
        if (msg.id !== undefined && pending.has(msg.id)) {
          const p = pending.get(msg.id);
          clearTimeout(p.timer);
          pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else p.resolve(msg.result);
          continue;
        }
        // ACP session/update streaming notification
        if (msg.method === 'session/update') {
          const upd = msg.params?.update || msg.params || {};
          const kind = upd.sessionUpdate || upd.type;
          if (kind === 'agent_message_chunk' && upd.content?.text) {
            fullText += upd.content.text;
            onText?.(upd.content.text);
          } else if (kind === 'agent_thought_chunk' && upd.content?.text) {
            onThought?.(upd.content.text);
          } else if (kind === 'tool_call' || kind === 'tool_call_update') {
            onToolEvent?.(upd);
          }
        }
      }
    });

    (async () => {
      try {
        await rpcRequest('initialize', {
          protocolVersion: 1,
          clientCapabilities: {},
          clientInfo: { name: 'nasven-studio', version: '1.4.0' },
        });
        const session = await rpcRequest('session/new', { cwd, mcpServers: [] });
        const sessionId = session?.sessionId;
        await rpcRequest(
          'session/prompt',
          {
            sessionId,
            prompt: [{ type: 'text', text: prompt }],
          },
          180000
        );
        finish(fullText);
      } catch (err) {
        fail(err);
      }
    })();
  });
}

function runViaHeadlessCli({ convId, command, args, cwd, isWin, onText, onToolEvent, signal }) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: isWin,
      windowsHide: true,
    });
    activeProcesses.set(convId, child);

    let fullText = '';
    let stderrBuf = '';
    let lineBuf = '';

    signal?.addEventListener(
      'abort',
      () => {
        try {
          child.kill();
        } catch {
          // ignore
        }
        activeProcesses.delete(convId);
        reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' }));
      },
      { once: true }
    );

    child.stdout.on('data', (chunk) => {
      lineBuf += chunk.toString('utf8');
      let nl;
      while ((nl = lineBuf.indexOf('\n')) !== -1) {
        const line = lineBuf.slice(0, nl).trim();
        lineBuf = lineBuf.slice(nl + 1);
        if (!line) continue;
        // Parse stream-json (e.g. Gemini CLI) if line is JSON, else append plain text
        if (line.startsWith('{')) {
          try {
            const evt = JSON.parse(line);
            if (evt.type === 'message' && evt.role === 'assistant' && evt.content) {
              fullText += evt.content;
              onText?.(evt.content);
            } else if (evt.type === 'tool_use' || evt.type === 'tool_result') {
              onToolEvent?.(evt);
            } else if (evt.response || evt.text) {
              const t = evt.response || evt.text;
              fullText += t;
              onText?.(t);
            }
            continue;
          } catch {
            // fall through to raw text
          }
        }
        fullText += line + '\n';
        onText?.(line + '\n');
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrBuf = (stderrBuf + chunk.toString('utf8')).slice(-4000);
    });

    child.on('error', (err) => {
      activeProcesses.delete(convId);
      reject(err);
    });

    child.on('exit', (code) => {
      activeProcesses.delete(convId);
      if (lineBuf.trim()) {
        fullText += lineBuf.trim();
        onText?.(lineBuf.trim());
      }
      if (code === 0 || fullText.trim()) {
        resolve({ text: fullText.trim() || '(Completed)', stderr: stderrBuf.slice(-800) });
      } else {
        reject(new Error(`Agent "${command}" exited with code ${code}: ${stderrBuf.slice(-400)}`));
      }
    });
  });
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec, execFileSync, spawn } from 'node:child_process';
import { resolveWorkspaceDir } from './store.js';

// Persistent interactive shell cwd (resets if workspace changes)
let trackedWorkspaceRoot = '';
let trackedCwd = '';

// Active & recent background tasks
const tasks = new Map();

function ensureCwd() {
  let ws;
  try {
    ws = resolveWorkspaceDir();
  } catch {
    ws = trackedWorkspaceRoot || process.cwd();
  }
  if (trackedWorkspaceRoot !== ws || !trackedCwd || !fs.existsSync(trackedCwd)) {
    trackedWorkspaceRoot = ws;
    trackedCwd = ws;
  }
  return { ws, cwd: trackedCwd };
}

function getShell() {
  return process.platform === 'win32'
    ? process.env.ComSpec || 'cmd.exe'
    : process.env.SHELL || '/bin/bash';
}

function isInsideWorkspace(targetPath, ws) {
  let absTarget = path.resolve(targetPath);
  let absWs = path.resolve(ws);
  // Resolve symlinks so a junction/link inside the workspace cannot escape it (v1.4.0)
  try { if (fs.existsSync(absTarget)) absTarget = fs.realpathSync(absTarget); } catch { /* keep resolved */ }
  try { if (fs.existsSync(absWs)) absWs = fs.realpathSync(absWs); } catch { /* keep resolved */ }
  const cmpT = process.platform === 'win32' ? absTarget.toLowerCase() : absTarget;
  const cmpW = process.platform === 'win32' ? absWs.toLowerCase() : absWs;
  return cmpT === cmpW || cmpT.startsWith(cmpW + path.sep);
}

export function parseDirectoryChange(command, platform = process.platform) {
  const value = String(command || '').trim();
  // A wrapped leading cd is not a single directory-change operation. Reject it
  // with the same guidance instead of executing an ambiguous compound command.
  if (/^\(\s*cd(?:\s|$)/i.test(value)) return { error: 'Run cd as a separate command; use the Workspace selector for another project.' };
  if (!/^cd(?:\s|$)/i.test(value)) return null;
  let target = value.slice(2).trim();
  if (platform === 'win32') target = target.replace(/^\/d(?:\s+|$)/i, '').trim();
  if (target.startsWith('"') || target.startsWith("'")) {
    // The entire argument must be one quoted path. It is passed to path.resolve,
    // not to a shell, so characters within those quotes are literal.
    const quote = target[0];
    if (target.length < 2 || !target.endsWith(quote) || target.slice(1, -1).includes(quote)) {
      return { error: 'Use a single quoted directory path and run cd as a separate command.' };
    }
    return { target: target.slice(1, -1) };
  }
  if (/[;&|]/.test(target)) return { error: 'Run cd as a separate command or quote the folder path. To use a different project folder, select it in the Workspace selector first.' };
  if (/["']/.test(target)) return { error: 'Use a single directory path or select the workspace folder.' };
  return { target };
}

/**
 * Run a shell command in the persistent terminal session (supports `cd` tracking safely within workspace).
 */
export function runPersistentCommand(command, { timeoutMs = 20000, useTrackedCwd = true } = {}) {
  const { ws, cwd } = ensureCwd();
  const trimmed = String(command || '').trim();
  const start = Date.now();

  if (!trimmed) {
    return Promise.resolve({ command: '', cwd, exitCode: 0, stdout: '', stderr: '', durationMs: 0 });
  }

  const directoryChange = useTrackedCwd ? parseDirectoryChange(trimmed) : null;
  if (directoryChange?.error) {
    return Promise.resolve({ command: trimmed, cwd, exitCode: 1, stdout: '',
      stderr: directoryChange.error, errorCode: 'DIRECTORY_COMMAND_INVALID', durationMs: Date.now() - start });
  }
  if (directoryChange) {
    const rawTarget = directoryChange.target;
    const nextDir = !rawTarget || rawTarget === '~' ? ws : path.resolve(cwd, rawTarget);
    if (!fs.existsSync(nextDir) || !fs.statSync(nextDir).isDirectory()) {
      return Promise.resolve({
        command: trimmed,
        cwd,
        exitCode: 1,
        stdout: '',
        stderr: `Directory not found: ${rawTarget}`,
        errorCode: 'DIRECTORY_NOT_FOUND',
        durationMs: Date.now() - start,
      });
    }
    if (!isInsideWorkspace(nextDir, ws)) {
      return Promise.resolve({
        command: trimmed,
        cwd,
        exitCode: 1,
        stdout: '',
        stderr: `Blocked: cannot cd outside active workspace (${ws}). Select the project folder in the Workspace selector first.`,
        errorCode: 'WORKSPACE_OUTSIDE',
        durationMs: Date.now() - start,
      });
    }
    trackedCwd = nextDir;
    return Promise.resolve({
      command: trimmed,
      cwd: trackedCwd,
      exitCode: 0,
      stdout: trackedCwd,
      stderr: '',
      durationMs: Date.now() - start,
    });
  }

  const runCwd = useTrackedCwd ? cwd : ws;
  return new Promise((resolve) => {
    exec(
      trimmed,
      {
        cwd: runCwd,
        shell: getShell(),
        timeout: timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        resolve({
          command: trimmed,
          cwd: runCwd,
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          stdout: String(stdout || '').slice(0, 12000),
          stderr: String(stderr || '').slice(0, 6000),
          durationMs: Date.now() - start,
        });
      }
    );
  });
}

export function getShellState() {
  const { ws, cwd } = ensureCwd();
  return { workspace: ws, cwd, platform: process.platform };
}

export function startBackgroundTask(command, label = '') {
  const { cwd } = ensureCwd();
  const cmd = String(command || '').trim();
  if (!cmd) throw new Error('Command is required');

  const id = crypto.randomUUID().slice(0, 8);
  const child = spawn(cmd, {
    cwd,
    shell: getShell(),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  const entry = {
    id,
    label: label || cmd.slice(0, 48),
    command: cmd,
    cwd,
    pid: child.pid || null,
    status: 'running',
    exitCode: null,
    output: '',
    startedAt: new Date().toISOString(),
    endedAt: null,
    _child: child,
  };

  const appendOut = (chunk) => {
    entry.output = (entry.output + chunk.toString('utf8')).slice(-24000);
  };
  child.stdout?.on('data', appendOut);
  child.stderr?.on('data', appendOut);

  child.on('error', (err) => {
    entry.status = 'failed';
    entry.exitCode = 1;
    entry.endedAt = new Date().toISOString();
    appendOut(`\n[error] ${err.message}\n`);
  });

  child.on('exit', (code) => {
    if (entry.status === 'running') {
      entry.status = code === 0 ? 'completed' : 'failed';
    }
    entry.exitCode = code ?? 0;
    entry.endedAt = new Date().toISOString();
  });

  tasks.set(id, entry);
  // Keep at most 25 tasks in memory (remove oldest finished)
  if (tasks.size > 25) {
    for (const [k, v] of tasks.entries()) {
      if (v.status !== 'running') {
        tasks.delete(k);
        if (tasks.size <= 25) break;
      }
    }
  }

  return serializeTask(entry);
}

function serializeTask(entry) {
  const { _child, ...pub } = entry;
  return pub;
}

export function listBackgroundTasks() {
  return Array.from(tasks.values())
    .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
    .map(serializeTask);
}

export function getBackgroundTask(id) {
  const found = tasks.get(id);
  return found ? serializeTask(found) : null;
}

export function killBackgroundTask(id) {
  const entry = tasks.get(id);
  if (!entry) return null;
  if (entry.status === 'running' && entry._child) {
    entry.status = 'stopped';
    entry.endedAt = new Date().toISOString();
    killProcessTree(entry._child);
  }
  return serializeTask(entry);
}

/** Kill a spawned shell AND its children — plain child.kill() on Windows leaves grandchildren (dev servers) orphaned. */
export function killProcessTree(child) {
  if (!child || !child.pid) {
    try { child?.kill(); } catch { /* ignore */ }
    return;
  }
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { timeout: 5000, windowsHide: true, stdio: 'ignore' });
      return;
    } catch {
      // fall through to plain kill
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // ignore
  }
}

export function killAllBackgroundTasks() {
  for (const id of tasks.keys()) {
    killBackgroundTask(id);
  }
}

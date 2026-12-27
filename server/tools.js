import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec, execFile } from 'node:child_process';
import { recordCheckpoint } from './checkpoints.js';
import { discoverAll } from './customizations.js';
import { callMcpTool, getAllConnectedMcpTools } from './mcpClient.js';
import { resolveWorkspaceDir, saveArtifactFile } from './store.js';

function safeWorkspacePath(relPath = '.') {
  const ws = resolveWorkspaceDir();
  const input = String(relPath || '.');
  const cleaned = path.isAbsolute(input) ? input : input.replace(/^[/\\]+/, '');
  const resolved = path.isAbsolute(cleaned) ? path.resolve(cleaned) : path.resolve(ws, cleaned);
  const cmpWs = process.platform === 'win32' ? ws.toLowerCase() : ws;
  const cmpRes = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  if (cmpRes !== cmpWs && !cmpRes.startsWith(cmpWs + path.sep)) {
    throw new Error(`Path "${relPath}" is outside the active workspace (${ws})`);
  }
  return resolved;
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '__pycache__']);

export function listWorkspaceFiles(subDir = '.', maxEntries = 200) {
  const ws = resolveWorkspaceDir();
  const target = safeWorkspacePath(subDir);
  if (!fs.existsSync(target)) throw new Error(`Directory not found: ${subDir}`);
  const results = [];

  function walk(dir, depth) {
    if (results.length >= maxEntries || depth > 4) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const ent of entries) {
      if (results.length >= maxEntries) break;
      if (SKIP_DIRS.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      const rel = path.relative(ws, full);
      if (ent.isDirectory()) {
        results.push({ path: rel, type: 'dir' });
        walk(full, depth + 1);
      } else {
        const stat = fs.statSync(full);
        results.push({ path: rel, type: 'file', size: stat.size });
      }
    }
  }

  walk(target, 0);
  return results;
}

export function getWorkspaceGitDiff() {
  const ws = resolveWorkspaceDir();
  return new Promise((resolve) => {
    execFile('git', ['status', '--short'], { cwd: ws, timeout: 4000, windowsHide: true }, (err, statusOut) => {
      if (err) {
        try {
          const files = listWorkspaceFiles('.', 60).filter((f) => f.type === 'file');
          resolve({
            isGitRepo: false,
            status: files.map((f) => ({ code: '•', path: f.path, size: f.size })),
            diff: '',
          });
        } catch {
          resolve({ isGitRepo: false, status: [], diff: '' });
        }
        return;
      }
      const lines = String(statusOut || '')
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter(Boolean)
        .map((l) => ({
          code: l.slice(0, 2).trim() || 'M',
          path: l.slice(3).trim(),
        }));
      execFile(
        'git',
        ['diff', '--no-color'],
        { cwd: ws, timeout: 4000, maxBuffer: 512 * 1024, windowsHide: true },
        (_e2, diffOut) => {
          resolve({
            isGitRepo: true,
            status: lines,
            diff: String(diffOut || ''),
          });
        }
      );
    });
  });
}

export function runShellInWorkspace(command, timeoutMs = 15000) {
  const ws = resolveWorkspaceDir();
  const isWin = process.platform === 'win32';
  const shell = isWin ? process.env.ComSpec || 'cmd.exe' : process.env.SHELL || '/bin/bash';
  return new Promise((resolve) => {
    const start = Date.now();
    exec(
      command,
      {
        cwd: ws,
        shell,
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        resolve({
          command,
          cwd: ws,
          exitCode: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
          stdout: String(stdout || '').slice(0, 8000),
          stderr: String(stderr || '').slice(0, 4000),
          durationMs: Date.now() - start,
        });
      }
    );
  });
}

export const CORE_TOOL_DEFINITIONS = [
  {
    name: 'list_dir',
    description: 'List files and directories inside the active workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative path inside workspace (default ".")' },
      },
    },
  },
  {
    name: 'read_file',
    description: 'Read a text file from the active workspace with line numbers.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace' },
        start_line: { type: 'number', description: 'Optional 1-indexed start line' },
        end_line: { type: 'number', description: 'Optional 1-indexed end line' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create or overwrite a file inside the active workspace.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace' },
        content: { type: 'string', description: 'Full file content to write' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'replace_in_file',
    description: 'Replace an exact target substring inside an existing workspace file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace' },
        target: { type: 'string', description: 'Exact string to replace' },
        replacement: { type: 'string', description: 'Replacement string' },
      },
      required: ['path', 'target', 'replacement'],
    },
  },
  {
    name: 'search_files',
    description: 'Search text across workspace files.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Case-insensitive text to search for' },
      },
      required: ['query'],
    },
  },
  {
    name: 'run_command',
    description: 'Execute a bash command inside the active workspace directory.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute' },
      },
      required: ['command'],
    },
  },
  {
    name: 'lookup_skill',
    description: 'Load full instructions (SKILL.md) for a discovered skill by name (progressive disclosure).',
    parameters: {
      type: 'object',
      properties: {
        skill_name: { type: 'string', description: 'Exact name of the skill to load' },
      },
      required: ['skill_name'],
    },
  },
  {
    name: 'update_steps',
    description: 'Update the live task progress checklist displayed to the user.',
    parameters: {
      type: 'object',
      properties: {
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'failed'] },
            },
            required: ['title', 'status'],
          },
        },
      },
      required: ['steps'],
    },
  },
  {
    name: 'create_artifact',
    description: 'Save a rich markdown, HTML, or code artifact visible in the right Artifacts panel.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short artifact title' },
        filename: { type: 'string', description: 'Filename such as report.md or preview.html' },
        type: { type: 'string', enum: ['markdown', 'html', 'code'], description: 'Artifact type' },
        content: { type: 'string', description: 'Full artifact content' },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'spawn_subagent',
    description: 'Delegate a focused subtask to a specialized subagent (or external agent: opencode, gemini, cline, kilo) and get its summary back.',
    parameters: {
      type: 'object',
      properties: {
        role: { type: 'string', description: 'Short role title like "Security Reviewer" or "Code Researcher"' },
        task: { type: 'string', description: 'Specific instructions for the subagent' },
        agent: {
          type: 'string',
          enum: ['builtin', 'opencode', 'gemini', 'cline', 'kilo'],
          description: 'Optional external agent backend to delegate to',
        },
      },
      required: ['role', 'task'],
    },
  },
];

export const APPROVAL_REQUIRED_TOOLS = new Set(['write_file', 'replace_in_file', 'run_command']);

export function getAllAvailableTools({ includeSubagents = true, readOnlyMode = false } = {}) {
  let base = includeSubagents
    ? CORE_TOOL_DEFINITIONS
    : CORE_TOOL_DEFINITIONS.filter((t) => t.name !== 'spawn_subagent');
  if (readOnlyMode) {
    base = base.filter((t) => !APPROVAL_REQUIRED_TOOLS.has(t.name));
  }
  const mcp = getAllConnectedMcpTools().map((m) => ({
    name: m.qualifiedName,
    description: m.description,
    parameters: m.parameters,
    _mcp: m,
  }));
  return [...base, ...mcp];
}

export async function executeTool(name, args = {}, context = {}) {
  const { convId, messageId, readOnlyMode, onSteps, onArtifact, onSubagent, onCheckpoint } = context;

  // Enforce read-only modes (Plan / Review / Ask)
  if (readOnlyMode && APPROVAL_REQUIRED_TOOLS.has(name)) {
    throw new Error(
      `Tool "${name}" is blocked in read-only mode. Switch mode to Code or Debug to modify files or run commands.`
    );
  }

  // Dynamic MCP tool dispatch
  if (name.startsWith('mcp__')) {
    const rest = name.slice(5);
    const sep = rest.indexOf('__');
    if (sep === -1) throw new Error(`Invalid MCP tool name: ${name}`);
    const serverName = rest.slice(0, sep);
    const toolName = rest.slice(sep + 2);
    const res = await callMcpTool(serverName, toolName, args);
    return {
      ok: true,
      server: serverName,
      tool: toolName,
      result: res,
    };
  }

  switch (name) {
    case 'list_dir': {
      const entries = listWorkspaceFiles(args.path || '.');
      return {
        ok: true,
        workspace: resolveWorkspaceDir(),
        entries,
      };
    }

    case 'read_file': {
      const full = safeWorkspacePath(args.path);
      if (!fs.existsSync(full)) throw new Error(`File not found: ${args.path}`);
      const content = fs.readFileSync(full, 'utf8');
      const lines = content.split(/\r?\n/);
      const start = Math.max(1, Number(args.start_line) || 1);
      const end = Math.min(lines.length, Number(args.end_line) || Math.min(lines.length, start + 250));
      const numbered = lines
        .slice(start - 1, end)
        .map((line, i) => `${start + i}: ${line}`)
        .join('\n');
      return {
        ok: true,
        path: args.path,
        totalLines: lines.length,
        range: `${start}-${end}`,
        content: numbered,
      };
    }

    case 'write_file': {
      const full = safeWorkspacePath(args.path);
      const existed = fs.existsSync(full);
      const cp = recordCheckpoint({
        convId,
        messageId,
        relPath: args.path,
        action: existed ? 'updated' : 'created',
      });
      if (cp) onCheckpoint?.(cp);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, String(args.content ?? ''), 'utf8');
      return {
        ok: true,
        path: args.path,
        action: existed ? 'updated' : 'created',
        bytes: Buffer.byteLength(String(args.content ?? ''), 'utf8'),
        checkpointId: cp?.id || null,
      };
    }

    case 'replace_in_file': {
      const full = safeWorkspacePath(args.path);
      if (!fs.existsSync(full)) throw new Error(`File not found: ${args.path}`);
      const orig = fs.readFileSync(full, 'utf8');
      if (!orig.includes(args.target)) {
        throw new Error(`Target substring not found in ${args.path}`);
      }
      const cp = recordCheckpoint({
        convId,
        messageId,
        relPath: args.path,
        action: 'replaced',
      });
      if (cp) onCheckpoint?.(cp);
      const next = orig.replace(args.target, args.replacement);
      fs.writeFileSync(full, next, 'utf8');
      return {
        ok: true,
        path: args.path,
        action: 'replaced',
        checkpointId: cp?.id || null,
      };
    }

    case 'search_files': {
      const query = String(args.query || '').toLowerCase();
      if (!query) throw new Error('Search query is required');
      const ws = resolveWorkspaceDir();
      const files = listWorkspaceFiles('.', 300).filter((f) => f.type === 'file');
      const matches = [];
      for (const f of files) {
        if (matches.length >= 60) break;
        const full = path.join(ws, f.path);
        try {
          const stat = fs.statSync(full);
          if (stat.size > 300 * 1024) continue;
          const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(query)) {
              matches.push({ path: f.path, line: i + 1, text: lines[i].trim().slice(0, 180) });
              if (matches.length >= 60) break;
            }
          }
        } catch {
          // ignore binary/unreadable files
        }
      }
      return { ok: true, query: args.query, count: matches.length, matches };
    }

    case 'run_command': {
      const res = await runShellInWorkspace(String(args.command || ''));
      return { ok: res.exitCode === 0, ...res };
    }

    case 'lookup_skill': {
      const discovered = discoverAll();
      const found = discovered.skills.find((s) => s.name === args.skill_name && s.enabled);
      if (!found) {
        const available = discovered.skills.filter((s) => s.enabled).map((s) => s.name);
        throw new Error(`Skill "${args.skill_name}" not found. Available: ${available.join(', ')}`);
      }
      return {
        ok: true,
        name: found.name,
        description: found.description,
        plugin: found.plugin,
        instructions: found.body,
      };
    }

    case 'update_steps': {
      const steps = Array.isArray(args.steps) ? args.steps : [];
      onSteps?.(steps);
      return { ok: true, stepsCount: steps.length };
    }

    case 'create_artifact': {
      const ext = args.type === 'html' ? '.html' : args.type === 'code' ? '.txt' : '.md';
      const defaultName =
        String(args.title || 'artifact')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') + ext;
      const rawArtifact = {
        id: crypto.randomUUID(),
        title: args.title || 'Artifact',
        filename: args.filename || defaultName,
        type: args.type || (String(args.filename || '').endsWith('.html') ? 'html' : 'markdown'),
        content: String(args.content || ''),
        createdAt: new Date().toISOString(),
      };
      const saved = convId ? saveArtifactFile(convId, rawArtifact) : rawArtifact;
      onArtifact?.(saved);
      return {
        ok: true,
        id: saved.id,
        title: saved.title,
        filename: saved.filename,
        type: saved.type,
      };
    }

    case 'spawn_subagent': {
      const subId = crypto.randomUUID();
      const sub = {
        id: subId,
        role: args.role || 'Specialist Subagent',
        task: args.task || '',
        status: 'running',
        startedAt: new Date().toISOString(),
        summary: '',
      };
      onSubagent?.(sub);
      // Run focused workspace inspection helper in subagent
      const files = listWorkspaceFiles('.', 40);
      const summary = await context.runSubagent?.(sub, files);
      const doneSub = {
        ...sub,
        status: 'completed',
        completedAt: new Date().toISOString(),
        summary: summary || `Inspected ${files.length} workspace items for "${sub.task}".`,
      };
      onSubagent?.(doneSub);
      return { ok: true, subagent: doneSub };
    }

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

import { activeTools, runPluginTool } from './pluginTools.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { recordCheckpoint } from './checkpoints.js';
import { discoverAll } from './customizations.js';
import { buildUnifiedDiff } from './diff.js';
import { callMcpTool, getAllConnectedMcpTools } from './mcpClient.js';
import { extractFileOutline } from './repoContext.js';
import { resolveWorkspaceDir, saveArtifactFile } from './store.js';
import {
  getBackgroundTask,
  killBackgroundTask,
  listBackgroundTasks,
  runPersistentCommand,
  startBackgroundTask,
} from './terminal.js';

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

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', '.next', '__pycache__', 'release']);

export function listWorkspaceFiles(subDir = '.', maxEntries = 250) {
  const ws = resolveWorkspaceDir();
  const target = safeWorkspacePath(subDir);
  if (!fs.existsSync(target)) throw new Error(`Directory not found: ${subDir}`);
  const results = [];

  function walk(dir, depth) {
    if (results.length >= maxEntries || depth > 5) return;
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

export function readWorkspaceFileRaw(relPath) {
  const full = safeWorkspacePath(relPath);
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`File not found: ${relPath}`);
  }
  const stat = fs.statSync(full);
  if (stat.size > 1024 * 1024) {
    throw new Error(`File too large to open in quick editor (${Math.round(stat.size / 1024)} KB)`);
  }
  return {
    path: relPath,
    size: stat.size,
    content: fs.readFileSync(full, 'utf8'),
  };
}

export function writeWorkspaceFileRaw(relPath, content, opts = {}) {
  const full = safeWorkspacePath(relPath);
  const existed = fs.existsSync(full);
  const before = existed ? fs.readFileSync(full, 'utf8') : '';
  const after = String(content ?? '');
  // Manual quick-editor saves get the same /undo checkpoint as agent edits (v1.4.0)
  let cp = null;
  if (opts.convId && existed && before !== after) {
    cp = recordCheckpoint({ convId: opts.convId, messageId: opts.messageId, relPath, action: 'updated' });
  }
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, after, 'utf8');
  return {
    ok: true,
    path: relPath,
    bytes: Buffer.byteLength(after, 'utf8'),
    checkpointId: cp?.id || null,
    ...buildUnifiedDiff(relPath, before, after),
  };
}

/**
 * Compute the unified diff a write-ish tool WOULD produce, without touching disk.
 * Used for the pre-approval diff preview so users approve concrete changes, not blind tool calls.
 * Returns null when the tool has no file-preview (or the preview cannot be computed).
 */
export function previewWriteDiff(name, args = {}) {
  try {
    if (!args.path) return null;
    const full = safeWorkspacePath(args.path);
    const existed = fs.existsSync(full) && fs.statSync(full).isFile();
    const before = existed ? fs.readFileSync(full, 'utf8') : '';
    let after = null;
    switch (name) {
      case 'write_file':
        after = String(args.content ?? '');
        break;
      case 'replace_in_file':
        if (!existed || !before.includes(args.target)) return null;
        after = before.replace(args.target, String(args.replacement ?? ''));
        break;
      case 'multi_replace_in_file': {
        if (!existed) return null;
        let next = before;
        for (const e of Array.isArray(args.edits) ? args.edits : []) {
          if (!e.target || !next.includes(e.target)) return null;
          next = next.replace(e.target, String(e.replacement ?? ''));
        }
        after = next;
        break;
      }
      case 'delete_file':
        if (!existed) return null;
        after = '';
        break;
      default:
        return null;
    }
    if (after === null || after === before) return null;
    const { diff, added, removed } = buildUnifiedDiff(args.path, before, after);
    return diff ? { diff, added, removed, path: args.path } : null;
  } catch {
    return null;
  }
}

/**
 * Parse `mcp__<server>__<tool>` where server/tool names may themselves contain underscores.
 * Matches the longest known connected server name first (v1.4.0 fix for `mcp__my_server__tool`).
 */
export function parseMcpToolName(name, knownServerNames = []) {
  if (!String(name).startsWith('mcp__')) return null;
  const sorted = [...knownServerNames].sort((a, b) => b.length - a.length);
  for (const server of sorted) {
    const prefix = `mcp__${server}__`;
    if (name.startsWith(prefix) && name.length > prefix.length) {
      return { serverName: server, toolName: name.slice(prefix.length) };
    }
  }
  const rest = name.slice(5);
  const sep = rest.indexOf('__');
  if (sep === -1) return null;
  return { serverName: rest.slice(0, sep), toolName: rest.slice(sep + 2) };
}

export function getWorkspaceGitDiff() {
  const ws = resolveWorkspaceDir();
  return new Promise((resolve) => {
    execFile('git', ['status', '--short'], { cwd: ws, timeout: 4000, windowsHide: true }, (err, statusOut) => {
      if (err) {
        try {
          const files = listWorkspaceFiles('.', 80).filter((f) => f.type === 'file');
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

export function runShellInWorkspace(command, timeoutMs = 20000) {
  return runPersistentCommand(command, { timeoutMs, useTrackedCwd: true });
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
    name: 'find_files',
    description: 'Find workspace files whose path matches a name or substring.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Filename or path substring (case-insensitive)' },
      },
      required: ['query'],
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
    name: 'get_file_outline',
    description: 'Extract classes, functions, exports, and methods with line numbers from a source file.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description: 'Create or overwrite a file inside the active workspace (records checkpoint + returns unified diff).',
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
    description: 'Replace an exact target substring inside an existing workspace file (returns unified diff).',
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
    name: 'multi_replace_in_file',
    description: 'Apply multiple exact non-overlapping replacements in a single file atomically.',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace' },
        edits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              target: { type: 'string' },
              replacement: { type: 'string' },
            },
            required: ['target', 'replacement'],
          },
        },
      },
      required: ['path', 'edits'],
    },
  },
  {
    name: 'delete_file',
    description: 'Delete a file inside the active workspace (records checkpoint so /undo can restore it).',
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Relative file path inside workspace' },
      },
      required: ['path'],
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
    name: 'get_diff',
    description: 'Inspect git status and unified diff inside the active workspace.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'run_command',
    description: 'Execute a shell command in the persistent workspace terminal (tracks cd).',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute' },
      },
      required: ['command'],
    },
  },
  {
    name: 'manage_task',
    description: 'Start, list, inspect logs, or stop long-running background shell tasks (e.g. dev servers, watchers).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['start', 'list', 'status', 'kill'] },
        command: { type: 'string', description: 'Command to run when action="start"' },
        label: { type: 'string', description: 'Optional human-readable label for the task' },
        task_id: { type: 'string', description: 'Task ID when action="status" or "kill"' },
      },
      required: ['action'],
    },
  },
  {
    name: 'list_skills',
    description: 'List all available installed skills (name, description, plugin, enabled status).',
    parameters: { type: 'object', properties: {} },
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

export const APPROVAL_REQUIRED_TOOLS = new Set([
  'write_file',
  'replace_in_file',
  'multi_replace_in_file',
  'delete_file',
  'run_command',
  'manage_task',
]);

export function getAllAvailableTools({ includeSubagents = true, readOnlyMode = false } = {}) {
  let base = includeSubagents
    ? CORE_TOOL_DEFINITIONS
    : CORE_TOOL_DEFINITIONS.filter((t) => t.name !== 'spawn_subagent');
  if (readOnlyMode) {
    base = base.filter((t) => !['write_file', 'replace_in_file', 'multi_replace_in_file', 'delete_file', 'run_command'].includes(t.name));
  }
  const mcp = getAllConnectedMcpTools().map((m) => ({
    name: m.qualifiedName,
    description: m.description,
    parameters: m.parameters,
    _mcp: m,
  }));
  const bundled = activeTools(discoverAll().plugins).map(({ name, description, parameters }) => ({ name, description, parameters }));
  return [...base, ...bundled, ...mcp];
}

export async function executeTool(name, args = {}, context = {}) {
  const { convId, messageId, readOnlyMode, onSteps, onArtifact, onSubagent, onCheckpoint } = context;

  // Enforce read-only modes (Plan / Review / Ask)
  if (
    readOnlyMode &&
    (['write_file', 'replace_in_file', 'multi_replace_in_file', 'delete_file', 'run_command'].includes(name) ||
      (name === 'manage_task' && args.action === 'start'))
  ) {
    throw new Error(
      `Tool "${name}" is blocked in read-only mode. Switch mode to Code or Debug to modify files or run commands.`
    );
  }

  if (name.startsWith('plugin_')) {
    return runPluginTool(name, args, discoverAll().plugins, {
      files: () => listWorkspaceFiles('.', 500),
      search: query => executeTool('search_files', { query }, context),
      changes: getWorkspaceGitDiff,
    });
  }

  // Dynamic MCP tool dispatch (longest known server prefix wins — names may contain underscores)
  if (name.startsWith('mcp__')) {
    const knownServers = getAllConnectedMcpTools().map((t) => t.serverName);
    const parsed = parseMcpToolName(name, knownServers);
    if (!parsed) throw new Error(`Invalid MCP tool name: ${name}`);
    const res = await callMcpTool(parsed.serverName, parsed.toolName, args);
    return { ok: true, server: parsed.serverName, tool: parsed.toolName, result: res };
  }

  switch (name) {
    case 'list_dir': {
      const entries = listWorkspaceFiles(args.path || '.');
      return { ok: true, workspace: resolveWorkspaceDir(), entries };
    }

    case 'find_files': {
      const q = String(args.query || '').toLowerCase();
      if (!q) throw new Error('query is required');
      const all = listWorkspaceFiles('.', 500).filter((f) => f.type === 'file');
      const matches = all.filter((f) => f.path.toLowerCase().includes(q)).slice(0, 60);
      return { ok: true, query: args.query, count: matches.length, matches };
    }

    case 'read_file': {
      const full = safeWorkspacePath(args.path);
      if (!fs.existsSync(full)) throw new Error(`File not found: ${args.path}`);
      const stat = fs.statSync(full);
      if (!stat.isFile()) throw new Error(`Not a file: ${args.path}`);
      if (stat.size > 1024 * 1024) {
        throw new Error(
          `File too large for read_file (${Math.round(stat.size / 1024)} KB > 1024 KB): ${args.path}. Use get_file_outline or search_files instead.`
        );
      }
      const content = fs.readFileSync(full, 'utf8');
      const lines = content.split(/\r?\n/);
      const start = Math.max(1, Number(args.start_line) || 1);
      const end = Math.min(lines.length, Number(args.end_line) || Math.min(lines.length, start + 300));
      const numbered = lines
        .slice(start - 1, end)
        .map((line, i) => `${start + i}: ${line}`)
        .join('\n');
      return {
        ok: true,
        path: args.path,
        totalLines: lines.length,
        range: `${start}-${end}`,
        truncated: end < lines.length,
        content: numbered,
      };
    }

    case 'get_file_outline': {
      const full = safeWorkspacePath(args.path);
      if (!fs.existsSync(full)) throw new Error(`File not found: ${args.path}`);
      const outline = extractFileOutline(full);
      return { ok: true, path: args.path, ...outline };
    }

    case 'write_file': {
      const full = safeWorkspacePath(args.path);
      const existed = fs.existsSync(full);
      const before = existed ? fs.readFileSync(full, 'utf8') : '';
      const after = String(args.content ?? '');
      const cp = recordCheckpoint({
        convId,
        messageId,
        relPath: args.path,
        action: existed ? 'updated' : 'created',
      });
      if (cp) onCheckpoint?.(cp);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, after, 'utf8');
      const diffInfo = buildUnifiedDiff(args.path, before, after);
      return {
        ok: true,
        path: args.path,
        action: existed ? 'updated' : 'created',
        bytes: Buffer.byteLength(after, 'utf8'),
        checkpointId: cp?.id || null,
        ...diffInfo,
      };
    }

    case 'replace_in_file': {
      const full = safeWorkspacePath(args.path);
      if (!fs.existsSync(full)) throw new Error(`File not found: ${args.path}`);
      const orig = fs.readFileSync(full, 'utf8');
      if (!orig.includes(args.target)) {
        throw new Error(`Target substring not found in ${args.path}`);
      }
      const cp = recordCheckpoint({ convId, messageId, relPath: args.path, action: 'replaced' });
      if (cp) onCheckpoint?.(cp);
      const next = orig.replace(args.target, args.replacement);
      fs.writeFileSync(full, next, 'utf8');
      const diffInfo = buildUnifiedDiff(args.path, orig, next);
      return {
        ok: true,
        path: args.path,
        action: 'replaced',
        checkpointId: cp?.id || null,
        ...diffInfo,
      };
    }

    case 'multi_replace_in_file': {
      const full = safeWorkspacePath(args.path);
      if (!fs.existsSync(full)) throw new Error(`File not found: ${args.path}`);
      const orig = fs.readFileSync(full, 'utf8');
      const edits = Array.isArray(args.edits) ? args.edits : [];
      if (edits.length === 0) throw new Error('edits array is required');
      let next = orig;
      const seenTargets = new Set();
      for (let i = 0; i < edits.length; i++) {
        const { target, replacement } = edits[i];
        if (!target) throw new Error(`Edit #${i + 1} target must be a non-empty string`);
        if (seenTargets.has(target)) {
          throw new Error(
            `Edit #${i + 1} duplicates an earlier target in ${args.path}; combine them into one replacement with more surrounding context.`
          );
        }
        seenTargets.add(target);
        if (!next.includes(target)) {
          throw new Error(`Edit #${i + 1} target substring not found in ${args.path}`);
        }
        next = next.replace(target, String(replacement ?? ''));
      }
      const cp = recordCheckpoint({ convId, messageId, relPath: args.path, action: 'multi_replaced' });
      if (cp) onCheckpoint?.(cp);
      fs.writeFileSync(full, next, 'utf8');
      const diffInfo = buildUnifiedDiff(args.path, orig, next);
      return {
        ok: true,
        path: args.path,
        action: 'multi_replaced',
        editsApplied: edits.length,
        checkpointId: cp?.id || null,
        ...diffInfo,
      };
    }

    case 'delete_file': {
      const full = safeWorkspacePath(args.path);
      if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
        throw new Error(`File not found: ${args.path}`);
      }
      const before = fs.readFileSync(full, 'utf8');
      const cp = recordCheckpoint({ convId, messageId, relPath: args.path, action: 'deleted' });
      if (cp) onCheckpoint?.(cp);
      fs.unlinkSync(full);
      const diffInfo = buildUnifiedDiff(args.path, before, '');
      return {
        ok: true,
        path: args.path,
        action: 'deleted',
        checkpointId: cp?.id || null,
        ...diffInfo,
      };
    }

    case 'search_files': {
      const query = String(args.query || '').toLowerCase();
      if (!query) throw new Error('Search query is required');
      const ws = resolveWorkspaceDir();
      const files = listWorkspaceFiles('.', 400).filter((f) => f.type === 'file');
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
          // ignore binary files
        }
      }
      return { ok: true, query: args.query, count: matches.length, matches };
    }

    case 'get_diff': {
      const info = await getWorkspaceGitDiff();
      return { ok: true, ...info };
    }

    case 'run_command': {
      const res = await runShellInWorkspace(String(args.command || ''));
      return { ok: res.exitCode === 0, ...res };
    }

    case 'manage_task': {
      const action = args.action;
      if (action === 'list') return { ok: true, tasks: listBackgroundTasks() };
      if (action === 'status') {
        const task = getBackgroundTask(args.task_id);
        if (!task) throw new Error(`Task not found: ${args.task_id}`);
        return { ok: true, task };
      }
      if (action === 'kill') {
        const task = killBackgroundTask(args.task_id);
        if (!task) throw new Error(`Task not found: ${args.task_id}`);
        return { ok: true, task };
      }
      if (action === 'start') {
        const task = startBackgroundTask(args.command, args.label);
        return { ok: true, task };
      }
      throw new Error(`Invalid manage_task action: ${action}`);
    }

    case 'list_skills': {
      const discovered = discoverAll();
      return {
        ok: true,
        count: discovered.skills.length,
        skills: discovered.skills.map((s) => ({
          name: s.name,
          description: s.description,
          plugin: s.plugin,
          source: s.source,
          enabled: s.enabled,
        })),
      };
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
      const files = listWorkspaceFiles('.', 40);
      // Give subagents real context: short excerpts of the first few small text files (v1.4.0)
      const ws = resolveWorkspaceDir();
      let excerptBudget = 12;
      for (const f of files) {
        if (excerptBudget <= 0) break;
        if (f.type !== 'file' || (f.size || 0) > 200 * 1024) continue;
        if (/\.(png|jpe?g|gif|webp|ico|exe|dll|zip|pdf|woff2?|ttf|mp[34])$/i.test(f.path)) continue;
        try {
          const text = fs.readFileSync(path.join(ws, f.path), 'utf8');
          if (text.includes('\0')) continue;
          f.excerpt = text.slice(0, 1500);
          excerptBudget--;
        } catch {
          // ignore unreadable/binary files
        }
      }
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

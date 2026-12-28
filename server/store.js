import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { normalizeFallbackRoutes, readFallbackConfig } from './routing.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');

// When packaged inside Electron (Windows .exe / macOS .app), ROOT_DIR/app.asar is read-only.
// electron/main.cjs passes AGENT_STUDIO_DATA_DIR pointing to the OS userData folder.
export const USER_DATA_ROOT = process.env.AGENT_STUDIO_DATA_DIR
  ? path.resolve(process.env.AGENT_STUDIO_DATA_DIR)
  : ROOT_DIR;

export const CONFIG_DIR = path.join(USER_DATA_ROOT, 'config');
export const DATA_DIR = path.join(USER_DATA_ROOT, 'data');
export const BUNDLED_EXTENSIONS_DIR = path.join(ROOT_DIR, 'extensions');
export const EXTENSIONS_DIR = path.join(USER_DATA_ROOT, 'extensions');
export const BUNDLED_SAMPLE_WS = path.join(ROOT_DIR, 'sample-workspace');
export const DEFAULT_WORKSPACE_DIR = path.join(USER_DATA_ROOT, 'sample-workspace');

const BRAND_FILE = path.join(CONFIG_DIR, 'brand.json');
const SETTINGS_FILE = path.join(CONFIG_DIR, 'settings.json');
const CONVS_FILE = path.join(DATA_DIR, 'conversations.json');
const HOOK_LOG_FILE = path.join(DATA_DIR, 'hook-events.json');
const ARTIFACTS_DIR = path.join(DATA_DIR, 'artifacts');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyDirRecursiveIfMissing(src, dest) {
  if (!fs.existsSync(src)) return;
  if (path.resolve(src) === path.resolve(dest)) return;
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursiveIfMissing(srcPath, destPath);
    } else if (!fs.existsSync(destPath)) {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  ensureDir(path.dirname(filePath));
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  // On Windows, renameSync over an existing file can occasionally EPERM if AV scans it; unlink fallback keeps it rock solid.
  try {
    fs.renameSync(tmp, filePath);
  } catch {
    try {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    fs.renameSync(tmp, filePath);
  }
}

ensureDir(CONFIG_DIR);
ensureDir(DATA_DIR);
ensureDir(EXTENSIONS_DIR);
ensureDir(ARTIFACTS_DIR);

// Seed starter extensions & sample workspace into writable userData dir on desktop first launch
if (path.resolve(USER_DATA_ROOT) !== path.resolve(ROOT_DIR)) {
  copyDirRecursiveIfMissing(path.join(ROOT_DIR, 'config'), CONFIG_DIR);
  copyDirRecursiveIfMissing(BUNDLED_EXTENSIONS_DIR, EXTENSIONS_DIR);
  copyDirRecursiveIfMissing(BUNDLED_SAMPLE_WS, DEFAULT_WORKSPACE_DIR);
}

export const DEFAULT_BRAND = {
  appName: 'Nasven Studio',
  shortName: 'Nasven',
  tagline: 'Vedic Science × Modular AI Agent Workspace',
  logoMark: 'N',
  accentColor: '#d97706',
  theme: 'dark',
  motifEnabled: true,
  configDirName: '.nasven',
  assistantPersona:
    "You are {appName}, a capable, careful, and helpful AI coding agent working inside the user's workspace. Use available tools to inspect files, make precise edits, run commands, load skills on demand, delegate subtasks to subagents, and create artifacts when helpful.",
  welcomeHeadline: 'What would you like to build today?',
  welcomeSubtitle:
    'Modular plugins, progressive skills, lifecycle hooks, MCP servers, and live artifacts — built by NavaSanganakah Multiventures.',
  footerText: 'NavaSanganakah Multiventures',
};

export const DEFAULT_SETTINGS = {
  provider: 'demo',
  model: 'demo-smart-agent',
  baseUrl: '',
  providerBaseUrls: {},
  fallbackEnabled: false,
  fallbackRoutes: [],
  apiKeys: {
    gemini: '',
    cloudflare: '',
    kilo: '',
    opencode: '',
    openrouter: '',
    groq: '',
    openai: '',
    anthropic: '',
    custom: '',
  },
  ollamaUrl: 'http://localhost:11434',
  temperature: 0.2,
  maxSteps: 12,
  permissionMode: 'ask',
  activeMode: 'code',
  activeAgent: 'builtin',
  workspaceDir: './sample-workspace',
  workspaces: [],
  enableHooks: true,
  enableSubagents: true,
  externalDiscovery: {
    opencode: true,
    gemini: true,
    kilocode: true,
    cline: true,
  },
  disabledPlugins: [],
  disabledSkills: [],
};

export function getBrand() {
  return { ...DEFAULT_BRAND, ...readJson(BRAND_FILE, {}) };
}

export function saveBrand(partial) {
  const current = getBrand();
  const next = {
    ...current,
    ...partial,
  };
  if (typeof next.configDirName === 'string') {
    const cleaned = next.configDirName.trim().replace(/[^a-zA-Z0-9._-]/g, '');
    next.configDirName = cleaned.startsWith('.') ? cleaned : cleaned ? `.${cleaned}` : '.myagent';
  }
  if (typeof next.accentColor === 'string' && !/^#[0-9a-fA-F]{6}$/.test(next.accentColor.trim())) {
    next.accentColor = current.accentColor;
  }
  if (!['dark', 'light', 'vedic'].includes(next.theme)) {
    next.theme = 'dark';
  }
  next.motifEnabled = next.motifEnabled !== false;
  writeJsonAtomic(BRAND_FILE, next);
  return next;
}

export function getSettingsRaw() {
  const saved = readJson(SETTINGS_FILE, {});
  const fallback = readFallbackConfig(saved);
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    apiKeys: {
      ...DEFAULT_SETTINGS.apiKeys,
      ...(saved.apiKeys || {}),
    },
    fallbackEnabled: fallback.enabled,
    fallbackRoutes: fallback.routes,
    fallbackRoutesInvalid: fallback.invalid,
    disabledPlugins: Array.isArray(saved.disabledPlugins) ? saved.disabledPlugins : [],
    disabledSkills: Array.isArray(saved.disabledSkills) ? saved.disabledSkills : [],
  };
}

export function getSettingsPublic() {
  const raw = getSettingsRaw();
  const keyStatus = {};
  for (const [k, v] of Object.entries(raw.apiKeys || {})) {
    const trimmed = String(v || '').trim();
    keyStatus[k] = {
      hasKey: trimmed.length > 0,
      last4: trimmed.length >= 4 ? trimmed.slice(-4) : '',
    };
  }
  const { apiKeys, ...rest } = raw;
  return {
    ...rest,
    apiKeyStatus: keyStatus,
    resolvedWorkspaceDir: resolveWorkspaceDir(raw.workspaceDir),
    workspaces: rememberWorkspaces(raw.workspaces, raw.workspaceDir),
    platform: process.platform,
    dataDir: USER_DATA_ROOT,
  };
}

export function saveSettings(partial) {
  const current = getSettingsRaw();
  const nextApiKeys = { ...current.apiKeys };
  if (partial.apiKeys && typeof partial.apiKeys === 'object') {
    for (const [k, v] of Object.entries(partial.apiKeys)) {
      if (v === '__CLEAR__') {
        nextApiKeys[k] = '';
      } else if (typeof v === 'string' && v.trim().length > 0) {
        nextApiKeys[k] = v.trim();
      }
    }
  }
  const next = {
    ...current,
    ...partial,
    apiKeys: nextApiKeys,
    fallbackEnabled: partial.fallbackEnabled === undefined ? current.fallbackEnabled : partial.fallbackEnabled === true,
    fallbackRoutes: normalizeFallbackRoutes(partial.fallbackRoutes ?? current.fallbackRoutes),
  };
  delete next.fallbackRoutesInvalid;
  // Treat workspace selection as an explicit settings change, preserve the old
  // workspace and bind previously unscoped chats before switching roots.
  if (Object.hasOwn(partial, 'workspaceDir')) {
    if (typeof partial.workspaceDir !== 'string' || !partial.workspaceDir.trim()) throw new Error('Choose a workspace folder path.');
    const previous = resolveWorkspaceDir(current.workspaceDir);
    const selected = resolveWorkspaceDir(partial.workspaceDir.trim());
    if (!sameWorkspace(previous, selected)) {
      const conversations = getConversations();
      const migrated = conversations.map(c => c.workspaceDir ? c : { ...c, workspaceDir: previous });
      if (migrated.some((c, index) => c !== conversations[index])) saveConversations(migrated);
    }
    next.workspaceDir = selected;
    next.workspaces = rememberWorkspaces(rememberWorkspaces(current.workspaces, previous), selected);
  } else {
    next.workspaces = rememberWorkspaces(current.workspaces, current.workspaceDir);
  }
  writeJsonAtomic(SETTINGS_FILE, next);
  return getSettingsPublic();
}

function workspacePath(inputDir) {
  const target = String(inputDir || './sample-workspace').trim() || './sample-workspace';
  let resolved = path.isAbsolute(target) ? path.resolve(target) : path.resolve(USER_DATA_ROOT, target);
  try { if (fs.existsSync(resolved)) resolved = fs.realpathSync(resolved); } catch {}
  return resolved;
}

export function sameWorkspace(a, b) {
  if (!a || !b) return false;
  const left = workspacePath(a), right = workspacePath(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function rememberWorkspaces(entries, active) {
  const paths = [...(Array.isArray(entries) ? entries.filter(value => typeof value === 'string') : []), active];
  const unique = [];
  for (const entry of paths) {
    const candidate = workspacePath(entry);
    if (!unique.some(existing => sameWorkspace(existing, candidate))) unique.push(candidate);
  }
  return unique;
}

export function resolveWorkspaceDir(inputDir) {
  const target = inputDir || getSettingsRaw().workspaceDir || './sample-workspace';
  const resolved = workspacePath(target);
  ensureDir(resolved);
  return resolved;
}

export function getConversations() {
  return readJson(CONVS_FILE, []);
}

export function saveConversations(list) {
  writeJsonAtomic(CONVS_FILE, list);
}

export function getConversation(id) {
  return getConversations().find((c) => c.id === id) || null;
}

export function getWorkspaceConversations() {
  const active = resolveWorkspaceDir();
  return getConversations().filter(c => !c.workspaceDir || sameWorkspace(c.workspaceDir, active));
}

export function getWorkspaceConversation(id) {
  return getWorkspaceConversations().find(c => c.id === id) || null;
}

export function createConversation(title = 'New Conversation') {
  const convs = getConversations();
  const now = new Date().toISOString();
  const conv = {
    id: crypto.randomUUID(),
    title,
    workspaceDir: resolveWorkspaceDir(),
    createdAt: now,
    updatedAt: now,
    messages: [],
    steps: [],
    artifacts: [],
    subagents: [],
  };
  convs.unshift(conv);
  saveConversations(convs);
  return conv;
}

export function updateConversation(id, updater) {
  const convs = getConversations();
  const idx = convs.findIndex((c) => c.id === id);
  if (idx === -1) return null;
  const updated = typeof updater === 'function' ? updater(convs[idx]) : { ...convs[idx], ...updater };
  updated.updatedAt = new Date().toISOString();
  convs[idx] = updated;
  convs.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  saveConversations(convs);
  return updated;
}

export function deleteConversation(id) {
  const convs = getConversations();
  const next = convs.filter((c) => c.id !== id);
  saveConversations(next);
  return next.length !== convs.length;
}

export function saveArtifactFile(convId, artifact) {
  const dir = path.join(ARTIFACTS_DIR, convId);
  ensureDir(dir);
  let safeName = path.basename(artifact.filename || `${artifact.id}.md`).replace(/[^a-zA-Z0-9._-]/g, '_');
  let fullPath = path.join(dir, safeName);
  // Never silently overwrite an earlier artifact with the same filename (v1.4.0)
  if (fs.existsSync(fullPath)) {
    const ext = path.extname(safeName);
    const base = safeName.slice(0, safeName.length - ext.length);
    safeName = `${base}-${String(artifact.id || '').slice(0, 8) || 'dup'}${ext}`;
    fullPath = path.join(dir, safeName);
  }
  fs.writeFileSync(fullPath, artifact.content, 'utf8');
  return { ...artifact, filename: safeName, filePath: fullPath };
}

export function getHookEvents() {
  return readJson(HOOK_LOG_FILE, []);
}

export function appendHookEvent(evt) {
  const list = getHookEvents();
  list.unshift({
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    ...evt,
  });
  writeJsonAtomic(HOOK_LOG_FILE, list.slice(0, 100));
  return list[0];
}

export function clearHookEvents() {
  writeJsonAtomic(HOOK_LOG_FILE, []);
}

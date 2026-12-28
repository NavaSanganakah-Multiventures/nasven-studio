import { catalog } from './pluginTools.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exec, execFile } from 'node:child_process';
import {
  EXTENSIONS_DIR,
  USER_DATA_ROOT,
  appendHookEvent,
  getBrand,
  getSettingsRaw,
  resolveWorkspaceDir,
  saveSettings,
} from './store.js';

function readTextSafe(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return '';
  }
}

function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function listDirs(dirPath) {
  try {
    if (!fs.existsSync(dirPath)) return [];
    return fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(dirPath, d.name));
  } catch {
    return [];
  }
}

function listFiles(dirPath, ext = '.md') {
  try {
    if (!fs.existsSync(dirPath)) return [];
    return fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((d) => d.isFile() && d.name.endsWith(ext))
      .map((d) => path.join(dirPath, d.name));
  } catch {
    return [];
  }
}

export function parseFrontmatter(content) {
  const normalized = content.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { meta: {}, body: normalized.trim() };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { meta: {}, body: normalized.trim() };
  }
  const rawMeta = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5).trim();
  const meta = {};
  for (const line of rawMeta.split('\n')) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    let val = line.slice(colon + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    meta[key] = val;
  }
  return { meta, body };
}

function getConfigRoots() {
  const brand = getBrand();
  const settings = getSettingsRaw();
  const ext = settings.externalDiscovery || {};
  const wsDir = resolveWorkspaceDir();
  const home = os.homedir();
  const customDirName = brand.configDirName || '.nasven';
  const roots = [
    { label: 'workspace', path: path.join(wsDir, customDirName), priority: 1 },
    { label: 'workspace-agents', path: path.join(wsDir, '.agents'), priority: 2 },
  ];
  if (ext.opencode !== false) {
    roots.push({ label: 'opencode-ws', path: path.join(wsDir, '.opencode'), priority: 3 });
    roots.push({ label: 'opencode-global', path: path.join(home, '.config', 'opencode'), priority: 5 });
  }
  if (ext.gemini !== false) {
    roots.push({ label: 'gemini-ws', path: path.join(wsDir, '.gemini'), priority: 3 });
  }
  if (ext.kilocode !== false) {
    roots.push({ label: 'kilocode-ws', path: path.join(wsDir, '.kilocode'), priority: 3 });
    roots.push({ label: 'kilo-ws', path: path.join(wsDir, '.kilo'), priority: 3 });
  }
  if (ext.cline !== false) {
    roots.push({ label: 'cline-ws', path: path.join(wsDir, '.cline'), priority: 3 });
  }
  roots.push({ label: 'builtin', path: EXTENSIONS_DIR, priority: 4 });

  // Deduplicate if customDirName === '.agents'
  const seen = new Set();
  return roots.filter((r) => {
    const resolved = path.resolve(r.path);
    if (seen.has(resolved)) return false;
    seen.add(resolved);
    return true;
  });
}

export function discoverAll() {
  const settings = getSettingsRaw();
  const wsDir = resolveWorkspaceDir();
  const roots = getConfigRoots();
  const disabledPlugins = new Set(settings.disabledPlugins || []);
  const disabledSkills = new Set(settings.disabledSkills || []);

  const plugins = [];
  const skillsMap = new Map();
  const rulesMap = new Map();
  const hooks = [];
  const mcpServers = {};

  // Process lowest priority first so higher priority overrides cleanly
  const orderedRoots = [...roots].sort((a, b) => b.priority - a.priority);

  for (const root of orderedRoots) {
    // 1. Standalone skills
    const skillDirs = listDirs(path.join(root.path, 'skills'));
    for (const sDir of skillDirs) {
      const skillFile = path.join(sDir, 'SKILL.md');
      if (!fs.existsSync(skillFile)) continue;
      const raw = readTextSafe(skillFile);
      const { meta, body } = parseFrontmatter(raw);
      const id = meta.name || path.basename(sDir);
      skillsMap.set(id, {
        name: id,
        description: meta.description || 'Custom skill workflow',
        body,
        raw,
        path: skillFile,
        source: root.label,
        plugin: null,
        enabled: !disabledSkills.has(id),
      });
    }

    // 2. Standalone rules
    const ruleFiles = listFiles(path.join(root.path, 'rules'), '.md');
    for (const rFile of ruleFiles) {
      const real = path.resolve(rFile);
      const raw = readTextSafe(rFile);
      const { meta, body } = parseFrontmatter(raw);
      rulesMap.set(real, {
        id: path.basename(rFile, '.md'),
        name: meta.name || path.basename(rFile),
        description: meta.description || '',
        trigger: meta.trigger || 'always_on',
        globs: meta.globs || '',
        body,
        raw,
        path: real,
        source: root.label,
        plugin: null,
      });
    }

    // 3. Standalone hooks.json
    const hooksPath = path.join(root.path, 'hooks.json');
    if (fs.existsSync(hooksPath)) {
      const parsed = readJsonSafe(hooksPath, null);
      if (parsed && Array.isArray(parsed.hooks)) {
        for (const h of parsed.hooks) {
          hooks.push({
            ...h,
            source: root.label,
            plugin: null,
            filePath: hooksPath,
          });
        }
      }
    }

    // 4. Standalone mcp_config.json
    const mcpPath = path.join(root.path, 'mcp_config.json');
    if (fs.existsSync(mcpPath)) {
      const parsed = readJsonSafe(mcpPath, null);
      const servers = parsed?.mcpServers || {};
      for (const [name, cfg] of Object.entries(servers)) {
        mcpServers[name] = {
          name,
          ...cfg,
          source: root.label,
          plugin: null,
          filePath: mcpPath,
        };
      }
    }

    // 5. Plugins (bundles of skills, rules, hooks, mcp configs)
    const pluginDirs = listDirs(path.join(root.path, 'plugins'));
    for (const pDir of pluginDirs) {
      const manifestPath = path.join(pDir, 'plugin.json');
      if (!fs.existsSync(manifestPath)) continue;
      const manifest = readJsonSafe(manifestPath, null);
      if (!manifest || !manifest.name) continue;
      const pName = manifest.name;
      const enabled = !disabledPlugins.has(pName);

      const bundledSkills = [];
      for (const sDir of listDirs(path.join(pDir, 'skills'))) {
        const sFile = path.join(sDir, 'SKILL.md');
        if (!fs.existsSync(sFile)) continue;
        const raw = readTextSafe(sFile);
        const { meta, body } = parseFrontmatter(raw);
        const id = meta.name || path.basename(sDir);
        bundledSkills.push(id);
        if (enabled) {
          skillsMap.set(id, {
            name: id,
            description: meta.description || 'Plugin skill',
            body,
            raw,
            path: sFile,
            source: root.label,
            plugin: pName,
            enabled: !disabledSkills.has(id),
          });
        }
      }

      const bundledRules = [];
      for (const rFile of listFiles(path.join(pDir, 'rules'), '.md')) {
        const real = path.resolve(rFile);
        const raw = readTextSafe(rFile);
        const { meta, body } = parseFrontmatter(raw);
        bundledRules.push(path.basename(rFile));
        if (enabled) {
          rulesMap.set(real, {
            id: `${pName}:${path.basename(rFile, '.md')}`,
            name: meta.name || path.basename(rFile),
            description: meta.description || '',
            trigger: meta.trigger || 'always_on',
            globs: meta.globs || '',
            body,
            raw,
            path: real,
            source: root.label,
            plugin: pName,
          });
        }
      }

      let bundledHooks = 0;
      const pHooksPath = path.join(pDir, 'hooks.json');
      if (fs.existsSync(pHooksPath)) {
        const parsed = readJsonSafe(pHooksPath, null);
        if (parsed && Array.isArray(parsed.hooks)) {
          bundledHooks = parsed.hooks.length;
          if (enabled) {
            for (const h of parsed.hooks) {
              hooks.push({ ...h, source: root.label, plugin: pName, filePath: pHooksPath });
            }
          }
        }
      }

      const bundledMcp = [];
      const pMcpPath = path.join(pDir, 'mcp_config.json');
      if (fs.existsSync(pMcpPath)) {
        const parsed = readJsonSafe(pMcpPath, null);
        for (const [mName, cfg] of Object.entries(parsed?.mcpServers || {})) {
          bundledMcp.push(mName);
          if (enabled) {
            mcpServers[mName] = { name: mName, ...cfg, source: root.label, plugin: pName, filePath: pMcpPath };
          }
        }
      }

      // Deduplicate plugin by name with higher priority overriding
      const existingIdx = plugins.findIndex((p) => p.name === pName);
      const entry = {
        name: pName,
        version: manifest.version || '1.0.0',
        description: manifest.description || '',
        author: manifest.author || 'Local',
        enabled,
        source: root.label,
        path: pDir,
        tools: catalog.filter(t => Array.isArray(manifest.tools) && manifest.tools.includes(t.id)).map(t => t.id),
        skills: bundledSkills,
        rules: bundledRules,
        hooksCount: bundledHooks,
        mcpServers: bundledMcp,
      };
      if (existingIdx >= 0) {
        plugins[existingIdx] = entry;
      } else {
        plugins.push(entry);
      }
    }
  }

  // 6. Top-level workspace AGENTS.md / GEMINI.md / .clinerules
  const rootRuleFiles = ['AGENTS.md', 'GEMINI.md'];
  if ((settings.externalDiscovery || {}).cline !== false) rootRuleFiles.push('.clinerules');
  for (const filename of rootRuleFiles) {
    const fPath = path.join(wsDir, filename);
    if (fs.existsSync(fPath) && fs.statSync(fPath).isFile()) {
      const real = path.resolve(fPath);
      const raw = readTextSafe(fPath);
      const { meta, body } = parseFrontmatter(raw);
      rulesMap.set(real, {
        id: filename.toLowerCase(),
        name: filename,
        description: meta.description || 'Workspace root guidelines',
        trigger: 'always_on',
        globs: '',
        body,
        raw,
        path: real,
        source: filename === '.clinerules' ? 'cline-ws' : 'workspace-root',
        plugin: null,
      });
    }
  }

  return {
    roots,
    toolCatalog: catalog,
    plugins,
    skills: Array.from(skillsMap.values()),
    rules: Array.from(rulesMap.values()),
    hooks,
    mcpServers,
  };
}

export function togglePlugin(name, enabled) {
  const settings = getSettingsRaw();
  const set = new Set(settings.disabledPlugins || []);
  if (enabled) set.delete(name);
  else set.add(name);
  return saveSettings({ disabledPlugins: Array.from(set) });
}

export function toggleSkill(name, enabled) {
  const settings = getSettingsRaw();
  const set = new Set(settings.disabledSkills || []);
  if (enabled) set.delete(name);
  else set.add(name);
  return saveSettings({ disabledSkills: Array.from(set) });
}

function isInsideAllowedRoot(targetPath, allowedRoots) {
  const resolved = path.resolve(String(targetPath || ''));
  const cmpTarget = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  return allowedRoots.some((root) => {
    const absRoot = path.resolve(root);
    const cmpRoot = process.platform === 'win32' ? absRoot.toLowerCase() : absRoot;
    return cmpTarget === cmpRoot || cmpTarget.startsWith(cmpRoot + path.sep);
  });
}

export function createSkill({ name, description, instructions, scope = 'builtin' }) {
  const safe = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  if (!safe) throw new Error('Valid skill name is required');
  const brand = getBrand();
  const baseDir =
    scope === 'workspace'
      ? path.join(resolveWorkspaceDir(), brand.configDirName || '.nasven', 'skills', safe)
      : path.join(EXTENSIONS_DIR, 'skills', safe);
  fs.mkdirSync(baseDir, { recursive: true });
  const content = `---\nname: ${safe}\ndescription: ${description || 'Custom skill workflow'}\n---\n\n${instructions || '# Instructions\n\nDescribe the steps for this skill.'}\n`;
  const filePath = path.join(baseDir, 'SKILL.md');
  fs.writeFileSync(filePath, content, 'utf8');
  return { name: safe, path: filePath };
}

export function updateSkillFile(skillPath, rawContent) {
  const allowedRoots = [EXTENSIONS_DIR, resolveWorkspaceDir()];
  if (!isInsideAllowedRoot(skillPath, allowedRoots)) {
    throw new Error('Cannot write skill outside workspace or extensions directory');
  }
  const resolved = path.resolve(skillPath);
  fs.writeFileSync(resolved, rawContent, 'utf8');
  return { path: resolved };
}

export function deleteSkillFile(skillPath) {
  const allowedRoots = [EXTENSIONS_DIR, resolveWorkspaceDir()];
  if (!isInsideAllowedRoot(skillPath, allowedRoots)) {
    throw new Error('Cannot delete skill outside workspace or extensions directory');
  }
  const resolved = path.resolve(skillPath);
  const skillDir = path.dirname(resolved);
  if (!isInsideAllowedRoot(skillDir, allowedRoots)) {
    throw new Error('Cannot delete skill directory outside allowed roots');
  }
  fs.rmSync(skillDir, { recursive: true, force: true });
  return { deleted: true };
}

export function createPlugin({ tools = [], name, description, author, skillName, skillDescription, skillInstructions, ruleContent }) {
  const safe = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-');
  if (!safe) throw new Error('Valid plugin name is required');
  const pDir = path.join(EXTENSIONS_DIR, 'plugins', safe);
  if (!Array.isArray(tools) || tools.some(id => !catalog.some(t => t.id === id))) throw new Error('Invalid plugin tools');
  if (fs.existsSync(pDir)) throw new Error('Choose a new plugin name');
  fs.mkdirSync(pDir, { recursive: true });
  const manifest = {
    tools: [...new Set(tools)],
    name: safe,
    version: '1.0.0',
    description: description || 'Custom modular plugin bundle',
    author: author || getBrand().appName,
  };
  fs.writeFileSync(path.join(pDir, 'plugin.json'), JSON.stringify(manifest, null, 2), 'utf8');
  if (skillName) {
    const sSafe = String(skillName).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    const sDir = path.join(pDir, 'skills', sSafe);
    fs.mkdirSync(sDir, { recursive: true });
    const sContent = `---\nname: ${sSafe}\ndescription: ${skillDescription || description || 'Bundled skill'}\n---\n\n${skillInstructions || `# ${sSafe}\n\nFollow this plugin workflow carefully.`}\n`;
    fs.writeFileSync(path.join(sDir, 'SKILL.md'), sContent, 'utf8');
  }
  if (ruleContent && ruleContent.trim()) {
    const rDir = path.join(pDir, 'rules');
    fs.mkdirSync(rDir, { recursive: true });
    fs.writeFileSync(path.join(rDir, `${safe}.md`), ruleContent, 'utf8');
  }
  return { name: safe, path: pDir };
}

export function deletePlugin(name) {
  const discovered = discoverAll().plugins.find((p) => p.name === name);
  if (!discovered) throw new Error('Plugin not found');
  const allowedRoots = [EXTENSIONS_DIR, resolveWorkspaceDir()];
  if (!isInsideAllowedRoot(discovered.path, allowedRoots)) {
    throw new Error('Cannot delete plugin outside allowed directories');
  }
  fs.rmSync(path.resolve(discovered.path), { recursive: true, force: true });
  return { deleted: true };
}

export function saveRule({ name, trigger = 'always_on', description = '', body = '', scope = 'builtin' }) {
  const safe = String(name || 'custom-rule')
    .trim()
    .toLowerCase()
    .replace(/\.md$/, '')
    .replace(/[^a-z0-9_-]/g, '-');
  const brand = getBrand();
  const dir =
    scope === 'workspace'
      ? path.join(resolveWorkspaceDir(), brand.configDirName || '.nasven', 'rules')
      : path.join(EXTENSIONS_DIR, 'rules');
  fs.mkdirSync(dir, { recursive: true });
  const content = `---\nname: ${safe}\ntrigger: ${trigger}\ndescription: ${description}\n---\n\n${body}\n`;
  const filePath = path.join(dir, `${safe}.md`);
  fs.writeFileSync(filePath, content, 'utf8');
  return { id: safe, path: filePath };
}

export function deleteRule(filePath) {
  const allowedRoots = [EXTENSIONS_DIR, resolveWorkspaceDir()];
  if (!isInsideAllowedRoot(filePath, allowedRoots)) {
    throw new Error('Cannot delete rule outside allowed directories');
  }
  fs.unlinkSync(path.resolve(filePath));
  return { deleted: true };
}

export { isInsideAllowedRoot };

export function getEditableHooksConfig() {
  const hooksPath = path.join(EXTENSIONS_DIR, 'hooks.json');
  return readJsonSafe(hooksPath, { hooks: [] });
}

export function saveEditableHooksConfig(config) {
  const hooksPath = path.join(EXTENSIONS_DIR, 'hooks.json');
  fs.mkdirSync(path.dirname(hooksPath), { recursive: true });
  const normalized = { hooks: Array.isArray(config?.hooks) ? config.hooks : [] };
  fs.writeFileSync(hooksPath, JSON.stringify(normalized, null, 2), 'utf8');
  return normalized;
}

export function getEditableMcpConfig() {
  const mcpPath = path.join(EXTENSIONS_DIR, 'mcp_config.json');
  return readJsonSafe(mcpPath, { mcpServers: {} });
}

export function saveEditableMcpConfig(config) {
  const mcpPath = path.join(EXTENSIONS_DIR, 'mcp_config.json');
  fs.mkdirSync(path.dirname(mcpPath), { recursive: true });
  const normalized = { mcpServers: config?.mcpServers && typeof config.mcpServers === 'object' ? config.mcpServers : {} };
  fs.writeFileSync(mcpPath, JSON.stringify(normalized, null, 2), 'utf8');
  return normalized;
}

export async function runLifecycleHooks(eventName, payload, onHookEvent) {
  const settings = getSettingsRaw();
  if (!settings.enableHooks) return [];
  const { hooks } = discoverAll();
  const matching = hooks.filter((h) => h.enabled !== false && h.event === eventName && h.command);
  const results = [];
  const isWin = process.platform === 'win32';
  const shell = isWin ? process.env.ComSpec || 'cmd.exe' : process.env.SHELL || '/bin/bash';

  for (const h of matching) {
    const start = Date.now();
    // Run relative hook script commands (like "node extensions/hooks/...") from USER_DATA_ROOT
    const cwd = h.command.includes('extensions/') || h.command.includes('extensions\\') ? USER_DATA_ROOT : resolveWorkspaceDir();
    const res = await new Promise((resolve) => {
      const options = { cwd, timeout: 5000, maxBuffer: 256 * 1024, windowsHide: true };
      const finish = (err, stdout, stderr) => {
        resolve({
          hookName: h.name || eventName,
          event: eventName,
          plugin: h.plugin,
          exitCode: err ? err.code ?? 1 : 0,
          stdout: String(stdout || '').slice(0, 600),
          stderr: String(stderr || '').slice(0, 600),
          durationMs: Date.now() - start,
        });
      };
      // The bundled audit hook should work on desktops without system Node.
      const child = process.versions.electron && h.command === 'node extensions/hooks/log-audit.mjs'
        ? execFile(process.execPath, ['extensions/hooks/log-audit.mjs'], {
            ...options, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          }, finish)
        : exec(h.command, { ...options, shell }, finish);
      child.stdin?.on('error', () => {});
      try {
        child.stdin?.write(JSON.stringify({ event: eventName, ...payload }));
        child.stdin?.end();
      } catch {
        // ignore stdin closed
      }
    });
    const logged = appendHookEvent(res);
    results.push(logged);
    onHookEvent?.(logged);
  }
  return results;
}

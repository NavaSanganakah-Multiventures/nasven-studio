import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { EXTENSIONS_DIR, DATA_DIR } from './store.js';
import { getEditableMcpConfig, saveEditableMcpConfig } from './customizations.js';

function sanitizeSlug(raw) {
  return String(raw || 'extension')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/^-+|-+$/g, '') || 'extension';
}

function parseGitHubRepoUrl(urlStr) {
  const m = String(urlStr || '').trim().match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?(?:\/.*)?$/i);
  if (!m) return null;
  return { owner: m[1], repo: m[2] };
}

function extractZipCrossPlatform(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  return new Promise((resolve, reject) => {
    // Windows 10/11, macOS, and Linux all ship `tar` with zip extraction support; fallback to PowerShell on older Windows.
    execFile('tar', ['-xf', zipPath, '-C', destDir], { timeout: 30000, windowsHide: true }, (err) => {
      if (!err) return resolve();
      if (process.platform === 'win32') {
        execFile(
          'powershell',
          ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`],
          { timeout: 30000, windowsHide: true },
          (psErr) => (psErr ? reject(psErr) : resolve())
        );
      } else {
        reject(err);
      }
    });
  });
}

function findExtensionRoot(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const visibleDirs = entries.filter((e) => e.isDirectory() && !e.name.startsWith('__'));
  const hasRootManifest =
    fs.existsSync(path.join(dir, 'plugin.json')) ||
    fs.existsSync(path.join(dir, 'gemini-extension.json')) ||
    fs.existsSync(path.join(dir, 'SKILL.md'));
  if (!hasRootManifest && visibleDirs.length === 1) {
    return path.join(dir, visibleDirs[0].name);
  }
  return dir;
}

function inspectExtensionDir(rootDir) {
  const hasPluginJson = fs.existsSync(path.join(rootDir, 'plugin.json'));
  const hasGeminiExt = fs.existsSync(path.join(rootDir, 'gemini-extension.json'));
  const hasSkillMd = fs.existsSync(path.join(rootDir, 'SKILL.md'));
  const hasHooks = fs.existsSync(path.join(rootDir, 'hooks.json'));
  const hasMcp = fs.existsSync(path.join(rootDir, 'mcp_config.json'));

  let kind = 'generic-plugin';
  let manifest = null;
  if (hasPluginJson) {
    kind = 'plugin';
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'plugin.json'), 'utf8'));
    } catch {
      manifest = {};
    }
  } else if (hasGeminiExt) {
    kind = 'gemini-extension';
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'gemini-extension.json'), 'utf8'));
    } catch {
      manifest = {};
    }
  } else if (hasSkillMd) {
    kind = 'skill';
  }

  return { kind, manifest, hasHooks, hasMcp, hasSkillMd };
}

function copyDirClean(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  const absRoot = path.resolve(src);
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    if (ent.name === '.git' || ent.name === 'node_modules') continue;
    // Skip symlinks to prevent zip-slip or arbitrary host file inclusion
    if (ent.isSymbolicLink()) continue;
    const s = path.join(src, ent.name);
    const absS = path.resolve(s);
    if (!absS.startsWith(absRoot + path.sep) && absS !== absRoot) continue;
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDirClean(s, d);
    else if (ent.isFile()) fs.copyFileSync(s, d);
  }
}

function materializeExtensionIntoPlugins(srcRoot, preferredName) {
  const info = inspectExtensionDir(srcRoot);
  const name = sanitizeSlug(info.manifest?.name || preferredName || path.basename(srcRoot));
  const securitySummary = {
    hasExecutableHooks: Boolean(info.hasHooks),
    hasMcpCommands: Boolean(info.hasMcp || info.manifest?.mcpServers),
  };

  if (info.kind === 'skill') {
    const dest = path.join(EXTENSIONS_DIR, 'skills', name);
    copyDirClean(srcRoot, dest);
    return { installedType: 'skill', name, path: dest, info, securitySummary };
  }

  const dest = path.join(EXTENSIONS_DIR, 'plugins', name);
  copyDirClean(srcRoot, dest);

  // If it's a Gemini CLI extension (`gemini-extension.json`), auto-adapt into Nasven plugin.json + mcp_config.json + rules/
  if (info.kind === 'gemini-extension') {
    const gm = info.manifest || {};
    const adaptedManifest = {
      name,
      version: gm.version || '1.0.0',
      description: gm.description || `Imported Gemini CLI extension (${name})`,
      author: gm.author || 'Gemini Extension',
    };
    fs.writeFileSync(path.join(dest, 'plugin.json'), JSON.stringify(adaptedManifest, null, 2), 'utf8');
    if (gm.mcpServers && typeof gm.mcpServers === 'object' && !fs.existsSync(path.join(dest, 'mcp_config.json'))) {
      fs.writeFileSync(
        path.join(dest, 'mcp_config.json'),
        JSON.stringify({ mcpServers: gm.mcpServers }, null, 2),
        'utf8'
      );
    }
    const geminiMd = path.join(dest, gm.contextFileName || 'GEMINI.md');
    if (fs.existsSync(geminiMd)) {
      const rulesDir = path.join(dest, 'rules');
      fs.mkdirSync(rulesDir, { recursive: true });
      fs.copyFileSync(geminiMd, path.join(rulesDir, 'extension-context.md'));
    }
  } else if (!fs.existsSync(path.join(dest, 'plugin.json'))) {
    // Wrap plain repo containing skills/ or rules/ as a plugin bundle
    fs.writeFileSync(
      path.join(dest, 'plugin.json'),
      JSON.stringify(
        {
          name,
          version: '1.0.0',
          description: `Imported extension bundle from ${name}`,
          author: 'External',
        },
        null,
        2
      ),
      'utf8'
    );
  }

  return { installedType: 'plugin', name, path: dest, info, securitySummary };
}

/**
 * Install a plugin, skill, or Gemini CLI extension directly from a GitHub repository URL via ZIP download.
 * Works on Windows even if git is NOT installed!
 */
export async function installFromGitHubUrl(repoUrl) {
  const parsed = parseGitHubRepoUrl(repoUrl);
  if (!parsed) {
    throw new Error('Please provide a valid GitHub repository URL (e.g. https://github.com/owner/repo)');
  }

  const tmpBase = path.join(DATA_DIR, 'tmp-install', `${Date.now()}-${sanitizeSlug(parsed.repo)}`);
  fs.mkdirSync(tmpBase, { recursive: true });
  const zipPath = path.join(tmpBase, 'repo.zip');
  const extractDir = path.join(tmpBase, 'extracted');

  try {
    const zipUrl = `https://codeload.github.com/${encodeURIComponent(parsed.owner)}/${encodeURIComponent(parsed.repo)}/zip/HEAD`;
    const res = await fetch(zipUrl, {
      headers: { 'User-Agent': 'Nasven-Studio-Installer/1.1' },
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) {
      throw new Error(`Could not download GitHub repo (HTTP ${res.status}). Ensure it is public.`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 25 * 1024 * 1024) {
      throw new Error('Repository archive exceeds 25 MB limit.');
    }
    fs.writeFileSync(zipPath, buf);
    await extractZipCrossPlatform(zipPath, extractDir);
    const extRoot = findExtensionRoot(extractDir);
    const installed = materializeExtensionIntoPlugins(extRoot, parsed.repo);
    return {
      ok: true,
      source: `github:${parsed.owner}/${parsed.repo}`,
      ...installed,
    };
  } finally {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

export function installFromLocalFolder(folderPath) {
  const resolved = path.resolve(String(folderPath || ''));
  if (!folderPath || !fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error('Local folder does not exist.');
  }
  const installed = materializeExtensionIntoPlugins(resolved, path.basename(resolved));
  return {
    ok: true,
    source: `local:${resolved}`,
    ...installed,
  };
}

/**
 * Scan local OS user configs from Gemini CLI, Cline, OpenCode, and Kilo Code
 * and safely import discovered MCP servers without overwriting existing entries.
 */
export function importLocalMcpConfigs() {
  const home = os.homedir();
  const candidates = [
    { label: 'gemini-cli', file: path.join(home, '.gemini', 'settings.json') },
    { label: 'cline-cli', file: path.join(home, '.cline', 'data', 'settings', 'cline_mcp_settings.json') },
    { label: 'opencode', file: path.join(home, '.config', 'opencode', 'opencode.json') },
    { label: 'kilo-code', file: path.join(home, '.kilocode', 'mcp_settings.json') },
  ];

  const current = getEditableMcpConfig();
  const merged = { ...(current.mcpServers || {}) };
  const imported = [];
  const scanned = [];

  for (const c of candidates) {
    const exists = fs.existsSync(c.file);
    scanned.push({ source: c.label, file: c.file, found: exists });
    if (!exists) continue;
    try {
      const json = JSON.parse(fs.readFileSync(c.file, 'utf8'));
      const servers = json.mcpServers || json.mcp || {};
      for (const [name, cfg] of Object.entries(servers)) {
        if (!cfg || typeof cfg !== 'object') continue;
        if (merged[name]) continue;
        if (cfg.command || cfg.url) {
          merged[name] = {
            ...(cfg.command ? { command: cfg.command, args: cfg.args || [] } : { url: cfg.url }),
            ...(cfg.env ? { env: cfg.env } : {}),
            description: `Imported from ${c.label}`,
          };
          imported.push({ name, source: c.label });
        }
      }
    } catch {
      // skip malformed config
    }
  }

  if (imported.length > 0) {
    saveEditableMcpConfig({ mcpServers: merged });
  }
  return { ok: true, scanned, imported };
}

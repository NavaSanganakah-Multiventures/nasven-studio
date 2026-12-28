import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { resolveWorkspaceDir } from './store.js';

/**
 * Inspect the active workspace stack (Node/React/Python/Go/Rust, scripts, Git branch & status)
 * so the coding agent understands the repo immediately — just like Antigravity.
 */
export function collectRepoContext() {
  const ws = resolveWorkspaceDir();
  const stacks = [];
  const scripts = {};
  let packageName = null;

  const pkgPath = path.join(ws, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      packageName = pkg.name || null;
      const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      stacks.push('Node.js');
      if (allDeps.react) stacks.push('React');
      if (allDeps.next) stacks.push('Next.js');
      if (allDeps.vite) stacks.push('Vite');
      if (allDeps.express) stacks.push('Express');
      if (allDeps.typescript) stacks.push('TypeScript');
      if (allDeps.electron) stacks.push('Electron');
      if (allDeps.tailwindcss) stacks.push('Tailwind CSS');
      Object.assign(scripts, pkg.scripts || {});
    } catch {
      // ignore malformed package.json
    }
  }
  if (fs.existsSync(path.join(ws, 'pyproject.toml')) || fs.existsSync(path.join(ws, 'requirements.txt'))) {
    stacks.push('Python');
  }
  if (fs.existsSync(path.join(ws, 'go.mod'))) stacks.push('Go');
  if (fs.existsSync(path.join(ws, 'Cargo.toml'))) stacks.push('Rust');

  let gitBranch = null;
  let dirtyCount = 0;
  try {
    gitBranch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: ws,
      timeout: 1500,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString('utf8')
      .trim();
    const st = execFileSync('git', ['status', '--short'], {
      cwd: ws,
      timeout: 1500,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString('utf8')
      .trim();
    dirtyCount = st ? st.split(/\r?\n/).length : 0;
  } catch {
    // not a git repo
  }

  let topLevel = [];
  try {
    topLevel = fs
      .readdirSync(ws, { withFileTypes: true })
      .filter((e) => !['node_modules', '.git', 'dist'].includes(e.name))
      .slice(0, 20)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  } catch {
    topLevel = [];
  }

  return {
    workspace: ws,
    packageName,
    stacks: stacks.length ? stacks : ['General'],
    scripts,
    gitBranch,
    dirtyCount,
    topLevel,
  };
}

export function formatRepoContextForPrompt() {
  const ctx = collectRepoContext();
  const lines = [
    `## Active Project Context`,
    `- Workspace: \`${ctx.workspace}\``,
    `- Detected Stack: ${ctx.stacks.join(', ')}`,
  ];
  if (ctx.packageName) lines.push(`- Package: \`${ctx.packageName}\``);
  if (ctx.gitBranch) lines.push(`- Git Branch: \`${ctx.gitBranch}\` (${ctx.dirtyCount} uncommitted changes)`);
  const scriptKeys = Object.keys(ctx.scripts).slice(0, 10);
  if (scriptKeys.length) {
    lines.push(`- Scripts: ${scriptKeys.map((k) => `\`npm run ${k}\``).join(', ')}`);
  }
  if (ctx.topLevel.length) {
    lines.push(`- Top-level: ${ctx.topLevel.map((x) => `\`${x}\``).join(', ')}`);
  }
  return lines.join('\n');
}

/**
 * Lightweight symbol outline extractor (JS/TS/Python/Go/Rust) with line numbers.
 */
export function extractFileOutline(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);
  const symbols = [];
  const patterns = [
    { kind: 'function', re: /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_$]+)/ },
    { kind: 'class', re: /^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z0-9_$]+)/ },
    { kind: 'export', re: /^\s*export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=/ },
    { kind: 'def', re: /^\s*(?:async\s+)?def\s+([A-Za-z0-9_]+)\s*\(/ },
    { kind: 'py-class', re: /^\s*class\s+([A-Za-z0-9_]+)\s*[:(]/ },
    { kind: 'go-func', re: /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z0-9_]+)\s*\(/ },
    { kind: 'go-type', re: /^\s*type\s+([A-Za-z0-9_]+)\s+(?:struct|interface)/ },
    { kind: 'rs-fn', re: /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z0-9_]+)/ },
    { kind: 'rs-struct', re: /^\s*(?:pub\s+)?(?:struct|enum|trait)\s+([A-Za-z0-9_]+)/ },
  ];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const p of patterns) {
      const m = line.match(p.re);
      if (m) {
        symbols.push({
          line: i + 1,
          kind: p.kind,
          name: m[1],
          signature: line.trim().slice(0, 100),
        });
        break;
      }
    }
    if (symbols.length >= 120) break;
  }

  return { totalLines: lines.length, symbols };
}

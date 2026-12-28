// Plugins opt into known operations. Manifests never supply executable code here.
export const catalog = [
  ['project_map', 'Map source files by directory and language, including test locations.'],
  ['impact_scan', 'Find references to a symbol, grouped by file with example lines.', 'query'],
  ['test_map', 'Locate test files and test runner configuration.'],
  ['change_report', 'Summarize Git status and diff size before reviewing changes.'],
  ['runtime_info', 'Check Node version, operating system, architecture and workspace runtime.'],
].map(([id, description, field]) => ({
  id, name: 'plugin_' + id, description,
  parameters: { type: 'object', properties: field ? { query: { type: 'string', minLength: 1 } } : {},
    required: field ? [field] : [], additionalProperties: false },
}));

export function activeTools(plugins) {
  const selected = new Set(plugins.filter(p => p.enabled).flatMap(p => p.tools || []));
  return catalog.filter(t => selected.has(t.id));
}

export async function runPluginTool(name, args, plugins, { files, search, changes }) {
  const tool = activeTools(plugins).find(t => t.name === name);
  if (!tool) throw new Error('Unknown or disabled plugin tool: ' + name);
  switch (tool.id) {
    case 'runtime_info':
      return { ok: true, node: process.version, platform: process.platform, arch: process.arch,
        runtime: process.env.NASVEN_RUNTIME === 'cloud' ? 'cloud' : 'standard' };
    case 'change_report': {
      const { isGitRepo, status, diff } = await changes();
      return { ok: true, isGitRepo, status: isGitRepo ? status.slice(0, 80) : [],
        diffCharacters: diff?.length || 0, limited: isGitRepo && status.length > 80 };
    }
    case 'impact_scan': {
      const query = String(args.query || '').trim();
      if (!query) throw new Error('Provide a symbol or search term');
      const { matches } = await search(query);
      const groups = new Map();
      for (const { path, line, text } of matches) {
        if (!groups.has(path)) groups.set(path, []);
        groups.get(path).push({ line, text });
      }
      return { ok: true, query, references: Object.fromEntries(groups), scope: 'First 60 matches in up to 400 entries, files up to 300 KB' };
    }
    default: {
      const paths = files().filter(f => f.type === 'file').map(f => f.path.replaceAll('\\','/'));
      const tests = paths.filter(p => /(^|[/.])(__tests__|tests?|spec|jest|vitest|playwright|cypress)([/.]|$)/i.test(p));
      const result = { ok: true, scope: 'First 500 workspace entries', tests: tests.slice(0, 60), testCount: tests.length };
      if (tool.id === 'test_map') return result;
      const counts = fn => {
        const totals = new Map();
        for (const p of paths) totals.set(fn(p), (totals.get(fn(p)) || 0) + 1);
        return Object.fromEntries([...totals].sort((a,b) => b[1]-a[1]).slice(0, 30));
      };
      return { ...result, fileCount: paths.length, directories: counts(p => p.includes('/') ? p.split('/')[0] : '.'),
        extensions: counts(p => p.match(/\.([^./]+)$/)?.[1] || '(none)') };
    }
  }
}

// Keep spoken replies useful even when the renderer hides fenced JSON from TTS.
export function pluginReport(name, result) {
  if (!result?.ok) return 'The tool did not complete. See the activity panel for details.';
  switch (name) {
    case 'plugin_project_map':
      return `Found ${result.fileCount} files in the scanned entries, including ${result.testCount} test or configuration files.`;
    case 'plugin_test_map':
      return `Found ${result.testCount} test or configuration files in the scanned entries.`;
    case 'plugin_change_report':
      return result.isGitRepo
        ? `Git reports ${result.limited ? 'at least ' : ''}${result.status.length} changed paths.`
        : 'Git status is unavailable for this workspace.';
    case 'plugin_runtime_info':
      return `Node ${result.node} runs on ${result.platform}, ${result.arch}.`;
    case 'plugin_impact_scan':
      return `Found matches in ${Object.keys(result.references).length} files within the search limit.`;
    default:
      return 'Tool finished. See the results in chat.';
  }
}

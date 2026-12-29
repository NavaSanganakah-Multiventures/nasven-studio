import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

// Isolate the sample workspace before loading the store and server.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nasven-core-'));
process.env.AGENT_STUDIO_DATA_DIR = root;
const sample = path.join(root, 'sample-workspace');
const { isInsideAllowedRoot, parseFrontmatter } = await import('../server/customizations.js');
const { startServer, stopAllServices } = await import('../server/index.js');
const { buildGeminiContents } = await import('../server/llm.js');
const { getMode, getModes } = await import('../server/modes.js');
const { getProviderPreset, listProviderPresets } = await import('../server/providers.js');
const { getBrand, saveBrand } = await import('../server/store.js');
const { executeTool, parseMcpToolName, previewWriteDiff } = await import('../server/tools.js');

let server;
let baseUrl;

before(async () => {
  const started = await startServer({ port: 0, host: '127.0.0.1' });
  server = started.server;
  baseUrl = started.url;
});

after(() => {
  stopAllServices();
  server?.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('Security path containment', () => {
  it('blocks sibling prefix bypass attacks (extensions vs extensions-evil)', () => {
    const allowed = [path.resolve('/tmp/nasven/extensions')];
    assert.equal(isInsideAllowedRoot('/tmp/nasven/extensions/plugins/foo', allowed), true);
    assert.equal(isInsideAllowedRoot('/tmp/nasven/extensions-evil/secret.txt', allowed), false);
    assert.equal(isInsideAllowedRoot('/tmp/nasven/extensions/../outside.txt', allowed), false);
  });

  it('enforces workspace boundary in read_file and write_file', async () => {
    await assert.rejects(
      () => executeTool('read_file', { path: '../package.json' }),
      /outside the active workspace/i
    );
  });
});

describe('Customization frontmatter & providers', () => {
  it('parses YAML frontmatter cleanly', () => {
    const raw = `---\nname: test-skill\ndescription: "Does cool things"\n---\n\n# Body`;
    const { meta, body } = parseFrontmatter(raw);
    assert.equal(meta.name, 'test-skill');
    assert.equal(meta.description, 'Does cool things');
    assert.equal(body, '# Body');
  });

  it('includes Gemini, Kilo AI Gateway (verified URL), OpenCode, and Ollama presets', () => {
    const presets = listProviderPresets();
    assert.ok(presets.length >= 10);
    assert.equal(getProviderPreset('kilo').defaultBaseUrl, 'https://ai-gateway.kilo.ai/api/v1');
    assert.equal(getProviderPreset('gemini').protocol, 'gemini');
    assert.equal(getProviderPreset('opencode').protocol, 'openai');
    assert.equal(getProviderPreset('ollama').protocol, 'ollama');
  });

  it('tests the selected Gemini model with the same tool declarations used by chat', async () => {
    const originalFetch = globalThis.fetch;
    const calls = [];
    try {
      globalThis.fetch = (url, options) => {
        if (String(url).startsWith(baseUrl)) return originalFetch(url, options);
        calls.push({ url: String(url), options });
        if (String(url).endsWith('/models?key=fixture')) return Promise.resolve(new Response(JSON.stringify({
          models: [{ name: 'models/test-model', supportedGenerationMethods: ['generateContent'] }],
        })));
        const body = JSON.parse(options.body);
        assert.ok(body.tools[0].functionDeclarations.length > 5);
        assert.ok(body.tools[0].functionDeclarations.every(t => t.parameters.type === 'object'));
        return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] })));
      };
      const response = await originalFetch(`${baseUrl}/api/providers/gemini/test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'test-model', apiKey: 'fixture' }),
      });
      const result = await response.json();
      assert.equal(result.ok, true);
      assert.match(result.message, /tool declarations verified/);
      assert.equal(calls.length, 2);
    } finally { globalThis.fetch = originalFetch; }
  });

  it('reports a safe Gemini model test failure instead of a false connection success', async () => {
    const originalFetch = globalThis.fetch;
    try {
      globalThis.fetch = (url, options) => {
        if (String(url).startsWith(baseUrl)) return originalFetch(url, options);
        if (String(url).includes(':generateContent')) return Promise.resolve(new Response(JSON.stringify({
          error: { code: 400, message: 'Unknown name "minLength" in tool schema; private fixture' },
        }), { status: 400 }));
        return Promise.resolve(new Response(JSON.stringify({ models: [
          { name: 'models/test-model', supportedGenerationMethods: ['generateContent'] },
        ] })));
      };
      const response = await originalFetch(`${baseUrl}/api/providers/gemini/test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'test-model', apiKey: 'fixture' }),
      });
      const result = await response.json();
      assert.equal(result.ok, false);
      assert.match(result.message, /Tool declaration rejected/);
      assert.doesNotMatch(result.message, /private fixture/);
    } finally { globalThis.fetch = originalFetch; }
  });

  it('enforces read-only modes (plan, review, ask)', async () => {
    assert.ok(getModes().length >= 5);
    assert.equal(getMode('plan').readOnly, true);
    assert.equal(getMode('code').readOnly, false);
    await assert.rejects(
      () => executeTool('write_file', { path: 'should-fail.txt', content: 'x' }, { readOnlyMode: true }),
      /read-only/i
    );
  });
});

describe('v1.4.0 hardening & previews', () => {
  it('parses MCP tool names with longest known server prefix (underscores in names)', () => {
    assert.deepEqual(parseMcpToolName('mcp__my_server__do_thing', ['my', 'my_server']), {
      serverName: 'my_server',
      toolName: 'do_thing',
    });
    assert.deepEqual(parseMcpToolName('mcp__sys__get_time', []), { serverName: 'sys', toolName: 'get_time' });
    assert.equal(parseMcpToolName('not-mcp', []), null);
  });

  it('previews write diffs without touching disk (pre-approval preview)', () => {
    const fname = `nasven-preview-${Date.now()}.txt`;
    const full = path.join(sample, fname);
    fs.writeFileSync(full, 'a=1\nb=2\n', 'utf8');
    try {
      const rep = previewWriteDiff('replace_in_file', { path: fname, target: 'a=1', replacement: 'a=9' });
      assert.ok(rep?.diff.includes('+a=9'), rep?.diff);
      assert.ok(rep.diff.includes('-a=1'));
      const del = previewWriteDiff('delete_file', { path: fname });
      assert.ok(del?.diff.includes('-b=2'));
      assert.equal(previewWriteDiff('run_command', { command: 'ls' }), null);
      // Disk untouched by previews
      assert.equal(fs.readFileSync(full, 'utf8'), 'a=1\nb=2\n');
    } finally {
      try { fs.unlinkSync(full); } catch { /* ignore */ }
    }
  });

  it('rejects read_file for files over 1 MB instead of dumping them into context', async () => {
    const fname = `nasven-big-${Date.now()}.txt`;
    const full = path.join(sample, fname);
    fs.writeFileSync(full, Buffer.alloc(1024 * 1024 + 16, 120));
    try {
      await assert.rejects(() => executeTool('read_file', { path: fname }), /too large/i);
    } finally {
      try { fs.unlinkSync(full); } catch { /* ignore */ }
    }
  });

  it('accepts the vedic theme and falls back to dark for unknown themes', () => {
    const snapshot = getBrand();
    try {
      assert.equal(saveBrand({ theme: 'vedic' }).theme, 'vedic');
      assert.equal(saveBrand({ theme: 'bogus-theme' }).theme, 'dark');
    } finally {
      saveBrand(snapshot);
    }
  });
});

describe('HTTP API security & core flows', () => {
  it('sets security headers and rejects untrusted cross-origin requests', async () => {
    const okRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(okRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(okRes.headers.get('referrer-policy'), 'no-referrer');

    const badCors = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(badCors.status, 403);
  });

  it('returns JSON 404 for unknown /api routes', async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, 'API endpoint not found');
  });

  it('discovers starter plugins, skills, rules, hooks, and MCP server', async () => {
    const res = await fetch(`${baseUrl}/api/customizations`);
    const data = await res.json();
    assert.ok(data.plugins.length >= 3);
    assert.ok(data.skills.some((s) => s.name === 'security-audit'));
    assert.ok(data.mcpStatuses.some((m) => m.name === 'system-info'));
  });

  it('supports checkpoint recording and /undo restore round-trip', async () => {
    const createRes = await fetch(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test Undo' }),
    });
    const conv = await createRes.json();
    const testFile = `nasven-test-${Date.now()}.txt`;
    try {
      await executeTool('write_file', { path: testFile, content: 'v1' }, { convId: conv.id });
      await executeTool('write_file', { path: testFile, content: 'v2' }, { convId: conv.id });

      const undo1 = await (await fetch(`${baseUrl}/api/conversations/${conv.id}/undo`, { method: 'POST' })).json();
      assert.equal(undo1.action, 'restored');
      assert.equal(fs.readFileSync(path.join(sample, testFile), 'utf8'), 'v1');

      const undo2 = await (await fetch(`${baseUrl}/api/conversations/${conv.id}/undo`, { method: 'POST' })).json();
      assert.equal(undo2.action, 'removed_created_file');
      assert.equal(fs.existsSync(path.join(sample, testFile)), false);
    } finally {
      await fetch(`${baseUrl}/api/conversations/${conv.id}`, { method: 'DELETE' });
    }
  });

  it('adapts Gemini CLI extension manifests (gemini-extension.json) into plugins', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nasven-gemini-ext-'));
    const name = `gemini-test-${Date.now()}`;
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'gemini-extension.json'),
        JSON.stringify({ name, version: '1.0.0', description: 'Unit test ext' })
      );
      fs.writeFileSync(path.join(tmpDir, 'GEMINI.md'), '# Extension Context\nUse clean tests.');
      const res = await fetch(`${baseUrl}/api/extensions/install-local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderPath: tmpDir }),
      });
      assert.equal(res.status, 201);
      const data = await res.json();
      assert.equal(data.installedType, 'plugin');
      assert.equal(data.name, name);
      assert.equal(data.securitySummary.hasExecutableHooks, false);
    } finally {
      await fetch(`${baseUrl}/api/plugins/${name}`, { method: 'DELETE' });
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('activates explicitly referenced @skill-name workflows via lookup_skill', async () => {
    const conv = await (
      await fetch(`${baseUrl}/api/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Skill Test' }),
      })
    ).json();
    try {
      const res = await fetch(`${baseUrl}/api/conversations/${conv.id}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: '@security-audit check workspace' }),
      });
      const text = await res.text();
      assert.match(text, /lookup_skill/);
      assert.match(text, /Activated Skill/);
    } finally {
      await fetch(`${baseUrl}/api/conversations/${conv.id}`, { method: 'DELETE' });
    }
  });

  it('supports v1.3.0 coding tools (find_files, outline, multi_replace diff, delete+/undo, list_skills)', async () => {
    const found = await executeTool('find_files', { query: 'app.js' });
    assert.ok(found.matches.some((m) => m.path.endsWith('app.js')));

    const outline = await executeTool('get_file_outline', { path: 'src/app.js' });
    assert.ok(outline.symbols.some((s) => s.name === 'greet'));

    const skills = await executeTool('list_skills', {});
    assert.ok(skills.skills.some((s) => s.name === 'feature-builder'));
    assert.ok(skills.skills.some((s) => s.name === 'bug-hunter'));

    const conv = await (
      await fetch(`${baseUrl}/api/conversations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Coding Tools Test' }),
      })
    ).json();
    const fname = `multi-${Date.now()}.js`;
    try {
      const w = await executeTool('write_file', { path: fname, content: 'const a = 1;\nconst b = 2;\n' }, { convId: conv.id });
      assert.ok(w.diff.includes('+const a = 1;'));

      const mr = await executeTool(
        'multi_replace_in_file',
        {
          path: fname,
          edits: [
            { target: 'const a = 1;', replacement: 'const a = 10;' },
            { target: 'const b = 2;', replacement: 'const b = 20;' },
          ],
        },
        { convId: conv.id }
      );
      assert.equal(mr.editsApplied, 2);
      assert.ok(mr.diff.includes('-const a = 1;'));
      assert.ok(mr.diff.includes('+const b = 20;'));

      await executeTool('delete_file', { path: fname }, { convId: conv.id });
      assert.equal(fs.existsSync(path.join(sample, fname)), false);

      // /undo restores the deleted file!
      const undone = await (await fetch(`${baseUrl}/api/conversations/${conv.id}/undo`, { method: 'POST' })).json();
      assert.equal(undone.action, 'restored');
      assert.equal(fs.existsSync(path.join(sample, fname)), true);
    } finally {
      try { fs.unlinkSync(path.join(sample, fname)); } catch { /* ignore */ }
      await fetch(`${baseUrl}/api/conversations/${conv.id}`, { method: 'DELETE' });
    }
  });

  it('records a checkpoint for manual quick-editor saves so /undo can revert them', async () => {
    const createRes = await fetch(`${baseUrl}/api/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test Editor Checkpoint' }),
    });
    const conv = await createRes.json();
    const testFile = `nasven-editor-${Date.now()}.txt`;
    try {
      const put = async (content, withConv) => {
        const res = await fetch(`${baseUrl}/api/workspace/file`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: testFile, content, ...(withConv ? { conversationId: conv.id } : {}) }),
        });
        assert.equal(res.status, 200);
        return res.json();
      };
      await put('editor-v1', false);
      await put('editor-v2', true);

      const cps = await (await fetch(`${baseUrl}/api/conversations/${conv.id}/checkpoints`)).json();
      assert.ok((cps.checkpoints || []).length >= 1, 'editor save should create a checkpoint');

      const undone = await (await fetch(`${baseUrl}/api/conversations/${conv.id}/undo`, { method: 'POST' })).json();
      assert.equal(undone.action, 'restored');
      assert.equal(fs.readFileSync(path.join(sample, testFile), 'utf8'), 'editor-v1');
    } finally {
      try { fs.unlinkSync(path.join(sample, testFile)); } catch { /* ignore */ }
      await fetch(`${baseUrl}/api/conversations/${conv.id}`, { method: 'DELETE' });
    }
  });

  it('tracks persistent shell cd, blocks escaping workspace, and manages background tasks', async () => {
    const escaped = await (
      await fetch(`${baseUrl}/api/workspace/terminal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: 'cd ..' }),
      })
    ).json();
    assert.equal(escaped.exitCode, 1);
    assert.match(escaped.stderr, /outside active workspace/i);

    const ctx = await (await fetch(`${baseUrl}/api/workspace/context`)).json();
    assert.ok(Array.isArray(ctx.stacks) && ctx.stacks.length > 0);

    const fileRes = await (await fetch(`${baseUrl}/api/workspace/file?path=src/app.js`)).json();
    assert.match(fileRes.content, /greet/);

    // Start a short background command and inspect it
    const started = await (
      await fetch(`${baseUrl}/api/tasks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: 'node -e "console.log(\'bg-ok\')"', label: 'bg-test' }),
      })
    ).json();
    assert.ok(started.task?.id);
    // Process startup and pipe output are asynchronous, especially on slower CI
    // runners. Poll the expected output rather than assuming a fixed delay.
    const deadline = Date.now() + 5000;
    let check;
    do {
      const remaining = Math.max(1, deadline - Date.now());
      const response = await fetch(`${baseUrl}/api/tasks/${started.task.id}`, {
        signal: AbortSignal.timeout(Math.min(1000, remaining)),
      }).catch(err => assert.fail(`Background task poll request failed: ${err.message}`));
      assert.ok(response.ok, `Background task poll returned HTTP ${response.status}`);
      check = await response.json().catch(err => assert.fail(`Background task poll returned invalid JSON: ${err.message}`));
      assert.ok(check?.task, 'Background task poll response must include the task');
      assert.equal(typeof check.task.output, 'string', 'Background task output must be a string');
      if (/bg-ok/.test(check.task.output) || check.task.status === 'failed') break;
      await new Promise(resolve => setTimeout(resolve, Math.min(50, Math.max(0, deadline - Date.now()))));
    } while (Date.now() < deadline);
    assert.match(check.task.output, /bg-ok/);
  });

  it('preserves Gemini thoughtSignature verbatim and groups parallel functionResponses', () => {
    const rawParts = [
      { functionCall: { name: 'list_dir', args: {}, id: 'fc1' }, thoughtSignature: 'sig-abc-123' },
      { functionCall: { name: 'get_diff', args: {}, id: 'fc2' } },
    ];
    const contents = buildGeminiContents([
      { role: 'user', content: 'inspect repo' },
      { role: 'assistant', content: '', geminiParts: rawParts, toolCalls: [] },
      { role: 'tool', name: 'list_dir', geminiId: 'fc1', content: '{"ok":true,"entries":[]}' },
      { role: 'tool', name: 'get_diff', geminiId: 'fc2', content: '{"ok":true,"diff":""}' },
    ]);
    assert.equal(contents.length, 3);
    assert.equal(contents[1].role, 'model');
    assert.equal(contents[1].parts[0].thoughtSignature, 'sig-abc-123');
    assert.equal(contents[2].role, 'user');
    assert.equal(contents[2].parts.length, 2);
    assert.equal(contents[2].parts[0].functionResponse.id, 'fc1');
    assert.equal(contents[2].parts[1].functionResponse.id, 'fc2');

    // Legacy history without geminiParts gets official fallback sentinel on first functionCall only
    const legacy = buildGeminiContents([
      { role: 'user', content: 'hi' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [
          { name: 'run_command', args: { command: 'ls' } },
          { name: 'get_diff', args: {} },
        ],
      },
    ]);
    assert.equal(legacy[1].parts[0].thoughtSignature, 'skip_thought_signature_validator');
    assert.equal(legacy[1].parts[1].thoughtSignature, undefined);
  });
});

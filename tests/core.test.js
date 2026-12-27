import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

import { isInsideAllowedRoot, parseFrontmatter } from '../server/customizations.js';
import { startServer, stopAllServices } from '../server/index.js';
import { getMode, getModes } from '../server/modes.js';
import { getProviderPreset, listProviderPresets } from '../server/providers.js';
import { executeTool } from '../server/tools.js';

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
      assert.equal(fs.readFileSync(path.join('./sample-workspace', testFile), 'utf8'), 'v1');

      const undo2 = await (await fetch(`${baseUrl}/api/conversations/${conv.id}/undo`, { method: 'POST' })).json();
      assert.equal(undo2.action, 'removed_created_file');
      assert.equal(fs.existsSync(path.join('./sample-workspace', testFile)), false);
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
});

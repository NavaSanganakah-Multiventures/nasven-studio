import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nasven-plugin-'));
process.env.AGENT_STUDIO_DATA_DIR = root;
const { getAllAvailableTools, executeTool } = await import('../server/tools.js');
const { createPlugin, togglePlugin } = await import('../server/customizations.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('bundled tools work in a fresh cloud workspace and respect read-only mode', async () => {
  const options = { readOnlyMode: true };
  const names = getAllAvailableTools(options).map(t => t.name);
  assert.equal(names.filter(n => n.startsWith('plugin_')).length, 5);
  assert.ok(!names.includes('run_command'));
  const map = await executeTool('plugin_project_map', {}, options);
  assert.ok(map.fileCount > 0);
  assert.ok((await executeTool('plugin_test_map', {}, options)).tests);
  assert.ok((await executeTool('plugin_runtime_info', {}, options)).node);
  assert.equal((await executeTool('plugin_change_report', {}, options)).ok, true);
  await assert.rejects(executeTool('plugin_impact_scan', {}, options), /symbol/);
  const matches = await executeTool('plugin_impact_scan', {query:'name'}, options);
  assert.ok(matches.references['package.json'][0].line > 0);
  assert.match(matches.references['package.json'][0].text, /name/);
});

test('bundles deduplicate tools and reject unknown operations or disabled calls', async () => {
  assert.throws(() => createPlugin({name:'bad',tools:['run_command']}), /Invalid/);
  createPlugin({name:'my-tools',tools:['impact_scan','impact_scan','test_map']});
  const names = () => getAllAvailableTools().map(t => t.name).filter(n => n.startsWith('plugin_'));
  assert.equal(names().length, 5);
  togglePlugin('coding-workbench',false);
  assert.deepEqual(names().sort(),['plugin_impact_scan','plugin_test_map']);
  await assert.rejects(executeTool('plugin_runtime_info'), /disabled/);
  togglePlugin('my-tools',false);
  assert.deepEqual(names(),[]);
});

test('demo agent executes a selected plugin through chat and returns a result', async () => {
  togglePlugin('coding-workbench', true);
  const { startServer, stopAllServices } = await import('../server/index.js');
  const { server, url } = await startServer({ port: 0 });
  try {
    const post = (path, body) => fetch(url + '/api/conversations' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const conv = await (await post('', {})).json();
    const question = await (await post('/' + conv.id + '/chat', { message: 'What does plugin_project_map do?' })).text();
    assert.doesNotMatch(question, /demo_plugin_project_map/);
    const stream = await (await post('/' + conv.id + '/chat', { message: 'Use plugin_project_map' })).text();
    assert.match(stream, /event: done/);
    assert.match(stream, /fileCount/);
    assert.match(stream, /Found [0-9]+ files in the scanned entries/);
    assert.match(stream, /demo_plugin_project_map/);
  } finally {
    stopAllServices();
    server.close();
  }
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nasven-cloud-workflows-'));
process.env.AGENT_STUDIO_DATA_DIR = root;

const { discoverAll, togglePlugin, toggleSkill } = await import('../server/customizations.js');
const { executeTool } = await import('../server/tools.js');
const { getAllConnectedMcpTools } = await import('../server/mcpClient.js');

after(() => fs.rmSync(root, { recursive: true, force: true }));

const catalog = {
  'firebase-workflows': ['firebase-local-development', 'firebase-deployment-review'],
  'cloudflare-workflows': ['cloudflare-local-worker', 'cloudflare-deployment-review'],
  'neon-workflows': ['neon-postgres-development', 'neon-migration-review'],
  'github-ci-workflows': ['github-ci-review'],
};

test('bundled workflow plugins seed into desktop data and are available through agent skills', async () => {
  const { plugins, skills } = discoverAll();
  const listed = await executeTool('list_skills');
  for (const [name, expectedSkills] of Object.entries(catalog)) {
    const plugin = plugins.find(p => p.name === name);
    assert.ok(plugin, name + ' was not discovered');
    assert.equal(plugin.enabled, true);
    assert.equal(plugin.source, 'builtin');
    assert.match(plugin.description, /Skills only/);
    assert.equal(path.relative(root, plugin.path), path.join('extensions', 'plugins', name));
    assert.deepEqual([...plugin.skills].sort(), [...expectedSkills].sort());
    assert.deepEqual(plugin.rules, []);
    assert.equal(plugin.hooksCount, 0);
    assert.deepEqual(plugin.mcpServers, []);
    for (const skillName of expectedSkills) {
      const skill = skills.find(s => s.name === skillName);
      assert.ok(skill, skillName);
      assert.equal(skill.plugin, name);
      assert.ok(listed.skills.some(s => s.name === skillName && s.plugin === name && s.enabled));
      const lookup = await executeTool('lookup_skill', { skill_name: skillName });
      assert.equal(lookup.plugin, name);
      assert.match(lookup.instructions, /Official reference:/);
      assert.match(lookup.instructions, /https:\/\//);
      assert.match(lookup.instructions, /approv|explicit|permission/i);
    }
  }
  assert.deepEqual(getAllConnectedMcpTools(), []);
});

test('plugin and skill toggles preserve workflow control without connecting', async () => {
  const plugin = 'firebase-workflows';
  const skill = catalog[plugin][0];
  togglePlugin(plugin, false);
  assert.equal(discoverAll().plugins.find(p => p.name === plugin).enabled, false);
  await assert.rejects(executeTool('lookup_skill', { skill_name: skill }), /not found/);
  togglePlugin(plugin, true);
  assert.equal((await executeTool('lookup_skill', { skill_name: skill })).ok, true);
  toggleSkill(skill, false);
  await assert.rejects(executeTool('lookup_skill', { skill_name: skill }), /not found/);
  toggleSkill(skill, true);
  assert.equal((await executeTool('lookup_skill', { skill_name: skill })).ok, true);
  assert.deepEqual(getAllConnectedMcpTools(), []);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nasven-workspaces-'));
process.env.AGENT_STUDIO_DATA_DIR = root;
const store = await import('../server/store.js');
const terminal = await import('../server/terminal.js');
const checkpoints = await import('../server/checkpoints.js');
const { runAgentTurn } = await import('../server/agent.js');
after(() => fs.rmSync(root, { recursive: true, force: true }));

test('saved folders, conversations, legacy chats, shell cwd and checkpoints stay in their workspace', async () => {
  const a = path.join(root, 'Project A'), b = path.join(root, 'Project B');
  store.saveSettings({ workspaceDir: a, enableHooks: false });
  const first = store.createConversation('A chat');
  const legacy = store.createConversation('Legacy chat');
  store.updateConversation(legacy.id, c => { const { workspaceDir, ...old } = c; return old; });
  fs.mkdirSync(path.join(a, 'subfolder'));
  fs.mkdirSync(path.join(a, "a&b's folder"));
  fs.writeFileSync(path.join(a, 'fixture.txt'), 'original');
  const checkpoint = checkpoints.recordCheckpoint({ convId: first.id, relPath: 'fixture.txt', action: 'updated' });
  assert.ok(checkpoint);
  assert.equal((await terminal.runPersistentCommand("cd \"a&b's folder\"" )).exitCode, 0);
  assert.equal((await terminal.runPersistentCommand('cd ..')).exitCode, 0);
  assert.equal((await terminal.runPersistentCommand('cd subfolder')).exitCode, 0);
  assert.equal(terminal.getShellState().cwd, path.join(store.resolveWorkspaceDir(a), 'subfolder'));

  const switched = store.saveSettings({ workspaceDir: b });
  assert.ok(fs.existsSync(b));
  assert.ok(switched.workspaces.includes(store.resolveWorkspaceDir(a)));
  assert.ok(switched.workspaces.includes(store.resolveWorkspaceDir(b)));
  assert.equal(store.getWorkspaceConversations().length, 0);
  assert.equal(store.getConversation(legacy.id).workspaceDir, store.resolveWorkspaceDir(a));
  assert.equal(terminal.getShellState().cwd, store.resolveWorkspaceDir(b));
  assert.equal(store.getWorkspaceConversation(first.id), null);
  await assert.rejects(runAgentTurn({ convId: first.id, userMessage: 'Do not run', sendEvent() {} }), /own workspace/);
  assert.throws(() => checkpoints.restoreCheckpoint(first.id, checkpoint.id), /workspace/);
  const second = store.createConversation('B chat');
  assert.deepEqual(store.getWorkspaceConversations().map(c => c.id), [second.id]);

  const blocked = await terminal.runPersistentCommand('cd "' + a + '"');
  assert.equal(blocked.exitCode, 1);
  assert.match(blocked.stderr, /Workspace selector/);
  const compound = await terminal.runPersistentCommand('cd subfolder && dir');
  assert.equal(compound.exitCode, 1);
  assert.match(compound.stderr, /separate command/);

  store.saveSettings({ workspaceDir: a });
  assert.equal(store.getWorkspaceConversation(second.id), null);
  assert.ok(store.getWorkspaceConversation(first.id));
  assert.ok(store.getWorkspaceConversation(legacy.id));
  fs.writeFileSync(path.join(a, 'fixture.txt'), 'edited');
  assert.equal(checkpoints.restoreCheckpoint(first.id, checkpoint.id).ok, true);
  assert.equal(fs.readFileSync(path.join(a, 'fixture.txt'), 'utf8'), 'original');
});

test('Windows cd /d supports quoted paths while a compound cd is not executed', () => {
  assert.deepEqual(terminal.parseDirectoryChange('cd /d "C:\\Users\\Example\\Project A"', 'win32'), {target: 'C:\\Users\\Example\\Project A'});
  assert.deepEqual(terminal.parseDirectoryChange('cd /d C:\\Example', 'win32'), {target: 'C:\\Example'});
  assert.match(terminal.parseDirectoryChange('cd /d C:\\Example && dir', 'win32').error, /separate command/);
  assert.deepEqual(terminal.parseDirectoryChange('cd /d "C:\\Example & folder"', 'win32'), { target: 'C:\\Example & folder' });
  assert.match(terminal.parseDirectoryChange('cd "one" && "two"', 'win32').error, /separate command/);
  assert.equal(terminal.parseDirectoryChange('dir', 'win32'), null);
});

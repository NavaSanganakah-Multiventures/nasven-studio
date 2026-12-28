import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { startStep, finishStep, closePendingActivity, settleCompletedTurn, hookActivity } from '../src/lib/activity.js';

// Use isolated test storage and a deterministic model stub; no real provider,
// credentials, external process or workspace writes are needed.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nasven-turn-status-'));
process.env.AGENT_STUDIO_DATA_DIR = root;
const { runAgentTurn, stopRun } = await import('../server/agent.js');
const { createConversation, getConversation, getSettingsRaw, saveSettings, updateConversation } = await import('../server/store.js');
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; fs.rmSync(root, { recursive: true, force: true }); });

function tool(name, args, id) {
  return { tool_calls: [{ id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] };
}

async function exercise(responses, { maxSteps = 12, cancelAtStep = null, previousSteps = null } = {}) {
  saveSettings({ provider: 'custom', model: 'stub', baseUrl: 'http://127.0.0.1:4101/v1', enableHooks: false,
    activeAgent: 'builtin', activeMode: 'code', permissionMode: 'ask', maxSteps });
  const conv = createConversation('Turn-status fixture');
  if (previousSteps) updateConversation(conv.id, c => ({ ...c, steps: previousSteps }));
  let calls = 0;
  const events = [];
  globalThis.fetch = async () => {
    const message = responses[calls++];
    assert.ok(message, 'unexpected additional model request');
    return new Response(JSON.stringify({ choices: [{ message }] }), { status: 200 });
  };
  try {
    await runAgentTurn({ convId: conv.id, userMessage: 'Inspect the fixture', sendEvent(event, data) {
      events.push({ event, data: structuredClone(data) });
      if (event === 'status' && data.step === cancelAtStep) stopRun(conv.id);
    } });
    return { events, calls, conversation: getConversation(conv.id) };
  } finally { globalThis.fetch = originalFetch; }
}

const terminals = (events) => events.filter(({ event }) => ['done', 'incomplete', 'error', 'stopped'].includes(event));

test('12th tool step reports incomplete, preserves results and unfinished checklist', async () => {
  const responses = [tool('update_steps', { steps: [{ title: 'Verify fixture', status: 'pending' }] }, 'plan')];
  for (let i = 1; i < 12; i++) responses.push(tool('list_dir', { path: '.' }, `read-${i}`));
  const result = await exercise(responses);
  assert.equal(result.calls, 12);
  assert.equal(result.events.filter(e => e.event === 'step_finished').length, 12);
  assert.equal(result.events.filter(e => e.event === 'tool_result').length, 12);
  const storedCalls = result.conversation.messages.flatMap(message => message.toolCalls || []);
  assert.equal(storedCalls.length, 12);
  assert.deepEqual(storedCalls, result.events.filter(e => e.event === 'tool_result').map(e => e.data.toolCall));
  assert.deepEqual(terminals(result.events).map(e => [e.event, e.data.reason]), [['incomplete', 'step_limit']]);
  assert.match(result.conversation.messages.at(-1).content, /Turn incomplete.*12-step limit/s);
  assert.match(result.conversation.messages.at(-1).content, /Verify fixture/);
});

test('a final response at step 12 ends normally without a false limit warning', async () => {
  const responses = Array.from({ length: 11 }, (_, i) => tool('list_dir', { path: '.' }, `read-${i}`));
  responses.push({ content: 'Inspection finished.' });
  const result = await exercise(responses);
  assert.equal(result.calls, 12);
  assert.deepEqual(terminals(result.events).map(e => [e.event, e.data.reason]), [['done', 'response']]);
  assert.equal(result.conversation.messages.at(-1).content, 'Inspection finished.');
});

test('a final text with an unfinished checklist is incomplete', async () => {
  const result = await exercise([tool('update_steps', { steps: [{ title: 'Verify', status: 'in_progress' }] }, 'plan'), { content: 'Partial result.' }]);
  assert.deepEqual(terminals(result.events).map(e => [e.event, e.data.reason]), [['incomplete', 'pending_tasks']]);
});

test('empty model response does not claim completion', async () => {
  const result = await exercise([{ content: '' }]);
  assert.deepEqual(terminals(result.events).map(e => [e.event, e.data.reason]), [['incomplete', 'empty_response']]);
});

test('stop produces only a stopped terminal event', async () => {
  const result = await exercise([{ content: 'Not complete' }], { cancelAtStep: 1 });
  assert.deepEqual(terminals(result.events).map(e => e.event), ['stopped']);
  assert.equal(result.calls, 0);
});

test('an earlier Activity step gets its checkmark before next step spins', () => {
  let items = startStep([], 10, entry => ({ id: 10, ...entry }));
  items = finishStep(items, 10, 'done');
  items = startStep(items, 11, entry => ({ id: 11, ...entry }));
  assert.deepEqual(items.map(e => [e.step, e.status]), [[10, 'done'], [11, 'running']]);
  items = closePendingActivity(items, 'stopped');
  assert.deepEqual(items.map(e => e.status), ['done', 'stopped']);
});

test('Activity distinguishes failed/incomplete steps and hook results', () => {
  let items = startStep([], 1, entry => ({ id: 1, ...entry }));
  items = finishStep(items, 1, 'error');
  items = startStep(items, 2, entry => ({ id: 2, ...entry }));
  assert.deepEqual(closePendingActivity(items, 'incomplete').map(e => e.status), ['error', 'incomplete']);
  assert.equal(hookActivity({ hookName: 'audit', exitCode: 0, durationMs: 8 }).status, 'done');
  assert.equal(hookActivity({ hookName: 'audit', exitCode: 0, durationMs: 8 }).detail, '8 ms');
  assert.equal(hookActivity({ hookName: 'audit', exitCode: 1 }).status, 'error');
});

test('normal terminal event settles unfinished thinking indicators but never assumes tool success', () => {
  const entries = [
    { kind: 'step', step: 1, status: 'error' },
    { kind: 'step', step: 2, status: 'running' },
    { kind: 'tool', status: 'awaiting' },
  ];
  assert.deepEqual(settleCompletedTurn(entries).map(e => e.status), ['error', 'done', 'incomplete']);
});

test('an unrelated new response is not incomplete because of an earlier checklist', async () => {
  const previousSteps = [{ title: 'Previous task', status: 'pending' }];
  const result = await exercise([{ content: 'Answer to the new question.' }], { previousSteps });
  assert.deepEqual(terminals(result.events).map(e => [e.event, e.data.reason]), [['done', 'response']]);
  assert.deepEqual(result.conversation.steps, previousSteps);
  assert.equal(result.conversation.messages.at(-1).content, 'Answer to the new question.');
});

test('agent falls back mid-turn without repeating completed tools and records actual route', async () => {
  saveSettings({ provider: 'custom', model: 'first', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: true, fallbackRoutes: [{ provider: 'groq', model: 'second' }],
    apiKeys: { groq: 'fixture' }, enableHooks: false, activeAgent: 'builtin',
    activeMode: 'code', permissionMode: 'ask', maxSteps: 4 });
  const conv = createConversation('Routing fixture'), calls = [], events = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body.model);
    if (calls.length === 1) return new Response(JSON.stringify({ choices: [{ message: tool('list_dir', { path: '.' }, 'already-ran') }] }));
    if (calls.length === 2) return new Response('rate limit', { status: 429 });
    assert.equal(body.messages.filter(m => m.role === 'tool' && m.tool_call_id === 'already-ran').length, 1);
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Finished on fallback.' } }] }));
  };
  try {
    await runAgentTurn({ convId: conv.id, userMessage: 'Inspect fixture', sendEvent(event, data) { events.push({ event, data }); } });
    assert.deepEqual(calls, ['first', 'first', 'second']);
    assert.equal(events.filter(e => e.event === 'provider_fallback').length, 1);
    assert.equal(events.filter(e => e.event === 'tool_result').length, 1);
    assert.equal(getConversation(conv.id).messages.at(-1).provider, 'groq');
    assert.equal(getConversation(conv.id).messages.at(-1).model, 'second');
    assert.equal(terminals(events).at(-1).event, 'done');
  } finally {
    globalThis.fetch = originalFetch;
    saveSettings({ fallbackEnabled: false, fallbackRoutes: [] });
  }
});

test('built-in subagent shares current turn fallback route without retrying exhausted primary', async () => {
  saveSettings({ provider: 'custom', model: 'first', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: true, fallbackRoutes: [{ provider: 'groq', model: 'second' }],
    apiKeys: { groq: 'fixture' }, enableHooks: false, activeAgent: 'builtin', enableSubagents: true,
    activeMode: 'code', permissionMode: 'ask', maxSteps: 4 });
  const conv = createConversation('Subagent routing fixture'), calls = [], events = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    calls.push(body.model);
    if (calls.length === 1) return new Response('rate limit', { status: 429 });
    if (calls.length === 2) return new Response(JSON.stringify({ choices: [{ message: tool('spawn_subagent', { role: 'Reviewer', task: 'Inspect fixture', agent: 'builtin' }, 'sub') }] }));
    if (calls.length === 3) return new Response(JSON.stringify({ choices: [{ message: { content: 'Subagent summary.' } }] }));
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Done.' } }] }));
  };
  try {
    await runAgentTurn({ convId: conv.id, userMessage: 'Inspect fixture', sendEvent(event, data) { events.push({ event, data }); } });
    assert.deepEqual(calls, ['first', 'second', 'second', 'second']);
    assert.equal(events.filter(e => e.event === 'provider_fallback').length, 1);
    assert.equal(terminals(events).at(-1).event, 'done');
    assert.equal(getConversation(conv.id).subagents.at(-1).summary, 'Subagent summary.');
  } finally {
    globalThis.fetch = originalFetch;
    saveSettings({ fallbackEnabled: false, fallbackRoutes: [] });
  }
});

test('legacy invalid fallback configuration fails closed and permits saving other settings', () => {
  const file = path.join(root, 'config', 'settings.json');
  fs.writeFileSync(file, JSON.stringify({ provider: 'custom', model: 'fixture', fallbackEnabled: true,
    fallbackRoutes: [{provider: 'unknown', model: 'fixture'}] }));
  const raw = getSettingsRaw();
  assert.equal(raw.fallbackEnabled, false);
  assert.deepEqual(raw.fallbackRoutes, []);
  assert.equal(raw.fallbackRoutesInvalid, true);
  const updated = saveSettings({ temperature: 0.4 });
  assert.equal(updated.temperature, 0.4);
  assert.equal(updated.fallbackEnabled, false);
  assert.equal(updated.fallbackRoutesInvalid, false);
});

test('explicit Continue task carries the previous incomplete checklist and rejects stale continuation IDs', async () => {
  saveSettings({provider: 'custom', model: 'stub', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: false, enableHooks: false, activeAgent: 'builtin', activeMode: 'code', permissionMode: 'ask', maxSteps: 1});
  const conv = createConversation('Continue fixture'), events = [];
  const run = async (responses, continuationId) => {
    let calls = 0;
    globalThis.fetch = async (_url, options) => {
      const body = JSON.parse(options.body);
      if (continuationId) {
        assert.match(body.messages[0].content, /Explicit task continuation/);
        assert.equal(body.messages.filter(m => m.role === 'user').at(-1).content, 'Fixture task');
      }
      const message = responses[calls++];
      assert.ok(message, 'unexpected model request');
      return new Response(JSON.stringify({ choices: [{ message }] }));
    };
    await runAgentTurn({convId: conv.id, userMessage: 'Fixture task', sendEvent(event, data) { events.push({event, data}); }, continuationId});
  };
  try {
    await run([tool('update_steps', {steps: [{title: 'Verify fixture', status: 'pending'}]}, 'checklist')]);
    const first = getConversation(conv.id).messages.at(-1);
    assert.equal(first.continuation.allowed, true);
    assert.equal(first.continuation.checklist[0].status, 'pending');
    await run([{content: 'Partial progress'}], first.id);
    const second = getConversation(conv.id).messages.at(-1);
    assert.equal(second.continuation.reason, 'pending_tasks');
    assert.equal(second.continuation.checklist[0].status, 'pending');
    assert.equal(getConversation(conv.id).messages.filter(m => m.role === 'user').at(-1).content, 'Fixture task');
    await assert.rejects(runAgentTurn({convId: conv.id, userMessage: 'Continue', sendEvent() {}, continuationId: first.id}), /no longer available/);
    saveSettings({maxSteps: 2});
    await run([tool('update_steps', {steps: [{title: 'Verify fixture', status: 'done'}]}, 'finish'), {content: 'Fixture verified'}], second.id);
    assert.equal(terminals(events).at(-1).event, 'done');
    assert.equal(getConversation(conv.id).messages.at(-1).content, 'Fixture verified');
  } finally { globalThis.fetch = originalFetch; }
});

test('repeated workspace-boundary errors stop before exhausting steps and skip remaining tool calls', async () => {
  saveSettings({provider: 'custom', model: 'stub', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: false, enableHooks: false, activeAgent: 'builtin', activeMode: 'code', permissionMode: 'auto', maxSteps: 12});
  const conv = createConversation('Blocked fixture'), events = [];
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    assert.ok(calls <= 2, 'agent should not spend more calls on repeated workspace errors');
    const message = tool('run_command', {command: 'cd ..'}, 'blocked-' + calls);
    if (calls === 2) message.tool_calls.push(...tool('list_dir', {path: '.'}, 'should-skip').tool_calls);
    return new Response(JSON.stringify({ choices: [{ message }] }));
  };
  try {
    await runAgentTurn({convId: conv.id, userMessage: 'Inspect fixture', sendEvent(event, data) { events.push({event, data}); }});
    assert.equal(calls, 2);
    const end = terminals(events).at(-1);
    assert.equal(end.event, 'incomplete');
    assert.equal(end.data.reason, 'blocked_workspace');
    assert.equal(end.data.stepsUsed, 2);
    assert.equal(events.filter(e => e.event === 'tool_start').length, 2);
    const conversation = getConversation(conv.id);
    assert.equal(conversation.messages.at(-1).continuation.allowed, false);
    assert.match(conversation.messages.at(-1).content, /Workspace selector/);
    assert.equal(conversation.messages.flatMap(m => m.toolCalls || []).at(-1).result.ok, false);
    assert.match(conversation.messages.flatMap(m => m.toolCalls || []).at(-1).result.error, /Not executed/);
  } finally { globalThis.fetch = originalFetch; }
});


test('alternating directory failure codes count together and a wrapped cd does not execute', async () => {
  saveSettings({provider: 'custom', model: 'stub', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: false, enableHooks: false, activeAgent: 'builtin', activeMode: 'code', permissionMode: 'auto', maxSteps: 12});
  const conv = createConversation('Alternating directory fixture'), events = [];
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    assert.ok(calls <= 2);
    const command = calls === 1 ? 'cd ..' : '(cd missing-fixture && pwd)';
    return new Response(JSON.stringify({choices: [{message: tool('run_command', {command}, 'directory-' + calls)}]}));
  };
  try {
    await runAgentTurn({convId: conv.id, userMessage: 'Inspect fixture', sendEvent(event, data) { events.push({event, data}); }});
    assert.equal(calls, 2);
    assert.equal(terminals(events).at(-1).data.reason, 'blocked_workspace');
    const results = getConversation(conv.id).messages.flatMap(m => m.toolCalls || []).map(tc => tc.result.errorCode);
    assert.deepEqual(results, ['WORKSPACE_OUTSIDE', 'DIRECTORY_COMMAND_INVALID']);
  } finally { globalThis.fetch = originalFetch; }
});

test('a quota failure after a completed tool persists resumable evidence without automatic retry', async () => {
  saveSettings({ provider: 'custom', model: 'stub', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: false, fallbackRoutes: [], enableHooks: false, activeAgent: 'builtin',
    activeMode: 'code', permissionMode: 'ask', maxSteps: 4 });
  const conv = createConversation('Quota interrupted task');
  const events = [];
  let calls = 0;
  globalThis.fetch = async (_url, options) => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ choices: [{ message: tool('update_steps', {
      steps: [{ title: 'Complete fixture', status: 'pending' }],
    }, 'plan-once') }] }));
    if (calls === 2) return new Response(JSON.stringify({ error: { code: 'rate_limit_exceeded', message: 'private upstream content' } }), { status: 429 });
    const body = JSON.parse(options.body);
    assert.equal(body.messages.filter(m => m.role === 'tool' && m.tool_call_id === 'plan-once').length, 1);
    return new Response(JSON.stringify({ choices: [{ message: { content: 'Task resumed.' } }] }));
  };
  try {
    await runAgentTurn({ convId: conv.id, userMessage: 'Inspect once', sendEvent(event, data) { events.push({ event, data: structuredClone(data) }); } });
    assert.equal(calls, 2);
    assert.equal(terminals(events).at(-1).event, 'error');
    const stored = getConversation(conv.id), note = stored.messages.at(-1);
    assert.equal(note.statusNote, true);
    assert.match(note.content, /HTTP 429/);
    assert.match(note.content, /Continue task/);
    assert.doesNotMatch(note.content, /private upstream content/);
    assert.equal(note.continuation.allowed, true);
    assert.equal(note.continuation.checklist[0].title, 'Complete fixture');
    assert.equal(terminals(events).at(-1).data.conversation.messages.at(-1).id, note.id);
    await runAgentTurn({ convId: conv.id, userMessage: 'Continue task', continuationId: note.id, sendEvent(event, data) { events.push({ event, data }); } });
    assert.equal(calls, 3);
    assert.equal(events.filter(e => e.event === 'tool_result').length, 1);
  } finally { globalThis.fetch = originalFetch; }
});

test('authentication failure is recorded but is not eligible for immediate continuation', async () => {
  saveSettings({ provider: 'custom', model: 'stub', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: false, fallbackRoutes: [], enableHooks: false, activeAgent: 'builtin',
    activeMode: 'code', permissionMode: 'ask', maxSteps: 4 });
  const conv = createConversation('Authentication error');
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'do not display' } }), { status: 401 });
  try {
    await runAgentTurn({ convId: conv.id, userMessage: 'Inspect', sendEvent() {} });
    const note = getConversation(conv.id).messages.at(-1);
    assert.match(note.content, /HTTP 401/);
    assert.equal(note.continuation.allowed, false);
    assert.doesNotMatch(note.content, /do not display/);
  } finally { globalThis.fetch = originalFetch; }
});

test('a stop request keeps the turn gate locked until the ongoing request settles', async () => {
  saveSettings({ provider: 'custom', model: 'stub', baseUrl: 'http://127.0.0.1:4101/v1',
    fallbackEnabled: false, fallbackRoutes: [], enableHooks: false, activeAgent: 'builtin',
    activeMode: 'code', permissionMode: 'ask', maxSteps: 4 });
  const first = createConversation('First turn'), second = createConversation('Second turn');
  let release, enter;
  const entered = new Promise(resolve => { enter = resolve; });
  const delayed = new Promise(resolve => { release = resolve; });
  const events = [];
  globalThis.fetch = async () => { enter(); await delayed; return new Response(JSON.stringify({ choices: [{ message: { content: 'Late provider response.' } }] })); };
  const turn = runAgentTurn({ convId: first.id, userMessage: 'Wait', sendEvent(event, data) { events.push({ event, data }); } });
  try {
    await entered;
    assert.equal(stopRun(first.id), true);
    await assert.rejects(runAgentTurn({ convId: second.id, userMessage: 'Do not overlap', sendEvent() {} }), /current agent turn/);
    await assert.rejects(runAgentTurn({ convId: first.id, userMessage: 'Do not replace', sendEvent() {} }), /current agent turn/);
    assert.equal(getConversation(second.id).messages.length, 0);
    release();
    await turn;
    assert.deepEqual(terminals(events).map(e => e.event), ['stopped']);
    globalThis.fetch = originalFetch;
    saveSettings({ provider: 'demo', model: 'demo-smart-agent' });
    await runAgentTurn({ convId: second.id, userMessage: 'Hello', sendEvent() {} });
    assert.ok(getConversation(second.id).messages.length);
  } finally { release(); await turn; globalThis.fetch = originalFetch; }
});

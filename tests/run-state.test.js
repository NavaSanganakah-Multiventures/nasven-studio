import assert from 'node:assert/strict';
import { test } from 'node:test';
import { beginNavigation, beginTurn, canStartWorkspaceAction, updateRunConversation } from '../src/lib/run-state.js';

test('all conversation navigation entry points see the live ref while a turn is active or stopping', () => {
  const run = { current: null }, navigation = { current: false }, workspace = { current: false };
  // Shortcut event is registered while idle, but reads current refs when invoked.
  const shortcut = () => beginNavigation(run, navigation, workspace);
  const palette = () => beginNavigation(run, navigation, workspace);
  const turn = beginTurn(run, navigation, workspace, 'first');
  assert.ok(turn);
  assert.equal(shortcut(), false);
  assert.equal(palette(), false);
  turn.stopRequested = true;
  assert.equal(canStartWorkspaceAction(run, navigation, workspace), false);
  assert.equal(beginTurn(run, navigation, workspace, 'other'), null);
  run.current = null;
  assert.equal(shortcut(), true);
  assert.equal(palette(), false);
  assert.equal(beginTurn(run, navigation, workspace, 'other'), null);
  navigation.current = false;
  workspace.current = true;
  assert.equal(shortcut(), false);
});

test('stream updates belong only to their originating conversation', () => {
  const run = { conversationId: 'first' };
  const first = { id: 'first', messages: [] };
  const second = { id: 'second', messages: [] };
  const update = c => ({ ...c, messages: ['result'] });
  assert.deepEqual(updateRunConversation(first, run, update), { ...first, messages: ['result'] });
  assert.equal(updateRunConversation(second, run, update), second);
  assert.equal(updateRunConversation(null, run, update), null);
});

test('invalid or missing run arguments safely preserve the prior conversation', () => {
  const previous = { id: 'first', messages: [] };
  const update = () => assert.fail('invalid update must not run');
  assert.equal(updateRunConversation(previous, null, update), previous);
  assert.equal(updateRunConversation(previous, {}, update), previous);
  assert.equal(updateRunConversation(previous, { conversationId: 'first' }, null), previous);
  assert.equal(updateRunConversation(null, null, update), null);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createEditorSession, editorSessionFor, hasUnsavedEditorWork, isDraftDirty } from '../src/lib/editor-session.js';

function load(session, name, content) {
  const ticket = session.beginOpen(name, () => true);
  assert.notEqual(ticket, null);
  assert.equal(session.finishOpen(ticket, { path: name, content }), true);
}

test('dirty draft remains across inspector unmount and workspace switches but is isolated by root', () => {
  const sessions = new Map();
  const first = editorSessionFor(sessions, 'workspace-A');
  load(first, 'file.js', 'original A');
  first.edit('draft A');
  const second = editorSessionFor(sessions, 'workspace-B');
  load(second, 'file.js', 'original B');
  assert.equal(second.getSnapshot().content, 'original B');
  assert.equal(editorSessionFor(sessions, 'workspace-A').getSnapshot().content, 'draft A');
  assert.equal(hasUnsavedEditorWork(sessions), true);
  assert.equal(first.close(() => false), false);
  assert.equal(first.getSnapshot().content, 'draft A');
  assert.equal(first.close(() => true), true);
  assert.equal(hasUnsavedEditorWork(sessions), false);
});

test('switching files prompts for dirty content and preserves it if new read fails', () => {
  const session = createEditorSession();
  load(session, 'a.js', 'original');
  session.edit('unsaved');
  assert.equal(session.beginOpen('b.js', () => false), null);
  assert.equal(session.getSnapshot().content, 'unsaved');
  const next = session.beginOpen('b.js', () => true);
  assert.equal(session.getSnapshot().loading, true);
  assert.equal(session.edit('accidental write during load'), false);
  assert.equal(session.failOpen(next), true);
  assert.equal(isDraftDirty(session.getSnapshot()), true);
  assert.equal(session.getSnapshot().content, 'unsaved');
});

test('reverse-order file responses cannot replace the latest selected file or a closed draft', () => {
  const session = createEditorSession();
  const first = session.beginOpen('a.js');
  const second = session.beginOpen('b.js');
  assert.equal(session.finishOpen(second, { path: 'b.js', content: 'latest' }), true);
  assert.equal(session.finishOpen(first, { path: 'a.js', content: 'stale' }), false);
  assert.equal(session.getSnapshot().path, 'b.js');
  const third = session.beginOpen('c.js');
  assert.equal(session.close(), true);
  assert.equal(session.finishOpen(third, { path: 'c.js', content: 'stale' }), false);
  assert.equal(session.getSnapshot().path, '');
});

test('save snapshot blocks accidental switches and marks clean only on successful save', () => {
  const session = createEditorSession();
  load(session, 'a.js', 'original');
  session.edit('draft');
  const ticket = session.beginSave();
  assert.deepEqual(ticket, { path: 'a.js', content: 'draft' });
  assert.equal(session.beginSave(), null);
  assert.equal(session.beginOpen('b.js', () => true), null);
  assert.equal(session.close(() => true), false);
  assert.equal(session.edit('changed while saving'), false);
  assert.equal(session.finishSave(ticket, false), true);
  assert.equal(isDraftDirty(session.getSnapshot()), true);
  const retry = session.beginSave();
  assert.equal(session.finishSave(ticket, true), false);
  assert.equal(session.finishSave(retry, true), true);
  assert.equal(isDraftDirty(session.getSnapshot()), false);
});

test('dirty open file requires confirmation before a checkpoint reload', () => {
  const session = createEditorSession();
  load(session, 'a.js', 'original');
  session.edit('draft');
  assert.equal(session.beginOpen('a.js', () => true), null, 'reselecting same file does not discard draft');
  assert.equal(session.beginOpen('a.js', () => false, true), null);
  const undo = session.beginOpen('a.js', () => true, true);
  assert.equal(session.finishOpen(undo, { path: 'a.js', content: 'restored' }), true);
  assert.equal(session.getSnapshot().content, 'restored');
  assert.equal(isDraftDirty(session.getSnapshot()), false);
});

test('workspace switch lease preserves dirty drafts and prevents file actions throughout transition', () => {
  const session = createEditorSession();
  load(session, 'a.js', 'original');
  session.edit('draft');
  const lease = session.beginExclusive();
  assert.ok(lease);
  assert.equal(session.beginSave(), null);
  assert.equal(session.beginOpen('b.js', () => true), null);
  assert.equal(session.edit('during switch'), false);
  assert.equal(session.close(() => true), false);
  assert.equal(session.beginExclusive(), null);
  assert.equal(session.finishExclusive({}, { clear: true }), false);
  assert.equal(session.finishExclusive(lease), true);
  assert.equal(session.getSnapshot().content, 'draft');
  assert.equal(isDraftDirty(session.getSnapshot()), true);
});

test('undo holds exclusive lock, reconciles only matching file, and preserves draft on failure', () => {
  const session = createEditorSession();
  load(session, 'a.js', 'original');
  session.edit('draft');
  assert.equal(session.beginExclusive({ requireClean: true }), null);
  const attempt = session.beginExclusive({ requireClean: true, confirmDiscard: () => true });
  assert.ok(attempt);
  assert.equal(session.beginSave(), null);
  assert.equal(session.edit('late edit'), false);
  assert.equal(session.finishExclusive(attempt), true);
  assert.equal(session.getSnapshot().content, 'draft');
  const retry = session.beginExclusive({ requireClean: true, confirmDiscard: () => true });
  assert.equal(session.finishExclusive(retry, { file: { path: 'a.js', content: 'reverted' } }), true);
  assert.equal(session.getSnapshot().content, 'reverted');
  assert.equal(isDraftDirty(session.getSnapshot()), false);
  const undo = session.beginExclusive({ requireClean: true });
  assert.equal(session.beginSave(), null);
  assert.equal(session.finishExclusive(undo, { clear: true }), true);
  assert.equal(session.getSnapshot().path, '');
  assert.equal(session.getSnapshot().locked, false);
});

test('exclusive operation cannot start during an existing save or read', () => {
  const session = createEditorSession();
  const read = session.beginOpen('a.js');
  assert.equal(session.beginExclusive(), null);
  session.finishOpen(read, { path: 'a.js', content: 'original' });
  session.edit('draft');
  const save = session.beginSave();
  assert.equal(session.beginExclusive(), null);
  session.finishSave(save, true);
  assert.ok(session.beginExclusive());
});

test('save is blocked during an outstanding file read and allowed after it settles', () => {
  const session = createEditorSession();
  load(session, 'a.js', 'original');
  session.edit('draft');
  const read = session.beginOpen('b.js', () => true);
  assert.equal(session.beginSave(), null);
  session.failOpen(read);
  assert.deepEqual(session.beginSave(), { path: 'a.js', content: 'draft' });
});

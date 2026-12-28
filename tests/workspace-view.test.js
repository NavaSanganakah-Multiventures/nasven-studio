import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterConversations, summarizeWorkspace } from '../src/lib/workspace-view.js';

test('conversation search is case insensitive without modifying history', () => {
  const history = [{ title: 'Design review' }, { title: 'Backend work' }];
  assert.deepEqual(filterConversations(history, ' REVIEW '), [history[0]]);
  assert.deepEqual(filterConversations(history, ''), history);
  assert.equal(history.length, 2);
});
test('overview counts only recorded checklist items and active events', () => {
  const log = [{ id: 1, status: 'done' }, { id: 2, status: 'running' }, { id: 3, status: 'awaiting' }, { id: 4, status: 'error' }];
  assert.deepEqual(summarizeWorkspace({ steps: [{ status: 'done' }, { status: 'pending' }], artifacts: [{}], subagents: [] }, log), {
    done: 1, total: 2, artifacts: 1, subagents: 0, active: 2, recent: [log[3], log[2], log[1]],
  });
  assert.equal(summarizeWorkspace(null).total, 0);
});

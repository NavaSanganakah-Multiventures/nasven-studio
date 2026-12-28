import test from 'node:test';
import assert from 'node:assert/strict';
import { voicePrompt, turnReport } from '../src/lib/voice.js';

test('spoken tasks preserve Hindi and skill mentions', () => {
  assert.equal(voicePrompt('  जाँच करो ', 'review'), '@review जाँच करो');
  assert.equal(voicePrompt('test', ''), 'test');
});
test('speech is scoped to the latest user turn', () => {
  const messages = [{role:'assistant',content:'old'}, {role:'user',content:'task'}];
  assert.equal(turnReport(messages), '');
  messages.push({role:'assistant',content:'**Done**\n```js\ncode\n```'}, {role:'tool',content:'log'});
  assert.equal(turnReport(messages), 'Done');
  assert.equal(turnReport(messages,true), 'Turn incomplete. Done');
});
test('long reports stay bounded', () => {
  assert.match(turnReport([{role:'assistant',content:'x'.repeat(800)}]), /See chat/);
});

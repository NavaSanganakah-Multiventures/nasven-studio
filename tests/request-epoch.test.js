import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequestEpoch } from '../src/lib/request-epoch.js';

test('previous provider response is ignored after provider selection changes, even when switching back', () => {
  const requests = createRequestEpoch();
  const providerA = requests.begin();
  requests.invalidate(); // A → B
  requests.invalidate(); // B → A
  const secondA = requests.begin();
  assert.equal(requests.isCurrent(providerA), false);
  assert.equal(requests.isCurrent(secondA), true);
});

test('new request and settings edit supersede an outstanding response or finalizer', () => {
  const requests = createRequestEpoch();
  const old = requests.begin();
  const newRequest = requests.begin();
  assert.equal(requests.isCurrent(old), false);
  assert.equal(requests.isCurrent(newRequest), true);
  requests.invalidate(); // endpoint, key, model, saved settings or unmount
  assert.equal(requests.isCurrent(newRequest), false);
});

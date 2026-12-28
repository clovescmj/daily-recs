import assert from 'node:assert/strict';
import { test } from 'node:test';

let failure = null;
globalThis.chrome = { runtime: { sendMessage: async () => { if (failure) throw new Error(failure); return { ok: true }; } } };
const { tell } = await import('../src/pages/recs/data.js');

test('an answer that never comes (the worker was turned off meanwhile) is not an error', async () => {
  for (const text of [
    'A listener indicated an asynchronous response by returning true, but the message channel closed before a response was received',
    'The message port closed before a response was received.',
    'Could not establish connection. Receiving end does not exist.',
  ]) { failure = text; assert.equal(await tell({ type: 'x' }), undefined); }
  failure = null;
  assert.deepEqual(await tell({ type: 'x' }), { ok: true });
});

test('a lost context still fails: the page shows the notice to reload', async () => {
  failure = 'Extension context invalidated.';
  await assert.rejects(() => tell({ type: 'x' }), /context invalidated/);
});

// A list that looks for more albums when Bandcamp asks to slow down: that is not the end of the list, and the page must know it.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { NOVA, createFakeArtist } from './helpers/fake-artist.js';
import { createMemoryStore } from './helpers/memory-store.js';
import { refreshArtist } from '../src/lib/artist-list.js';
import { STATE_KEY } from '../src/lib/storage-keys.js';

const local = {};
globalThis.chrome = {
  storage: {
    session: { get: async () => ({}), set: async () => {}, remove: async () => {} },
    local: { get: async (key) => ({ [key]: local[key] }), set: async (values) => { Object.assign(local, values); } },
  },
  runtime: { getPlatformInfo: () => {} },
};
const { runExtend } = await import('../src/background/jobs.js');
const { createMessageHandler } = await import('../src/background/messages.js');
const { MSG } = await import('../src/lib/messages.js');

let fake;
beforeEach(async () => {
  fake = createFakeArtist({ related: 120 });
  const store = createMemoryStore();
  await refreshArtist({ fetch: fake.fetch, store, artist: NOVA, tuning: { delayMs: 0, stagePauseMs: 0, retryDelayMs: 0 } });
  local[STATE_KEY] = store.peek();
  assert.ok(local[STATE_KEY].artistLists[NOVA.id].ids.length);
});
const slow = async () => ({ ok: false, status: 429, headers: { get: () => '0.001' }, text: async () => '', json: async () => ({}) });

test('says so when nothing came because Bandcamp asked to slow down, and the search goes on later', { timeout: 60_000 }, async () => {
  globalThis.fetch = slow;
  assert.deepEqual(await runExtend({ view: 'artist', artist: NOVA, count: 50 }), { ids: [], slowDown: true });
  assert.notEqual(local[STATE_KEY].artistLists[NOVA.id].done, true);
  globalThis.fetch = fake.fetch;
  const later = await runExtend({ view: 'artist', artist: NOVA, count: 5 });
  assert.ok(later.ids.length);
  assert.equal(later.slowDown, false);
});

test('says so too when only a part of the albums came before that', { timeout: 60_000 }, async () => {
  let pages = 0;
  globalThis.fetch = async (...args) => { pages += 1; return pages > 12 ? slow() : fake.fetch(...args); };
  const { ids, slowDown } = await runExtend({ view: 'artist', artist: NOVA, count: 50 });
  assert.ok(ids.length > 0 && ids.length < 50, `${ids.length} albums`);
  assert.equal(slowDown, true);
});

test('the page is told it is not the end, with some albums or with none', async () => {
  const ask = (answer) => createMessageHandler({ extensionId: 'x', extensionUrl: 'chrome-extension://x/', jobs: { runExtend: async () => answer } })(
    { type: MSG.EXTEND_LIST, view: 'artist', artist: NOVA, count: 50 }, { id: 'x', url: 'chrome-extension://x/recs.html' });
  const none = await ask({ ids: [], slowDown: true });
  assert.equal(none.ok, false);
  assert.equal(none.slowDown, true);
  assert.deepEqual(await ask({ ids: ['1', '2'], slowDown: true }), { ok: true, ids: ['1', '2'], slowDown: true });
});

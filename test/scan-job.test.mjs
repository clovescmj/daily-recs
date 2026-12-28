// The background scan as the service worker runs it: what it reads must be there the next time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBandcamp } from './helpers/fake-bandcamp.js';
import { loadLibrary } from '../src/lib/bandcamp.js';
import { emptyState } from '../src/lib/state.js';

function memoryArea() {
  const data = {};
  return {
    get: async (keys) => Object.fromEntries([].concat(keys).map((key) => [key, structuredClone(data[key])])),
    set: async (values) => { Object.assign(data, structuredClone(values)); },
    remove: async (key) => { delete data[key]; },
  };
}
globalThis.chrome = { storage: { local: memoryArea(), session: memoryArea(), sync: memoryArea() } };
const { runScan } = await import('../src/background/jobs.js');
const { store } = await import('../src/background/storage.js');

test('the tags the background scan reads are saved', async () => {
  const fake = createFakeBandcamp({ libraryCount: 1, wishlistCount: 0, sourceTags: () => ['metal'] });   // (one album: the scan waits between pages)
  globalThis.fetch = fake.fetch;
  const state = emptyState();
  state.owned = await loadLibrary(fake.fetch, fake.profileUrl, { pageDelayMs: 0 });
  await store.save(state);
  await runScan();
  assert.deepEqual(Object.values((await store.load()).albumTags), ['metal']);
});

// The background scan as the service worker runs it: what it reads must be there the next time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeBandcamp } from './helpers/fake-bandcamp.js';
import { loadLibrary } from '../src/lib/bandcamp.js';
import { emptyState } from '../src/lib/state.js';
import { hashSource } from '../src/lib/taste-sync.js';

function memoryArea() {
  const data = {};
  return {
    get: async (keys) => Object.fromEntries([].concat(keys).map((key) => [key, structuredClone(data[key])])),
    set: async (values) => { Object.assign(data, structuredClone(values)); },
    remove: async (key) => { delete data[key]; },
  };
}
globalThis.chrome = { storage: { local: memoryArea(), session: memoryArea(), sync: memoryArea() } };
const { enqueue, runScan } = await import('../src/background/jobs.js');
const { store } = await import('../src/background/storage.js');

const FAST = { delayMs: 0, retryDelayMs: 1 };
async function library(libraryCount) {
  const fake = createFakeBandcamp({ libraryCount, wishlistCount: 0, sourceTags: () => ['metal'] });
  globalThis.fetch = fake.fetch;
  const state = emptyState();
  state.owned = await loadLibrary(fake.fetch, fake.profileUrl, { pageDelayMs: 0 });
  await store.save(state);
  return fake;
}
const known = async () => Object.keys((await store.load()).albumTags).length;
const pagesRead = (fake) => fake.calls.filter((call) => /\/\/src\d+/.test(call.url)).length;

test('the background scan reads 20 albums and saves what it learned', async () => {
  const fake = await library(30);
  await runScan(FAST);
  assert.equal(pagesRead(fake), 20);
  assert.equal(await known(), 20);
});

test('it saves as it goes, and what the user does meanwhile does not wait for all of it', async () => {
  await library(30);
  const scan = runScan(FAST);
  const meanwhile = await enqueue(known);
  assert.ok(meanwhile > 0 && meanwhile < 20, `${meanwhile} albums known when the click got its turn`);
  await scan;
  assert.equal(await known(), 20);
});

test('it stops when Bandcamp asks to slow down, and keeps what it had', async () => {
  const fake = await library(30);
  const answer = fake.fetch;
  globalThis.fetch = async (url, options) => { if (pagesRead(fake) >= 7) fake.failures.push({ match: /src\d+/, status: 429 }); return answer(url, options); };
  await runScan(FAST);
  assert.equal(await known(), 7);
  const before = pagesRead(fake);
  await runScan(FAST);
  assert.equal(pagesRead(fake), before, 'it rests');
});

test('after an update the scan knows which tags were cut before it reads: nothing is read twice', async () => {
  const eight = 'metal|doom|sludge|noise|drone|techno|house|ebm';
  await library(12);
  const old = await store.load();
  delete old.allTags; delete old.rescan;   // (saved by version 1.6.8)
  const [cut] = old.owned.sources;
  old.albumTags = { [hashSource(cut.url)]: eight };
  await store.save(old);
  await runScan(FAST);
  const state = await store.load();
  assert.equal(Object.keys(state.albumTags).length, 12);
  assert.equal(state.allTags, true);
  assert.deepEqual(state.rescan, []);
  assert.equal(state.albumTags[hashSource(cut.url)], 'metal', 'the cut one was read again');
});

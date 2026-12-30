// A Tags list is of its day, like the others: the same one all day, a new one the next. And which albums are really of its genre.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extendListMany, moreDiscover, refresh, refreshTags } from '../src/lib/recommender.js';
import { listFor, markPlayed, todayKey } from '../src/lib/state.js';
import { createFakeBandcamp } from './helpers/fake-bandcamp.js';
import { createMemoryStore } from './helpers/memory-store.js';

const TUNING = { delayMs: 0, stagePauseMs: 0, retryDelayMs: 1, pageDelayMs: 0 };
const NOW = new Date();                                    // (the pages read are dated with the real clock)
const on = (days) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + days, 12);
const metal = { libraryCount: 40, wishlistCount: 0, candidateCount: 400, recsPerPage: 8, sourceTags: () => ['metal'], candidateTags: () => ['metal'] };

function setup(options = metal) {
  const fake = createFakeBandcamp(options);
  const store = createMemoryStore();
  const common = { fetch: fake.fetch, store, tuning: TUNING, now: NOW };
  return { fake, store, common, tags: (extra) => refreshTags({ ...common, tags: ['metal'], ...extra }), best: (extra) => refresh({ ...common, ...extra }) };
}
const edit = async (store, change) => { const state = await store.load(); change(state); await store.save(state); };

describe('a Tags list', () => {
  test('is the same one all day, and is not shown on the next', async () => {
    const { fake, tags } = setup();
    const first = (await tags()).tagLists.metal;
    const calls = fake.calls.length;
    const state = await tags();
    assert.equal(fake.calls.length, calls, 'nothing is read again');
    assert.deepEqual(state.tagLists.metal, first);
    assert.deepEqual(listFor(state, 'tags', ['metal'], todayKey(NOW)), first);
    assert.equal(listFor(state, 'tags', ['metal'], todayKey(on(1))), null);
  });

  test('of the next day brings only what did not play, with albums never seen', async () => {
    const { store, tags } = setup({ ...metal, candidateCount: 80 });
    const { ids } = (await tags()).tagLists.metal;
    const played = ids.slice(0, 5);
    await edit(store, (state) => played.forEach((id) => markPlayed(state, id)));
    const next = (await tags({ now: on(1) })).tagLists.metal;
    assert.equal(next.date, todayKey(on(1)));
    assert.deepEqual(next.ids.filter((id) => played.includes(id)), []);
    assert.ok(next.ids.some((id) => !ids.includes(id)));
  });

  test('of another day does not grow', async () => {
    const { store, common, tags } = setup();
    await tags();
    const before = (await store.load()).tagLists.metal;
    assert.deepEqual(await extendListMany({ ...common, view: 'tags', tags: ['metal'], count: 20, now: on(1) }), []);
    assert.deepEqual(await moreDiscover({ ...common, tags: ['metal'], now: on(1) }), []);
    assert.deepEqual((await store.load()).tagLists.metal, before);
  });

  test('leaves when a list of another genre is made on another day', async () => {
    const { store, common, tags, best } = setup();
    await tags();
    await best({ now: on(1) });
    await refreshTags({ ...common, tags: ['rock', 'metal'], now: on(1) });
    assert.deepEqual(Object.keys((await store.load()).tagLists), ['metal+rock']);
  });

  test('is not made when Bandcamp asks to slow down; on the last try it is, with what could be read', async () => {
    const { common, store, tags } = setup();
    const slow = async (url, options) => (/\/\/cand\d+/.test(String(url)) ? { ok: false, status: 429, headers: { get: () => null }, text: async () => '', json: async () => ({}) } : common.fetch(url, options));
    await tags({ fetch: slow });
    assert.equal((await store.load())?.tagLists?.metal, undefined);
    assert.equal(store.getStatus().error, 'rate_limited');
    await tags({ fetch: slow, waits: false });
    assert.notEqual(store.getStatus().error, 'rate_limited');
  });
});

describe('albums that only touch the genre of the list', () => {
  // one in `every` recommended albums is really industrial, one in `every` carries the tag among four genres of something else, the rest is that something else
  const METAL = ['doom', 'hardcore', 'metal', 'sludge'];
  const mixed = (every, candidateCount) => ({
    libraryCount: 60, wishlistCount: 0, candidateCount, recsPerPage: 8,
    sourceTags: (n) => (n % 2 ? ['industrial', 'ebm'] : METAL),
    candidateTags: (i) => (i % every === 0 ? ['industrial', 'ebm'] : i % every === 1 || i % every === 2 ? ['industrial', ...METAL] : METAL),
  });
  const loose = (state, ids) => ids.map((id) => state.pool[id].tags.includes('metal'));
  const build = async (options) => {
    const { store, common } = setup(options);
    const state = await refreshTags({ ...common, tags: ['industrial'] });
    return { store, common, state, ids: state.tagLists.industrial.ids };
  };

  test('are left out when there are enough of the others', async () => {
    const { state, ids } = await build(mixed(5, 400));
    assert.ok(ids.length >= 20, `got ${ids.length}`);
    assert.ok(!loose(state, ids).some(Boolean));
  });

  test('complete the list up to 20, at its end', async () => {
    const { state, ids } = await build(mixed(6, 60));   // (ten really industrial albums in all)
    const flags = loose(state, ids);
    assert.equal(ids.length, 20);
    assert.ok(flags.some(Boolean) && !flags[0]);
    assert.equal(flags.indexOf(true), flags.filter((flag) => !flag).length, 'the loose ones come last');
  });

  test('do not come in when a list that has 20 grows', async () => {
    const { store, common } = await build(mixed(5, 400));
    const added = await extendListMany({ ...common, view: 'tags', tags: ['industrial'], count: 100 });
    const state = await store.load();
    assert.ok(!loose(state, state.tagLists.industrial.ids).some(Boolean), `${added.length} added`);
  });
});

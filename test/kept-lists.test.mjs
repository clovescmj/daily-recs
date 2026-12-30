// A Tags list is a search, not a recommendation of the day: it stays as it is on any day, until the user asks for "Refresh list".
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extendList, extendListMany, refresh, refreshTags } from '../src/lib/recommender.js';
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

describe('a Tags list on another day', () => {
  test('is the same list, without reading Bandcamp', async () => {
    const { fake, tags } = setup();
    const first = (await tags()).tagLists.metal;
    const calls = fake.calls.length;
    const state = await tags({ now: on(1) });
    assert.equal(fake.calls.length, calls);
    assert.deepEqual(state.tagLists.metal, first);
    assert.equal(listFor(state, 'tags', ['metal'], todayKey(on(3))).ids.length, first.ids.length);
  });

  test('keeps its albums, with their cards, when the lists of a new day are made', async () => {
    const { store, tags, best } = setup();
    const { ids } = (await tags()).tagLists.metal;
    await edit(store, (state) => markPlayed(state, ids[0]));
    const state = await best({ now: on(1) });
    assert.deepEqual(state.tagLists.metal.ids, ids);
    assert.ok(ids.every((id) => state.pool[id]), 'every card has its data');
    assert.ok(!state.today.ids.includes(ids[0]), 'what played stays out of the lists of the day');
    assert.equal(listFor(state, 'best', [], todayKey(on(2))), null, 'Best matches is of its day only');
  });

  test('does not steer Best matches: an album that is there only for that list is no candidate', async () => {
    const { store, tags, best } = setup();
    await tags();
    await edit(store, (state) => { state.pool['777'] = { id: '777', title: 'Kept', artist: 'Kept Artist', artistId: '7777', url: 'https://kept.bandcamp.com/album/kept', art: '', srcs: { 'https://gone.bandcamp.com/album/x': 5000 }, tags: ['metal'] }; state.tagLists.metal.ids.push('777'); });
    const state = await best({ now: on(1) });
    assert.ok(state.pool['777']);
    assert.ok(!state.today.ids.includes('777'));
  });

  test('grows: the albums of the user are read again on a new day', async () => {
    const { store, common, tags, best } = setup();
    const { ids } = (await tags()).tagLists.metal;
    await best({ now: on(1) });
    const added = await extendListMany({ ...common, view: 'tags', tags: ['metal'], count: 20, now: on(1) });
    assert.equal(added.length, 20);
    const list = (await store.load()).tagLists.metal;
    assert.deepEqual(list.ids, [...ids, ...added], 'at the end, the rest untouched');
    assert.ok(await extendList({ ...common, view: 'tags', tags: ['metal'], now: on(2) }), 'one more, too');
  });
});

describe('Refresh list', () => {
  test('brings only what did not play, the never seen before the seen', async () => {
    const { store, tags } = setup({ ...metal, candidateCount: 80 });
    const first = (await tags()).tagLists.metal;
    const played = first.ids.slice(0, 5);
    await edit(store, (state) => played.forEach((id) => markPlayed(state, id)));
    const next = (await tags({ force: true, now: on(1) })).tagLists.metal;
    assert.ok(next.made > first.made, 'another list');
    assert.deepEqual(next.ids.filter((id) => played.includes(id)), []);
    const seen = next.ids.map((id) => first.ids.includes(id));
    assert.ok(seen.includes(true) && seen.includes(false));
    assert.ok(seen.lastIndexOf(false) < seen.indexOf(true));
  });

  test('two in the same moment are still two lists', async () => {
    const { tags } = setup();
    const first = (await tags()).tagLists.metal.made;
    assert.ok((await tags({ force: true })).tagLists.metal.made > first);
  });

  test('with nothing left to play the list stays, and the status says so', async () => {
    const { store, tags } = setup({ ...metal, libraryCount: 10, candidateCount: 15, discover: () => [] });
    const first = (await tags()).tagLists.metal;
    await edit(store, (state) => Object.keys(state.pool).forEach((id) => markPlayed(state, id)));
    const state = await tags({ force: true, now: on(1) });
    assert.deepEqual(state.tagLists.metal, first);
    assert.ok(first.ids.every((id) => state.pool[id]));
    const status = store.getStatus();
    assert.equal(status.nothingNew, true);
    assert.equal(status.error, undefined);
  });

  test('that fails leaves the list as it was, and says it was a refresh so that it is tried again as one', async () => {
    const { common, store, tags } = setup();
    const first = (await tags()).tagLists.metal;
    const slow = async (url, options) => (String(url).includes('/album/') ? { ok: false, status: 429, headers: { get: () => null }, text: async () => '', json: async () => ({}) } : common.fetch(url, options));
    await tags({ force: true, fetch: slow, now: on(1) });
    const state = await store.load();
    assert.deepEqual(state.tagLists.metal, first);
    assert.ok(first.ids.every((id) => state.pool[id]));
    assert.equal(store.getStatus().error, 'rate_limited');
    assert.equal(store.getStatus().force, true);
  });
});

test('the ten Tags lists opened last are kept, and always the new one', async () => {
  const { store, tags } = setup();
  await tags();
  const opened = {};
  await edit(store, (state) => { for (let i = 0; i < 10; i++) { state.tagLists[`g${i}`] = { date: '2026-01-01', made: i + 1, ids: [], tags: [`g${i}`] }; opened[`g${i}`] = 100 - i; } });
  await edit(store, (state) => { delete state.tagLists.metal; });
  const { tagLists } = await tags({ opened });
  assert.equal(Object.keys(tagLists).length, 10);
  assert.ok(tagLists.metal);
  assert.equal(tagLists.g9, undefined, 'the one opened longest ago');
});

describe('a refresh that Bandcamp cuts short after the first pages keeps the list', () => {
  const limited = { ok: false, status: 429, headers: { get: () => null }, text: async () => '', json: async () => ({}) };
  const failing = (fetchFn, pattern, status = 429) => async (url, options) => (pattern.test(String(url)) ? { ...limited, status } : fetchFn(url, options));
  const found = Array.from({ length: 60 }, (_, i) => ({ id: 700000 + i, artistId: 710000 + i, title: `F${i}`, artist: `FA${i}`, url: `https://found${i}.bandcamp.com/album/f` }));

  for (const [name, options, pattern, status] of [
    ['on the pages of the candidates', metal, /\/\/cand\d+/, 429],
    ['on the pages of the candidates, without an answer', metal, /\/\/cand\d+/, 503],
    ['on the discover page', { ...metal, libraryCount: 10, candidateCount: 14, discover: () => found }, /discover_web/, 429],
    ['on the discover page, without an answer', { ...metal, libraryCount: 10, candidateCount: 14, discover: () => found }, /discover_web/, 503],
  ]) test(name, async () => {
    const { common, store, tags } = setup(options);
    const first = (await tags()).tagLists.metal;
    await edit(store, (state) => { first.ids.slice(0, 5).forEach((id) => markPlayed(state, id)); state.tagCache = {}; for (const c of Object.values(state.pool)) delete c.tags; });
    await tags({ force: true, now: on(1), fetch: failing(common.fetch, pattern, status) });
    const state = await store.load();
    assert.deepEqual(state.tagLists.metal, first);
    const { error } = store.getStatus();
    if (status === 429) assert.equal(error, 'rate_limited'); else assert.ok(error);
  });
});

test('what plays while the list is being refreshed is not in the new one', async () => {
  const { store, tags } = setup({ ...metal, candidateCount: 60 });
  const first = (await tags()).tagLists.metal;
  const played = first.ids.slice(0, 5);
  const next = (await tags({ force: true, playedMeanwhile: new Set(played) })).tagLists.metal;
  assert.ok(next.made > first.made);
  assert.deepEqual([...next.ids, ...(next.discover || [])].filter((id) => played.includes(id)), []);
  assert.ok(store);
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

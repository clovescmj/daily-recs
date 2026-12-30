// A Tags list: the user's own albums with the tags and Bandcamp's discover page are where it starts, the links of every album that gets in are
// where it goes on. And, like the others, it is of its day: the same one all day, a new one the next.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { applyFeedback, discoverTags, refresh } from '../src/lib/recommender.js';
import { createTagSearch, extendTags, refreshTags } from '../src/lib/tag-list.js';
import { rankedCandidates } from '../src/lib/ranking.js';
import { scanSources } from '../src/lib/scanner.js';
import { emptyState, isFinished, listFor, markPlayed, migrateState, todayKey } from '../src/lib/state.js';
import { createFakeBandcamp } from './helpers/fake-bandcamp.js';
import { createMemoryStore } from './helpers/memory-store.js';

const TUNING = { delayMs: 0, stagePauseMs: 0, retryDelayMs: 1, pageDelayMs: 0 };
const NOW = new Date();                                    // (the pages read are dated with the real clock)
const on = (days) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + days, 12);

/** `count` albums of the discover page. */
const discovered = (count, from = 0) => Array.from({ length: count }, (_, i) => ({
  id: 7_000_000 + from + i, artistId: 7_100_000 + from + i, title: `Found ${from + i}`, artist: `Found Artist ${from + i}`, url: `https://found${from + i}.bandcamp.com/album/found-${from + i}`,
}));
const isFound = (id) => Number(id) >= 7_000_000;
const everyMetal = { libraryCount: 40, wishlistCount: 0, candidateCount: 600, recsPerPage: 8, sourceTags: () => ['metal'], candidateTags: () => ['metal'], discoverPageTags: () => ['metal'] };
const noneMetal = { ...everyMetal, sourceTags: () => ['pop'] };   // none of the user's albums has the tag

/** `scanned`: the tags of the user's albums are known, as after the background scan. */
async function setup(options = everyMetal, { scanned = true } = {}) {
  const fake = createFakeBandcamp(options);
  const store = createMemoryStore();
  const common = { fetch: fake.fetch, store, tuning: TUNING, now: NOW };
  if (scanned) {
    const state = await refreshLibrary(common);
    await scanSources({ fetch: fake.fetch, state, count: 1000, tuning: TUNING });
    await store.save(state);
    fake.calls.length = 0;
  }
  return {
    fake, store, common,
    build: (extra) => refreshTags({ ...common, tags: ['metal'], ...extra }),
    grow: (extra) => extendTags({ ...common, tags: ['metal'], count: 20, ...extra }),
    discoverCalls: () => fake.calls.filter(({ url }) => /discover_web/.test(url)).map(({ body }) => JSON.parse(body)),
  };
}
/** The user's library, with none of its pages read. */
async function refreshLibrary(common) {
  const store = createMemoryStore();
  const quiet = async (url, options) => (/\/\/(src|cand|found)\d+/.test(String(url)) ? { ok: false, status: 404, headers: { get: () => null }, text: async () => '', json: async () => ({}) } : common.fetch(url, options));
  const { owned, fanId, profileUrl } = await refresh({ ...common, store, fetch: quiet });
  return { ...migrateState(emptyState()), owned, fanId, profileUrl };
}
const edit = async (store, change) => { const state = await store.load(); change(state); await store.save(state); };
const artistsOf = (state, ids) => ids.map((id) => state.pool[id].artistId);
const growToTheEnd = async (ctx, rounds = 60) => {
  for (let i = 0; i < rounds; i += 1) { await ctx.grow(); if (isFinished((await ctx.store.load()).tagLists.metal)) return; }
  assert.fail('it never ended');
};

describe('where a Tags list starts', () => {
  test('from the albums of the user with the tag and from the discover page, in one list', async () => {
    const { build, store } = await setup({ ...everyMetal, discover: () => discovered(200) });
    const state = await build();
    const { ids } = state.tagLists.metal;
    assert.equal(store.getStatus().error, undefined);
    assert.ok(ids.length >= 20, `got ${ids.length}`);
    assert.ok(ids.some(isFound) && ids.some((id) => !isFound(id)), 'both are in it');
    assert.equal(new Set(artistsOf(state, ids)).size, ids.length, 'one album per artist');
    assert.ok(ids.every((id) => state.pool[id].song !== undefined && state.pool[id].tags.includes('metal')), 'with what a card needs');
  });

  test('from the discover page alone, when none of the user\'s albums has the tag', async () => {
    const { build } = await setup({ ...noneMetal, discover: () => discovered(200) });
    assert.ok((await build()).tagLists.metal.ids.length >= 20);
  });

  test('from the user\'s albums alone, when the discover page does not answer; it is given up after two times', async () => {
    const ctx = await setup({ ...everyMetal, discover: () => discovered(200) });
    ctx.fake.failures.push({ match: /discover_web/, status: 500 });
    const { ids } = (await ctx.build()).tagLists.metal;
    assert.ok(ids.length && !ids.some(isFound));
    assert.equal(ctx.store.getStatus().error, undefined);
    await growToTheEnd(ctx);
    assert.ok(Object.values((await ctx.store.load()).tagLists.metal.search.next).length === 0);
  });

  test('from other albums of the user each time, when the genre has more than a list reads', async () => {
    const { fake, build } = await setup({ ...everyMetal, libraryCount: 200 });
    const readOn = async (day) => { fake.calls.length = 0; await build({ now: on(day), force: true }); return new Set(fake.calls.map(({ url }) => url).filter((url) => /\/\/src/.test(url))); };
    const first = await readOn(0);
    const second = await readOn(1);
    assert.ok(first.size >= 10 && second.size >= 10);
    assert.deepEqual([...second].filter((url) => first.has(url)), []);
  });

  test('from a song in Liked Songs too, as if its album were one of the user\'s', async () => {
    const ctx = await setup(noneMetal);
    const { today } = await refresh(ctx.common);
    await applyFeedback({ ...ctx.common, id: today.ids[0], kind: 'save', index: 0, track: 'Song' });
    assert.ok((await ctx.build()).tagLists.metal.ids.length);
  });

  test('nothing anywhere: no list, and the reason', async () => {
    const { build, store } = await setup(noneMetal);
    assert.equal((await build()).tagLists.metal, undefined);
    assert.equal(store.getStatus().error, 'no_seeds');
    assert.deepEqual(store.getStatus().tagLabels, ['metal']);
  });

  test('nothing in the collection and no answer from the discover page: the error says it was that', async () => {
    const { build, store, fake } = await setup({ ...noneMetal, discover: () => discovered(200) });
    fake.failures.push({ match: /discover_web/, status: 500 });
    assert.equal((await build()).tagLists.metal, undefined);
    assert.match(store.getStatus().error, /discover/i);
  });
});

describe('how the discover page is asked', () => {
  const asked = (ctx) => [...new Set(ctx.discoverCalls().map(({ tag_norm_names: [tag] }) => tag))].sort();

  test('what was heard already does not take the turns of a tag', async () => {
    const tagOf = (n) => (n % 2 ? 'jazz' : 'metal');
    const all = discovered(200);
    const { build, store } = await setup({ ...noneMetal, candidateTags: () => ['pop'], discover: (tag) => all.filter((_, n) => tagOf(n) === tag), discoverPageTags: (n) => [tagOf(n)] });
    const metal = all.filter((_, n) => tagOf(n) === 'metal');
    await edit(store, (state) => { state.shown = metal.filter((_, i) => i % 2).map(({ id }) => String(id)); });
    const state = await build({ tags: ['metal', 'jazz'] });
    const tags = state.tagLists['jazz+metal'].ids.map((id) => state.pool[id].tags[0]);
    const turns = 2 * tags.filter((tag) => tag === 'metal').length;
    assert.ok(turns >= 6);
    for (let i = 1; i < turns; i += 1) assert.notEqual(tags[i], tags[i - 1], 'they take turns for as long as both have albums');
  });

  test('each tag on its own, and all of them get their turn in the list', async () => {
    const ctx = await setup({ ...noneMetal, discover: (tag) => discovered(100, tag === 'doom' ? 500 : 0), discoverPageTags: (n) => [n >= 500 ? 'doom' : 'metal'] });
    const { ids } = (await ctx.build({ tags: ['metal', 'doom'] })).tagLists['doom+metal'];
    assert.deepEqual(asked(ctx), ['doom', 'metal']);
    const doom = ids.slice(0, 10).filter((id) => Number(id) >= 7_000_500).length;
    assert.ok(doom >= 4 && doom <= 6, `${doom} of the first ten`);
  });

  test('the way Bandcamp spells the tag, and by its key too, whether the user typed it or not', async () => {
    const typed = await setup({ ...noneMetal, discover: () => discovered(60) });
    const state = await typed.build({ tags: ['postpunk'], labels: { postpunk: 'post punk' } });
    assert.deepEqual(asked(typed), ['post-punk', 'postpunk']);
    assert.equal(state.tagLabels.postpunk, 'post punk', 'what was typed names the tag');
    const known = await setup({ ...noneMetal, discover: () => discovered(60) });
    await known.build({ tags: ['postpunk'] });
    assert.deepEqual(asked(known), ['post-punk', 'postpunk']);
    assert.deepEqual(discoverTags('metal', 'METAL'), ['metal']);
  });

  test('a name that came from the user\'s albums stays', async () => {
    const { build, store } = await setup({ ...noneMetal, discover: () => discovered(60) });
    await edit(store, (state) => { state.tagLabels = { postpunk: 'post-punk' }; });
    assert.equal((await build({ tags: ['postpunk'], labels: { postpunk: 'post punk' } })).tagLabels.postpunk, 'post-punk');
  });
});

describe('which albums get in', () => {
  // one in five albums is really industrial, two in five carry the tag among four genres of something else, the others are that something else
  const METAL = ['doom', 'hardcore', 'metal', 'sludge'];
  const kind = (i) => (i % 5 === 0 ? ['industrial', 'ebm'] : i % 5 < 3 ? ['industrial', ...METAL] : METAL);
  const mixed = { ...everyMetal, libraryCount: 60, sourceTags: (n) => (n % 2 ? ['industrial', 'ebm'] : METAL), candidateTags: kind, discoverPageTags: kind, discover: () => discovered(150) };

  test('only the ones really of the tag, from the links and from the discover page, also when the list grows', async () => {
    const ctx = await setup(mixed);
    await ctx.build({ tags: ['industrial'] });
    await ctx.grow({ tags: ['industrial'], count: 60 });
    const state = await ctx.store.load();
    const { ids } = state.tagLists.industrial;
    assert.ok(ids.some(isFound) && ids.some((id) => !isFound(id)));
    assert.ok(ids.every((id) => state.pool[id].tags.includes('ebm')), 'none that only touches it');
  });

  test('a few good ones make a short list: it is not completed with the others', async () => {
    const { build } = await setup({ ...noneMetal, discover: () => discovered(30), discoverPageTags: (n) => (n < 6 ? ['metal'] : ['pop']) });
    assert.equal((await build()).tagLists.metal.ids.length, 6);
  });

  test('the taste orders the list and leaves nothing out', async () => {
    const { build, store } = await setup({ ...noneMetal, discover: () => discovered(30), discoverPageTags: (n) => (n % 2 ? ['metal', 'polka'] : ['metal', 'doom']) });
    await edit(store, (state) => { state.tasteTags = { doom: 40, metal: 5 }; });
    const state = await build();
    const { ids } = state.tagLists.metal;
    assert.equal(ids.length, 30);
    assert.ok(ids.slice(0, 15).every((id) => state.pool[id].tags.includes('doom')), 'the closest to the taste first');
  });

  test('nothing the user owns, from whichever place it comes', async () => {
    const [own] = createFakeBandcamp(everyMetal).collection;
    const [first, second, ...rest] = discovered(30);
    const { build } = await setup({ ...noneMetal, discover: () => [{ ...first, id: Number(own.tralbum_id) }, { ...second, artistId: own.band_id, artist: own.band_name }, ...rest] });
    const { ids } = (await build()).tagLists.metal;
    assert.equal(ids.length, 28);
    assert.ok(!ids.includes(String(own.tralbum_id)) && !ids.includes(String(second.id)));
  });

  test('one hidden from the list, and its artist, stay out of the lists of the tag', async () => {
    const { build, common } = await setup({ ...noneMetal, discover: () => discovered(30) });
    const [id] = (await build()).tagLists.metal.ids;
    await applyFeedback({ ...common, id, kind: 'dislike', tags: ['metal'] });
    const state = await build({ force: true });
    assert.deepEqual(state.scoped[id].keys, ['metal']);
    assert.ok(state.tagLists.metal.ids.length && !state.tagLists.metal.ids.includes(id));
  });

  test('they are not taken by Best matches', async () => {
    const { build, common } = await setup({ ...everyMetal, discover: () => discovered(60) });
    const { ids } = (await build()).tagLists.metal;
    const state = await refresh({ ...common, force: true });
    assert.ok(ids.every((id) => state.pool[id]), 'their cards are kept');
    assert.ok(rankedCandidates(state).every((album) => !album.related));
  });
});

describe('how a Tags list goes on', () => {
  test('it follows what its albums point at', async () => {
    const { build } = await setup({ ...noneMetal, discover: () => discovered(10), discoverPageRecs: true });   // (only ten to start from)
    const { ids } = (await build()).tagLists.metal;
    assert.equal(ids.filter(isFound).length, 10);
    assert.ok(ids.length > 20, `got ${ids.length}`);
  });

  test('it does not follow an album without the tag', async () => {
    const { build, fake } = await setup({ ...noneMetal, discover: () => discovered(10), discoverPageRecs: true, discoverPageTags: () => ['pop'] });
    await build();
    assert.ok(!fake.calls.some(({ url }) => /\/\/cand/.test(url)));
  });

  test('new albums go at the end, none twice, one per artist', async () => {
    const ctx = await setup({ ...everyMetal, discover: () => discovered(200) });
    const before = [...(await ctx.build()).tagLists.metal.ids];
    const added = await ctx.grow();
    const state = await ctx.store.load();
    const { ids } = state.tagLists.metal;
    assert.ok(added.length >= 20);
    assert.deepEqual(ids, [...before, ...added]);
    assert.equal(new Set(artistsOf(state, ids)).size, ids.length);
  });

  test('when the links end it goes on with the next pages of the discover page, until there are none: then the list is done', async () => {
    const ctx = await setup({ ...noneMetal, discover: () => discovered(170) });   // (their pages point at nothing)
    await ctx.build();
    assert.equal(isFinished((await ctx.store.load()).tagLists.metal), false);
    await growToTheEnd(ctx);
    assert.equal((await ctx.store.load()).tagLists.metal.ids.length, 170, 'every album there was');
    ctx.fake.calls.length = 0;
    assert.deepEqual(await ctx.grow(), []);
    assert.equal(ctx.fake.calls.length, 0, 'and nothing more is asked');
  });

  test('no page is read twice', async () => {
    const ctx = await setup({ ...everyMetal, candidateCount: 100, discover: () => discovered(60) });
    await ctx.build();
    await growToTheEnd(ctx);
    const pages = ctx.fake.calls.map(({ url }) => url).filter((url) => /\/\/(src|cand|found)\d/.test(url));
    assert.equal(new Set(pages).size, pages.length);
  });

  test('Bandcamp asks to slow down: what was found stays, the list is not done, and it goes on later', async () => {
    const ctx = await setup({ ...noneMetal, discover: () => discovered(170) });
    const { ids } = (await ctx.build()).tagLists.metal;
    ctx.fake.failures.push({ match: /discover_web|\/\/found/, status: 429 });
    assert.deepEqual(await ctx.grow(), []);
    const { metal } = (await ctx.store.load()).tagLists;
    assert.deepEqual(metal.ids, ids);
    assert.equal(isFinished(metal), false);
    ctx.fake.failures.length = 0;
    assert.ok((await ctx.grow()).length);
    await growToTheEnd(ctx);
    assert.equal((await ctx.store.load()).tagLists.metal.ids.length, 170, 'and nothing was lost');
  });

  test('Bandcamp asks to slow down while it is made: a list with what came, or none yet when nothing did', async () => {
    const some = await setup({ ...noneMetal, discover: () => discovered(170) });
    let reads = 0;
    const slowAfter = (limit) => async (url, options) => (/\/\/found/.test(String(url)) && (reads += 1) > limit
      ? { ok: false, status: 429, headers: { get: () => null }, text: async () => '', json: async () => ({}) } : some.common.fetch(url, options));
    await some.build({ fetch: slowAfter(0) });
    assert.equal((await some.store.load())?.tagLists?.metal, undefined);
    assert.equal(some.store.getStatus().error, 'rate_limited');
    reads = 0;
    const { metal } = (await some.build({ fetch: slowAfter(8) })).tagLists;
    assert.ok(metal.ids.length >= 6 && metal.ids.length <= 8, `got ${metal.ids.length}`);
    assert.equal(some.store.getStatus().error, undefined);
    assert.equal(isFinished(metal), false);
  });

  test('what is kept of the search survives being saved', () => {
    const state = migrateState(emptyState());
    const search = createTagSearch(state, ['metal']);
    const albums = discovered(3).map((album) => ({ ...album, id: String(album.id), artistId: String(album.artistId) }));
    search.add(albums, 'metal');
    search.take(albums[0].id, { tags: ['metal'], recs: [], song: null });
    assert.deepEqual(search.settle().map(({ id }) => id), [albums[0].id]);
    const again = createTagSearch(state, ['metal'], JSON.parse(JSON.stringify(search.dump())));
    assert.deepEqual(again.toRead().map(({ id }) => id).sort(), [albums[1].id, albums[2].id]);
    again.link(albums[0]);
    assert.equal(again.toRead().length, 2, 'the one read is not read again');
  });
});

describe('the day of a Tags list', () => {
  test('it is the same one all day, and is not shown on the next', async () => {
    const { fake, build } = await setup();
    const first = (await build()).tagLists.metal;
    const calls = fake.calls.length;
    const state = await build();
    assert.equal(fake.calls.length, calls, 'nothing is read again');
    assert.deepEqual(state.tagLists.metal, first);
    assert.equal(listFor(state, 'tags', ['metal'], todayKey(on(1))), null);
  });

  test('the one of the next day has nothing that played', async () => {
    const { store, build } = await setup();
    const played = (await build()).tagLists.metal.ids.slice(0, 5);
    await edit(store, (state) => played.forEach((id) => markPlayed(state, id)));
    const next = (await build({ now: on(1) })).tagLists.metal;
    assert.equal(next.date, todayKey(on(1)));
    assert.ok(next.ids.length);
    assert.deepEqual(next.ids.filter((id) => played.includes(id)), []);
  });

  test('one of another day does not grow, and neither does one that was not made', async () => {
    const { store, build, grow } = await setup();
    await build();
    const before = (await store.load()).tagLists.metal;
    assert.deepEqual(await grow({ now: on(1) }), []);
    assert.deepEqual(await grow({ tags: ['goth'] }), []);
    assert.deepEqual((await store.load()).tagLists.metal, before);
  });

  test('each set of tags has its own, and those of another day leave', async () => {
    const { build } = await setup();
    await build();
    assert.deepEqual(Object.keys((await build({ tags: ['rock', 'metal'] })).tagLists).sort(), ['metal', 'metal+rock']);
    assert.deepEqual(Object.keys((await build({ now: on(1) })).tagLists), ['metal']);
  });

  test('one made by version 1.8 has the albums of both of its sections, in one list', () => {
    const state = migrateState({ ...emptyState(), tagLists: { metal: { date: '2026-12-30', tags: ['metal'], ids: ['1', '2'], discover: ['2', '3'], discoverMore: { items: [], next: [] }, discoverDone: true } } });
    assert.deepEqual(state.tagLists.metal, { date: '2026-12-30', tags: ['metal'], ids: ['1', '2', '3'] });
  });
});

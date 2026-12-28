// What must hold between the lists of a day, and in the long run: new albums first in each list and nothing played again, the library kept up to
// date, no page read twice for nothing, and nothing lost when Bandcamp asks to slow down.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { refresh, refreshTags, extendList, extendListMany, moreDiscover, applyFeedback, fillSongs } from '../src/lib/recommender.js';
import { DAILY_COUNT, markPlayed } from '../src/lib/state.js';
import { createFakeBandcamp } from './helpers/fake-bandcamp.js';
import { createMemoryStore } from './helpers/memory-store.js';

const TUNING = { delayMs: 0, stagePauseMs: 0, retryDelayMs: 1, pageDelayMs: 0 };
const NOW = new Date();   // (the pages read are dated with the real clock)
const metal = { sourceTags: () => ['metal'], candidateTags: () => ['metal'] };

function setup(options) {
  const fake = createFakeBandcamp(options);
  const store = createMemoryStore();
  const common = { fetch: fake.fetch, store, tuning: TUNING, now: NOW };
  return {
    fake, store,
    run: (extra) => refresh({ ...common, ...extra }),
    tags: (keys, extra) => refreshTags({ ...common, tags: keys, ...extra }),
    radio: (view, extra) => extendListMany({ ...common, view, count: 50, ...extra }),
    one: (view) => extendList({ ...common, view }),
    more: (keys) => moreDiscover({ ...common, tags: keys }),
  };
}
const play = async (store, ids) => { const state = await store.load(); for (const id of ids) markPlayed(state, id); await store.save(state); };

describe('between the lists of a day, new albums come first', () => {
  const plenty = { libraryCount: 60, wishlistCount: 0, candidateCount: 600, recsPerPage: 10, ...metal };
  const few = { libraryCount: 10, wishlistCount: 0, candidateCount: 60, recsPerPage: 8, ...metal };   // 60 albums in all

  for (const [first, second] of [['best', 'surprise'], ['surprise', 'best']]) {
    test(`${second} after ${first}: nothing repeats while there are albums that were not shown`, async () => {
      const ctx = setup(plenty);
      await ctx.run({ mode: first });
      const { today, surprise } = await ctx.run({ mode: second });
      assert.equal(today.ids.length, DAILY_COUNT);
      assert.equal(surprise.ids.length, DAILY_COUNT);
      assert.deepEqual(today.ids.filter((id) => surprise.ids.includes(id)), []);
    });

    test(`${second} after ${first}: when they run out, the ones shown and not played complete the list, at its end`, async () => {
      const ctx = setup(few);
      const before = await ctx.run({ mode: first });
      const shown = new Set((before.today || before.surprise).ids);
      const state = await ctx.run({ mode: second });
      const { ids } = second === 'best' ? state.today : state.surprise;
      const repeated = ids.map((id) => shown.has(id));
      assert.ok(repeated.includes(true), 'some repeat');
      assert.equal(repeated.lastIndexOf(false) < repeated.indexOf(true), true, 'after all the new ones');
      assert.equal(new Set(ids).size, ids.length);
    });
  }

  test('a Tags list follows the same order', async () => {
    const ctx = setup({ ...few, libraryCount: 14, candidateCount: 80 });
    const shown = new Set((await ctx.run()).today.ids);
    const { ids } = (await ctx.tags(['metal'])).tagLists.metal;
    const repeated = ids.map((id) => shown.has(id));
    assert.ok(repeated.includes(true) && repeated.includes(false));
    assert.ok(repeated.lastIndexOf(false) < repeated.indexOf(true));
  });

  test('what was played or skipped today is in no list made after it, nor in what is added to one', async () => {
    const ctx = setup(few);
    const { today } = await ctx.run();
    const played = today.ids.slice(0, 12);
    await play(ctx.store, played);
    await ctx.run({ mode: 'surprise' });
    await ctx.tags(['metal']);
    await ctx.radio('surprise');
    await ctx.radio('tags', { tags: ['metal'] });
    await ctx.one('surprise');
    const { surprise, tagLists, today: best } = await ctx.store.load();
    assert.ok(surprise.ids.length && tagLists.metal.ids.length);
    assert.deepEqual([...surprise.ids, ...tagLists.metal.ids].filter((id) => played.includes(id)), []);
    assert.deepEqual(best.ids.slice(0, 12), played, 'the list where they played keeps them');
  });

  test('the discovery section of a Tags list leaves out what was played today too', async () => {
    const albums = Array.from({ length: 25 }, (_, i) => ({ id: 700000 + i, artistId: 710000 + i, title: `Found ${i}`, artist: `Found Artist ${i}`, url: `https://found${i}.bandcamp.com/album/found-${i}` }));
    const ctx = setup({ libraryCount: 40, wishlistCount: 0, sourceTags: () => ['pop'], candidateTags: () => ['pop'], discover: () => albums });
    const first = (await ctx.tags(['metal'])).tagLists.metal.discover;
    await play(ctx.store, first.slice(0, 10));
    const second = (await ctx.tags(['goth'])).tagLists.goth.discover;
    assert.deepEqual(second.filter((id) => first.slice(0, 10).includes(id)), []);
    assert.equal(second.length, 15);
    assert.ok(second.slice(0, 5).every((id) => !first.includes(id)), 'the ones not shown yet come first');
  });
});

describe('the albums that were bought since the last list', () => {
  test('are known to a Tags list too, not only to Best matches', async () => {
    const before = setup({ libraryCount: 40, wishlistCount: 0, ...metal });
    await before.tags(['metal']);
    const after = createFakeBandcamp({ libraryCount: 41, wishlistCount: 0, ...metal });
    const state = await refreshTags({ fetch: after.fetch, store: before.store, tags: ['metal'], force: true, tuning: TUNING, now: NOW });
    assert.equal(state.owned.collectionCount, 41);
  });

  test('a Tags list still comes when the profile page cannot be read: with the library of the last time', async () => {
    const ctx = setup({ libraryCount: 40, wishlistCount: 0, ...metal });
    await ctx.tags(['metal']);
    ctx.fake.failures.push({ match: /bandcamp\.com\/tester$/, status: 500 });
    const state = await ctx.tags(['metal'], { force: true });
    assert.equal(ctx.store.getStatus().error, undefined);
    assert.ok(state.tagLists.metal.ids.length);
  });
});

describe('a small collection', () => {
  const reads = (fake) => fake.calls.filter((call) => /src\d+\.bandcamp\.com/.test(call.url)).map((call) => call.url);

  test('is read once in a run, not again to fill the list', async () => {
    const ctx = setup({ libraryCount: 5, wishlistCount: 0, candidateCount: 400, sourceTags: () => ['metal'], candidateTags: (i) => (i % 3 ? ['polka'] : ['metal']) });
    await ctx.run();
    const urls = reads(ctx.fake);
    assert.equal(urls.length, new Set(urls).size);
  });

  test('the radio reads every album not read today before it looks further', async () => {
    const ctx = setup({ libraryCount: 130, wishlistCount: 0, candidateCount: 3000, sourceTags: () => ['metal'], candidateTags: (i) => (i % 9 ? ['polka'] : ['metal']) });
    await ctx.run();
    const state = await ctx.store.load();
    const own = state.owned.sources.map((source) => source.url);
    const old = Date.now() - 5 * 86_400_000;
    for (const [i, url] of own.entries()) state.sampled[url] = i < 3 ? old : Date.now();   // three were read days ago, all the others today
    await ctx.store.save(state);
    ctx.fake.calls.length = 0;
    await ctx.radio('best');
    assert.deepEqual(reads(ctx.fake).sort(), own.slice(0, 3).sort());
  });
});

describe('Bandcamp asks to slow down while more albums of the discover page load', () => {
  test('the pages that were not read are kept for the next time, and the list is not marked as done', async () => {
    const albums = Array.from({ length: 200 }, (_, i) => ({ id: 700000 + i, artistId: 710000 + i, title: `Found ${i}`, artist: `Found Artist ${i}`, url: `https://found${i}.bandcamp.com/album/found-${i}` }));
    const ctx = setup({ libraryCount: 40, wishlistCount: 0, sourceTags: (n) => (n < 3 ? ['metal'] : ['pop']), candidateTags: () => ['pop'], discover: () => albums });
    await ctx.tags(['metal']);
    const state = await ctx.store.load();
    const list = state.tagLists.metal;
    list.discoverMore = { items: [], next: [{ tag: 'metal', slice: 'top', cursor: 'c:60' }, { tag: 'heavy-metal', slice: 'top', cursor: 'c:60' }] };
    await ctx.store.save(state);
    ctx.fake.failures.push({ match: /discover_web/, status: 429 });
    assert.deepEqual(await ctx.more(['metal']), []);
    const after = (await ctx.store.load()).tagLists.metal;
    assert.equal(after.discoverMore.next.length, 2);
    assert.equal(after.discoverDone, undefined);
    ctx.fake.failures.length = 0;
    assert.ok((await ctx.more(['metal'])).length, 'and the next click goes on from there');
  });
});

describe('more than 300 hidden albums', () => {
  const hidden = (at) => ({ artistId: '1', near: [], ...(at ? { at } : {}) });

  for (const [name, book, tags] of [['everywhere', 'avoid', []], ['from a Tags list', 'scoped', ['metal']]]) {
    test(`the one hidden just now stays, the oldest is forgotten (hidden ${name})`, async () => {
      const ctx = setup({ libraryCount: 40, wishlistCount: 0, ...metal });
      const state = await ctx.run();
      const [id] = state.today.ids;   // (its number is lower than all the others: it would come first in the object)
      state[book] = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [String(2_000_000 + i), { ...hidden(1000 + (i === 250 ? 0 : i + 1)), ...(book === 'scoped' ? { keys: ['metal'] } : {}) }]));
      await ctx.store.save(state);
      await applyFeedback({ fetch: ctx.fake.fetch, store: ctx.store, id, kind: 'dislike', tags, tuning: TUNING });
      const after = (await ctx.store.load())[book];
      assert.equal(Object.keys(after).length, 300);
      assert.ok(after[id], 'the new one');
      assert.equal(after['2000250'], undefined, 'the oldest one');
    });
  }
});

test('the songs of the cards can be read with a state of an older version', async () => {
  const fake = createFakeBandcamp({ ...metal });
  const store = createMemoryStore({ pool: { 900001: { id: '900001', artistId: '800001', title: 'x', artist: 'y', url: 'https://cand1.bandcamp.com/album/candidate-1', srcs: {} } } });
  assert.equal(await fillSongs({ fetch: fake.fetch, store, ids: ['900001'], tuning: TUNING }), 1);
});

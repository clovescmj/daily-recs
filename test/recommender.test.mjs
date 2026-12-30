import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { refresh, refreshTags, extendList, extendListMany, applyFeedback, fillSongs, discoverTags, needsDiscover, moreDiscover, PHASE } from '../src/lib/recommender.js';
import { artistKey } from '../src/lib/artist-key.js';
import { rankedCandidates } from '../src/lib/ranking.js';
import { scanSources } from '../src/lib/scanner.js';
import { createSourceWeigher } from '../src/lib/taste-profile.js';
import { DAILY_COUNT, markPlayed } from '../src/lib/state.js';
import { createFakeBandcamp } from './helpers/fake-bandcamp.js';
import { createMemoryStore } from './helpers/memory-store.js';
import { emptyState } from '../src/lib/state.js';

const TUNING = { delayMs: 0, stagePauseMs: 0, retryDelayMs: 1, pageDelayMs: 0 };
const NOW = new Date(2026, 9, 7, 12);

async function setup(options) {
  const fake = createFakeBandcamp(options);
  const store = createMemoryStore();
  const run = (extra = {}) => refresh({ fetch: fake.fetch, store, tuning: TUNING, now: NOW, ...extra });
  return { fake, store, run };
}

const sourcePageCalls = (fake) => fake.calls.filter((c) => /src\d+\.bandcamp\.com/.test(c.url)).length;
const artistsOf = (state, ids) => ids.map((id) => state.pool[id].artistId);

describe('refresh', () => {
  test('builds a full list: DAILY_COUNT albums, one per artist, nothing the user owns, no duplicates', async () => {
    const { fake, store, run } = await setup();
    const state = await run();
    assert.equal(state.today.ids.length, DAILY_COUNT);
    assert.equal(new Set(state.today.ids).size, DAILY_COUNT);
    assert.equal(new Set(artistsOf(state, state.today.ids)).size, DAILY_COUNT);
    assert.ok(state.today.ids.every((id) => !fake.ownedIds.has(id)));
    assert.equal(store.getStatus().running, false);
    assert.equal(store.getStatus().error, undefined);
  });

  test('compilations are recommended like any other album, one per page that published them', async () => {
    const fake = createFakeBandcamp();
    const store = createMemoryStore();
    const compilations = async (...args) => {
      const response = await fake.fetch(...args);
      const text = response.text.bind(response);
      response.text = async () => (await text()).replace(/data-artist="[^"]*"/g, 'data-artist="Various Artists"');
      return response;
    };
    const state = await refresh({ fetch: compilations, store, tuning: TUNING, now: NOW });
    assert.equal(state.today.ids.length, DAILY_COUNT);
    assert.ok(state.today.ids.every((id) => state.pool[id].artist === 'Various Artists'));
    assert.equal(new Set(artistsOf(state, state.today.ids)).size, DAILY_COUNT);
  });

  test('walks through the phases in order', async () => {
    const { store, run } = await setup();
    await run();
    const phases = [...new Set(store.statusLog.map((s) => s.phase).filter(Boolean))];
    assert.deepEqual(phases, [PHASE.SIGNING_IN, PHASE.LIBRARY, PHASE.SAMPLING, PHASE.RANKING, PHASE.TASTE, PHASE.PICKING]);
  });

  test('writes the large state only twice (checkpoint + final), progress goes to the small status key', async () => {
    const { store, run } = await setup();
    let saves = 0;
    const originalSave = store.save;
    store.save = async (s) => { saves++; return originalSave(s); };
    await run();
    assert.ok(saves <= 3, `expected at most 3 state writes, got ${saves}`);
    assert.ok(store.statusLog.length > 5, 'progress was published through setStatus');
  });

  test('is a no-op when today already has a list', async () => {
    const { fake, run } = await setup();
    const first = await run();
    const before = fake.calls.length;
    const second = await run();
    assert.equal(fake.calls.length, before, 'no network calls');
    assert.deepEqual(second.today.ids, first.today.ids);
  });

  /** Plays every album of these lists (a song went on for a few seconds), the way the page reports it. */
  const playAll = async (store, ...lists) => {
    const state = await store.load();
    for (const id of lists.flat()) markPlayed(state, id);
    await store.save(state);
  };

  test('what was played on an earlier day never comes back, but lists of the same day may share albums (and what was only shown may come back)', async () => {
    const { run, store } = await setup();
    const monday = await run({ now: new Date(2026, 9, 7, 12) });
    const surprise = await run({ mode: 'surprise', now: new Date(2026, 9, 7, 12) });
    assert.equal(surprise.surprise.ids.length, DAILY_COUNT);
    const played = [...monday.today.ids.slice(0, 20), ...surprise.surprise.ids.slice(0, 10)];
    await playAll(store, played);
    const tuesday = await run({ now: new Date(2026, 9, 8, 12) });
    assert.equal(tuesday.today.ids.length, DAILY_COUNT);
    assert.equal(tuesday.today.ids.filter((id) => played.includes(id)).length, 0);
  });

  test('"surprise" is built next to the best list, which stays saved and untouched', async () => {
    const { run } = await setup();
    const best = await run();
    const bestIds = [...best.today.ids];
    const state = await run({ mode: 'surprise' });
    assert.deepEqual(state.today.ids, bestIds);
    assert.equal(state.surprise.ids.length, DAILY_COUNT);
    assert.equal(state.surprise.ids.filter((id) => bestIds.includes(id)).length, 0);
    assert.ok(state.surprise.ids.every((id) => state.pool[id].surprise === true));
    assert.ok(bestIds.every((id) => state.pool[id]), 'the best list keeps its card data');
  });

  test('"surprise" runs only once a day unless forced (switching views costs nothing)', async () => {
    const { fake, run } = await setup();
    await run();
    const first = await run({ mode: 'surprise' });
    const calls = fake.calls.length;
    const again = await run({ mode: 'surprise' });
    assert.equal(fake.calls.length, calls, 'no network calls');
    assert.deepEqual(again.surprise.ids, first.surprise.ids);
  });

  test('a rebuilt best list keeps the surprise list of the day (and the data of its cards)', async () => {
    const { run } = await setup();
    await run();
    const surprise = await run({ mode: 'surprise' });
    const state = await run({ force: true });
    assert.deepEqual(state.surprise.ids, surprise.surprise.ids);
    assert.ok(state.surprise.ids.every((id) => state.pool[id]));
  });

  test('keeps the pool small: only liked albums survive into the next run', async () => {
    const { store, run } = await setup();
    const first = await run();
    const state = await store.load();
    const sentinel = (id) => ({ id, artistId: `a${id}`, title: id, artist: id, url: `https://s.bandcamp.com/album/${id}`, srcs: { x: 1 } });
    state.pool.leftover = sentinel('leftover'); // a stale candidate from the previous run
    state.pool.kept = sentinel('kept');
    state.liked = ['kept'];
    await store.save(state);
    const second = await run({ force: true });
    assert.ok(!('leftover' in second.pool), 'stale candidates are dropped');
    assert.ok('kept' in second.pool, 'liked albums stay');
    assert.ok(first.today.ids.length > 0);
  });

  test('reports not_logged_in when nobody is signed in', async () => {
    const store = createMemoryStore();
    await refresh({ fetch: async () => ({ json: async () => ({ error: true }) }), store, tuning: TUNING, now: NOW });
    assert.equal(store.getStatus().running, false);
    assert.equal(store.getStatus().error, 'not_logged_in');
  });
});

describe('resilience', () => {
  test('stops after repeated failures instead of hammering Bandcamp (circuit breaker)', async () => {
    const { fake, store, run } = await setup();
    fake.failures.push({ match: /src\d+\.bandcamp\.com/, status: 429 });
    await run();
    assert.equal(store.getStatus().error, 'rate_limited');
    assert.ok(sourcePageCalls(fake) < 60, `made ${sourcePageCalls(fake)} source requests`);
    assert.equal(store.peek()?.today ?? null, null, "a failed run doesn't publish a list");
  });

  test('a 404 source is skipped without tripping the breaker', async () => {
    const { fake, store, run } = await setup();
    fake.failures.push({ match: /src(1|2|3|4|5|6|7|8|9)\.bandcamp\.com/, status: 404 });
    const state = await run();
    assert.equal(state.today.ids.length, DAILY_COUNT);
    assert.equal(store.getStatus().error, undefined);
  });

  test('a transient 503 is retried and the run still succeeds', async () => {
    const { fake, store, run } = await setup();
    fake.failures.push({ match: /src3\.bandcamp\.com/, status: 503, times: 2 });
    const state = await run();
    assert.equal(state.today.ids.length, DAILY_COUNT);
    assert.equal(store.getStatus().error, undefined);
  });
});

describe('variety', () => {
  test('two runs over the same library (a reinstall) do not return the same list: albums are drawn at random, from the whole library', async () => {
    const options = { libraryCount: 600, wishlistCount: 100, candidateCount: 1500, recsPerPage: 10 };
    const first = await (await setup(options)).run();
    const second = await (await setup(options)).run();
    const a = new Set(first.today.ids);
    const same = second.today.ids.filter((id) => a.has(id)).length;
    assert.ok(same < DAILY_COUNT * 0.8, `${same} of ${DAILY_COUNT} were the same`);
    const read = (state) => Object.keys(state.sampled).filter((url) => /src(\d+)/.test(url)).map((url) => Number(url.match(/src(\d+)/)[1]));
    assert.ok(new Set(read(first)).size > 0 && read(first).some((n) => n < 300) && read(first).some((n) => n >= 300), 'the albums read are spread over the whole library, not only the newest');
  });
});

describe('tags of candidates', () => {
  test('are read once: the next list of the day finds them in the cache', async () => {
    const ctx = await setup({ libraryCount: 120, wishlistCount: 0, candidateCount: 300, recsPerPage: 10, candidateTags: (i) => (i % 2 ? ['pop'] : ['ebm']) });
    await ctx.run();
    await ctx.run({ mode: 'surprise' });
    const reads = {};
    for (const call of ctx.fake.calls) if (/cand\d+\.bandcamp\.com/.test(call.url)) reads[call.url] = (reads[call.url] || 0) + 1;
    assert.ok(Object.keys(reads).length > 100, 'candidates were checked');
    assert.ok(Object.values(reads).every((n) => n === 1), 'and none of them twice');
    const state = await ctx.store.load();
    assert.ok(Object.keys(state.tagCache).length > 100);
  });

  test('are read again after a month, and the cache does not grow without limit', async () => {
    const ctx = await setup({ libraryCount: 60, wishlistCount: 0, candidateCount: 200, recsPerPage: 8 });
    await ctx.run();
    const state = await ctx.store.load();
    const ids = Object.keys(state.tagCache);
    state.tagCache[ids[0]].at = Date.now() - 31 * 86_400_000;
    for (let i = 0; i < 1600; i++) state.tagCache[`x${i}`] = { t: 'a', at: Date.now() - i };
    await ctx.store.save(state);
    await ctx.run({ mode: 'surprise', force: true });
    const after = await ctx.store.load();
    assert.ok(Object.keys(after.tagCache).length <= 1500);
  });
});

describe('lists built around genres the user picked', () => {
  const metalOptions = {
    libraryCount: 120, wishlistCount: 0, candidateCount: 600,
    sourceTags: (n) => (n % 4 === 0 ? ['metal', 'doom'] : ['pop']),             // a quarter of the user's albums are metal
    candidateTags: (i) => (i % 2 === 0 ? ['metal'] : ['pop']),
  };
  const setupTags = async (options = metalOptions) => {
    const ctx = await setup(options);
    const runTags = (extra = {}) => refreshTags({ fetch: ctx.fake.fetch, store: ctx.store, tags: ['metal'], tuning: TUNING, now: NOW, ...extra });
    return { ...ctx, runTags };
  };
  const candidateIndex = (state, id) => Number(state.pool[id].url.match(/cand(\d+)/)[1]);

  test('starts from the user\'s own albums of that genre: scans for them, then lists only albums of the genre', async () => {
    const { store, runTags, run } = await setupTags();
    await run(); // today's best list exists first, with its own data
    store.statusLog.length = 0;
    const state = await runTags();
    const list = state.tagLists.metal;
    assert.equal(list.ids.length, DAILY_COUNT);
    assert.ok(list.ids.every((id) => candidateIndex(state, id) % 2 === 0), 'only metal albums');
    assert.ok(store.statusLog.some((s) => s.phase === PHASE.SCANNING) || Object.keys(state.albumTags).length > 0);
    assert.equal(store.getStatus().error, undefined);
    assert.equal(store.getStatus().mode, 'tags');
    assert.ok(state.today.ids.every((id) => state.pool[id]), 'the best list keeps its card data');
  });

  test('with very few albums of the genre it looks one step further, to albums Bandcamp recommended, up to a small minimum', async () => {
    const { store, runTags } = await setupTags({
      libraryCount: 40, wishlistCount: 0, candidateCount: 600, recsPerPage: 5,
      sourceTags: (n) => (n % 13 === 0 ? ['metal'] : ['pop']),                    // 4 metal albums in 40
      candidateTags: (i) => (i % 2 === 0 ? ['metal'] : ['pop']),
    });
    const state = await runTags();
    const ids = state.tagLists.metal.ids;
    assert.ok(ids.length >= 20, `got ${ids.length}`);
    assert.ok(ids.every((id) => candidateIndex(state, id) % 2 === 0), 'only metal albums');
    const hops = ids.map((id) => Boolean(state.pool[id].hop));
    assert.ok(hops.some(Boolean), 'some come from the recommended ones');
    assert.equal(hops.indexOf(true), hops.length - hops.filter(Boolean).length, 'and they come last');
    assert.ok(Object.keys(state.albumTags).length <= 40, 'their tags did not enter the taste profile');
    assert.equal(store.getStatus().error, undefined);
  });

  test('an album hidden from a genre list is not where the next list of that genre looks one step further', async () => {
    const { store, runTags } = await setupTags({
      libraryCount: 40, wishlistCount: 0, candidateCount: 600, recsPerPage: 5,
      sourceTags: (n) => (n % 13 === 0 ? ['metal'] : ['pop']), candidateTags: (i) => (i % 2 === 0 ? ['metal'] : ['pop']),
    });
    const steppedFrom = (state) => new Set(Object.values(state.pool).filter((c) => !c.kept).flatMap((c) => Object.keys(c.srcs || {})).filter((url) => /\/\/cand/.test(url)));
    const first = await runTags({ now: new Date(2026, 0, 1, 12) });
    const used = steppedFrom(first);
    assert.ok(used.size > 1);
    const hidden = Object.values(first.pool).find((c) => used.has(c.url));
    first.scoped[hidden.id] = { keys: ['metal'], artistId: hidden.artistId, near: [] };
    first.sampled = {};                       // (so that every album could be read again)
    await store.save(first);
    const second = steppedFrom(await runTags({ now: new Date(2026, 0, 2, 12), force: true }));
    assert.ok(second.size > 0);
    assert.ok(!second.has(hidden.url));
  });

  test('a list of a big genre starts from other albums of the user each time, not always from the same ones', async () => {
    const { fake, store, run, runTags } = await setupTags({ libraryCount: 300, wishlistCount: 0, candidateCount: 3000, sourceTags: () => ['metal'], candidateTags: () => ['metal'] });
    await run();
    const known = await store.load();      // the background scan has gone through the whole library: a list only knows the genres of what was read
    await scanSources({ fetch: fake.fetch, state: known, count: 300, tuning: TUNING });
    assert.equal(Object.keys(known.albumTags).length, 300);
    await store.save(known);
    const readBy = async (day) => {
      fake.calls.length = 0;
      await runTags({ now: new Date(2026, 0, day, 12), force: true });
      return new Set(fake.calls.map((c) => c.url).filter((url) => /\/\/src\d+/.test(url)));
    };
    const first = await readBy(1);
    const second = await readBy(2);
    assert.ok(first.size >= 50 && second.size >= 50);
    const again = [...second].filter((url) => first.has(url)).length;
    assert.ok(again < second.size / 4, `${again} of ${second.size} read again`);
  });

  test('the discovery section takes an album wherever its page has the genre: Bandcamp gives an artist\'s tags in alphabetical order', async () => {
    const found = Array.from({ length: 60 }, (_, i) => ({ id: 700000 + i, artistId: 710000 + i, title: `F${i}`, artist: `FA${i}`, url: `https://found${i}.bandcamp.com/album/f` }));
    const { runTags } = await setupTags({ ...metalOptions, sourceTags: () => ['pop'], discover: () => found, discoverPageTags: () => ['alternative', 'coldwave', 'darkwave', 'ebm', 'goth', 'shoegaze'] });
    const state = await runTags({ tags: ['shoegaze'] });
    assert.equal(state.tagLists.shoegaze.discover.length, 20);
  });

  test('a list with enough albums is not filled up to 50 with albums that do not match', async () => {
    const { runTags } = await setupTags({
      libraryCount: 120, wishlistCount: 0, candidateCount: 400, recsPerPage: 8,
      sourceTags: (n) => (n % 4 === 0 ? ['metal'] : ['pop']),
      candidateTags: (i) => (i % 20 === 0 ? ['metal'] : ['pop']),                 // few metal candidates
    });
    const state = await runTags();
    const ids = state.tagLists.metal.ids;
    assert.ok(ids.length > 0 && ids.length < 50);
    assert.ok(ids.every((id) => candidateIndex(state, id) % 20 === 0), 'only metal albums');
  });

  test('a genre list takes an album wherever its page has the genre, and never one without it', async () => {
    const { runTags } = await setupTags({
      ...metalOptions,
      candidateTags: (i) => (i % 2 === 0 ? (i % 4 === 0 ? ['metal'] : ['folk', 'indie', 'lo-fi', 'emo', 'metal']) : ['pop']), // half of the metal ones have it 5th
    });
    const state = await runTags();
    const ids = state.tagLists.metal.ids;
    assert.ok(ids.length > 0);
    assert.ok(ids.every((id) => candidateIndex(state, id) % 2 === 0));
    assert.ok(ids.some((id) => candidateIndex(state, id) % 4 === 2), 'albums with the genre as their 5th tag get in too');
  });

  test('a broad genre (electronic, rock...) typed by the user is searched like any other: it is not dropped', async () => {
    const { runTags } = await setupTags();
    const mixed = await runTags({ tags: ['rock', 'metal'] });
    assert.deepEqual(Object.keys(mixed.tagLists), ['metal+rock'], 'both are kept');
  });

  test('a song in the Liked list counts as one of the user\'s own albums of its genre: a list can start from it', async () => {
    const { store, fake, runTags, run } = await setupTags({ ...metalOptions, sourceTags: () => ['pop'] }); // nothing metal in the library
    const state = await run();
    const metalId = state.today.ids.find((id) => candidateIndex(state, id) % 2 === 0);
    await applyFeedback({ fetch: fake.fetch, store, id: metalId, kind: 'save', index: 0, track: 'Song', tuning: TUNING });
    const result = await runTags();
    assert.equal(store.getStatus().error, undefined, 'no "no seeds" error');
    assert.ok(result.tagLists.metal && result.tagLists.metal.ids.length > 0);
  });

  test('no list, and a clear reason, when none of the user\'s albums has the genre', async () => {
    const { store, runTags } = await setupTags({ ...metalOptions, sourceTags: () => ['pop'] });
    const state = await runTags();
    assert.equal(state.tagLists.metal, undefined);
    assert.equal(store.getStatus().error, 'no_seeds');
    assert.deepEqual(store.getStatus().tagLabels, ['metal']);
  });

  describe('albums from Bandcamp discovery', () => {
    const album = (n, extra = {}) => ({ id: 7000000 + n, artistId: 7100000 + n, title: `Found ${n}`, artist: `Found Artist ${n}`, url: `https://found${n}.bandcamp.com/album/found-${n}`, ...extra });
    const found = Array.from({ length: 30 }, (_, n) => album(n));
    const discoverCalls = (fake) => fake.calls.filter((c) => /discover_web/.test(c.url));
    const noMetal = { ...metalOptions, sourceTags: () => ['pop'] };   // none of the user's albums has the genre

    test('a list with fewer than 20 albums of the user\'s own gets a second section: up to 20 albums from discovery, nothing owned, one per artist', async () => {
      const few = { ...metalOptions, sourceTags: (n) => (n % 4 === 0 ? ['metal'] : ['pop']), candidateTags: (i) => (i % 80 === 0 ? ['metal'] : ['pop']) };
      const own = createFakeBandcamp(few).collection[0];                          // (the fake always builds the same library)
      const list = [
        album(1, { id: Number(own.tralbum_id), artistId: 1 }),                    // the user owns this album
        album(2, { artistId: Number(own.band_id), artist: own.band_name }),       // ...and this artist
        album(3), album(4, { artistId: 7100003 }),                                // two albums of one artist: one is left
        ...found.slice(5),
      ];
      const { store, runTags } = await setupTags({ ...few, discover: () => list });
      const state = await runTags();
      const section = state.tagLists.metal.discover;
      assert.equal(section.length, 20);
      assert.equal(new Set(section).size, 20);
      assert.equal(new Set(artistsOf(state, section)).size, 20, 'one album per artist');
      assert.ok(!section.includes(String(own.tralbum_id)) && !section.includes('7000002'), 'nothing the user owns');
      assert.ok(!(section.includes('7000003') && section.includes('7000004')), 'two albums of one artist are never both there');
      assert.ok(section.every((id) => state.pool[id] && state.pool[id].discover === true), 'their cards are in the pool');
      assert.ok(state.tagLists.metal.ids.length < 20);
      assert.equal(state.tagLists.metal.discoverFailed, undefined);
      assert.equal(store.getStatus().error, undefined);
    });

    test('with none of the user\'s albums of the genre the list is empty, and the discovery section is still there', async () => {
      const { store, runTags } = await setupTags({ ...noMetal, discover: () => found });
      const state = await runTags();
      assert.deepEqual(state.tagLists.metal.ids, []);
      assert.equal(state.tagLists.metal.discover.length, 20);
      assert.equal(store.getStatus().error, undefined, 'not an error: the page says nothing was found in the collection');
      assert.equal(store.getStatus().running, false);
    });

    test('nothing in the collection and nothing on discovery: no list, and the same reason as before', async () => {
      const { store, runTags } = await setupTags({ ...noMetal, discover: () => [] });
      const state = await runTags();
      assert.equal(state.tagLists.metal, undefined);
      assert.equal(store.getStatus().error, 'no_seeds');
    });

    test('when discovery does not answer the list of the user\'s own is kept, and says discovery failed', async () => {
      const ctx = await setupTags({ ...metalOptions, libraryCount: 120, sourceTags: (n) => (n % 4 === 0 ? ['metal'] : ['pop']), candidateTags: (i) => (i % 80 === 0 ? ['metal'] : ['pop']), discover: () => found });
      ctx.fake.failures.push({ match: /discover_web/, status: 500 });
      const state = await ctx.runTags();
      assert.ok(Array.isArray(state.tagLists.metal.ids), 'the list is saved, whatever it holds');
      assert.deepEqual(state.tagLists.metal.discover, []);
      assert.equal(state.tagLists.metal.discoverFailed, true);
      assert.equal(ctx.store.getStatus().error, undefined);
    });

    test('when discovery does not answer and the collection has nothing, the error says so', async () => {
      const ctx = await setupTags({ ...noMetal, discover: () => found });
      ctx.fake.failures.push({ match: /discover_web/, status: 500 });
      const state = await ctx.runTags();
      assert.equal(state.tagLists.metal, undefined);
      assert.match(ctx.store.getStatus().error, /discover/i);
    });

    test('a full list does not ask discovery at all', async () => {
      const ctx = await setupTags({ ...metalOptions, discover: () => found });
      const state = await ctx.runTags();
      assert.ok(state.tagLists.metal.ids.length >= 20);
      assert.equal(discoverCalls(ctx.fake).length, 0);
      assert.equal(state.tagLists.metal.discover, undefined);
    });

    test('with several genres each one is asked for, and each takes its turn in the section', async () => {
      const byTag = (tag) => Array.from({ length: 15 }, (_, n) => album(tag === 'doom' ? 100 + n : n));
      const ctx = await setupTags({ ...noMetal, discover: byTag });
      const state = await ctx.runTags({ tags: ['metal', 'doom'] });
      const asked = discoverCalls(ctx.fake).map((c) => JSON.parse(c.body).tag_norm_names[0]).sort();
      assert.deepEqual(asked, ['doom', 'metal'], 'one request for each');
      const section = state.tagLists['doom+metal'].discover;
      assert.equal(section.length, 20);
      assert.ok(section.some((id) => Number(id) < 7000100) && section.some((id) => Number(id) >= 7000100), 'both genres are in it');
    });

    test('a tag the user typed is asked for the way Bandcamp spells it ("post-punk"), and also as the key ("postpunk")', async () => {
      const ctx = await setupTags({ ...noMetal, discover: () => found });
      await ctx.runTags({ tags: ['postpunk'], labels: { postpunk: 'post punk' } });
      const asked = discoverCalls(ctx.fake).map((c) => JSON.parse(c.body).tag_norm_names[0]).sort();
      assert.deepEqual(asked, ['post-punk', 'postpunk']);
    });

    test('the typed text is kept as the name of the tag, unless one of the user\'s albums already gave it', async () => {
      const ctx = await setupTags({ ...noMetal, discover: () => found });
      const state = await ctx.runTags({ tags: ['postpunk'], labels: { postpunk: 'post punk' } });
      assert.equal(state.tagLabels.postpunk, 'post punk');
      const kept = await setupTags({ ...noMetal, discover: () => found });
      const saved = await kept.store.load();
      await kept.store.save({ ...saved, tagLabels: { postpunk: 'post-punk' } });
      const again = await kept.runTags({ tags: ['postpunk'], labels: { postpunk: 'post punk' } });
      assert.equal(again.tagLabels.postpunk, 'post-punk');
    });

    test('without the typed text a known genre is still asked for in every spelling', async () => {
      const ctx = await setupTags({ ...noMetal, discover: () => found });
      await ctx.runTags({ tags: ['postpunk'] });
      assert.deepEqual(discoverCalls(ctx.fake).map((c) => JSON.parse(c.body).tag_norm_names[0]), ['postpunk', 'post-punk']);
    });

    test('they stay out of the other lists, and their cards are kept in the pool while the list lasts', async () => {
      const ctx = await setupTags({ ...metalOptions, sourceTags: (n) => (n % 4 === 0 ? ['metal'] : ['pop']), discover: () => found });
      await ctx.runTags({ tags: ['doom'] }); // (a genre of its own, which only the discovery page has)
      const state = await ctx.run({ force: true });
      const section = state.tagLists.doom ? state.tagLists.doom.discover : [];
      assert.ok(section.every((id) => state.pool[id]), 'kept while the list is from today');
      assert.ok(rankedCandidates(state).every((candidate) => !candidate.discover), 'never ranked for other lists');
      assert.ok(state.today.ids.every((id) => !section.includes(id)), 'the section of a genre list never goes into Best matches');
    });

    test('a short list of today that has no discovery section (built before it existed) gets only that section, and the rest is left as it was', async () => {
      const few = { ...metalOptions, candidateTags: (i) => (i % 80 === 0 ? ['metal'] : ['pop']) };
      const ctx = await setupTags({ ...few, discover: () => found });
      const first = await ctx.runTags();
      const saved = await ctx.store.load();
      delete saved.tagLists.metal.discover;                                       // as an older version saved it
      delete saved.tagLists.metal.discoverFailed;
      await ctx.store.save(saved);
      assert.equal(needsDiscover(saved.tagLists.metal), true);
      const sources = sourcePageCalls(ctx.fake);
      const state = await ctx.runTags();
      assert.deepEqual(state.tagLists.metal.ids, first.tagLists.metal.ids, 'the albums of the list are the same');
      assert.equal(state.tagLists.metal.discover.length, 20);
      assert.equal(sourcePageCalls(ctx.fake), sources, 'no album of the user was read again');
      assert.equal(needsDiscover(state.tagLists.metal), false);
      const calls = ctx.fake.calls.length;
      await ctx.runTags();
      assert.equal(ctx.fake.calls.length, calls, 'and then asking again is free');
    });

    test('a list whose discovery did not answer asks again the next time it is chosen', async () => {
      const ctx = await setupTags({ ...metalOptions, candidateTags: (i) => (i % 80 === 0 ? ['metal'] : ['pop']), discover: () => found });
      ctx.fake.failures.push({ match: /discover_web/, status: 500, times: 3 });
      const first = await ctx.runTags();
      assert.equal(first.tagLists.metal.discoverFailed, true);
      assert.equal(needsDiscover(first.tagLists.metal), true);
      const state = await ctx.runTags();
      assert.equal(state.tagLists.metal.discover.length, 20);
      assert.equal(state.tagLists.metal.discoverFailed, undefined);
    });

    describe('Load more albums', () => {
      const many = Array.from({ length: 200 }, (_, n) => album(n));
      const fewMetal = { ...metalOptions, candidateTags: (i) => (i % 80 === 0 ? ['metal'] : ['pop']) };
      const more = (ctx) => moreDiscover({ fetch: ctx.fake.fetch, store: ctx.store, tags: ['metal'], tuning: TUNING, now: NOW });

      test('adds 20 more to the section, none of them already in the list, one per artist', async () => {
        const ctx = await setupTags({ ...fewMetal, discover: () => many });
        const first = await ctx.runTags();
        const before = [...first.tagLists.metal.discover];
        const ids = await more(ctx);
        const state = await ctx.store.load();
        assert.equal(ids.length, 20);
        assert.deepEqual(state.tagLists.metal.discover, [...before, ...ids], 'at the end, the rest untouched');
        assert.equal(new Set(state.tagLists.metal.discover).size, 40);
        assert.equal(new Set(artistsOf(state, state.tagLists.metal.discover)).size, 40);
        assert.ok(ids.every((id) => state.pool[id] && state.pool[id].discover === true));
      });

      test('what was read and not shown is used before the next pages are asked for', async () => {
        const ctx = await setupTags({ ...fewMetal, discover: () => many });
        await ctx.runTags();
        const asked = ctx.fake.calls.filter((c) => /discover_web/.test(c.url)).length;
        await more(ctx);
        assert.equal(ctx.fake.calls.filter((c) => /discover_web/.test(c.url)).length, asked, 'no new request for the first click');
      });

      test('when the read albums run out, the next pages are read (from the same slice), until there is nothing more', async () => {
        const ctx = await setupTags({ ...fewMetal, discover: () => many });
        await ctx.runTags();
        let total = 20;
        for (let click = 0; click < 12; click++) {
          const ids = await more(ctx);
          total += ids.length;
          if (!ids.length) break;
        }
        const state = await ctx.store.load();
        assert.equal(state.tagLists.metal.discover.length, total);
        assert.ok(total > 60, `went beyond the first page (${total})`);
        assert.equal(state.tagLists.metal.discoverDone, true, 'and then it says there is nothing more');
        const pages = ctx.fake.calls.filter((c) => /discover_web/.test(c.url)).map((c) => JSON.parse(c.body));
        assert.ok(pages.some((body) => body.cursor !== '*'), 'a cursor was used');
        assert.ok(pages.every((body, i) => i === 0 || body.cursor === '*' || body.slice === pages.find((first) => first.tag_norm_names[0] === body.tag_norm_names[0]).slice), 'the slice does not change between pages');
      });

      test('nothing more at all: no ids, the list is marked done', async () => {
        const ctx = await setupTags({ ...fewMetal, discover: () => found.slice(0, 20) });
        await ctx.runTags();
        assert.deepEqual(await more(ctx), []);
        assert.equal((await ctx.store.load()).tagLists.metal.discoverDone, true);
      });

      test('it never adds what the user owns or hid', async () => {
        const ctx = await setupTags({ ...fewMetal, discover: () => many });
        const first = await ctx.runTags();
        const hidden = await ctx.store.load();
        const target = many.find((item) => !first.tagLists.metal.discover.includes(String(item.id)));
        hidden.avoid[String(target.id)] = { artistId: String(target.artistId), near: [] };
        await ctx.store.save(hidden);
        const ids = await more(ctx);
        assert.ok(!ids.includes(String(target.id)));
      });

      test('a list that was not made gives nothing; one of another day still grows', async () => {
        const ctx = await setupTags({ ...fewMetal, discover: () => many });
        assert.deepEqual(await more(ctx), [], 'no list yet');
        await ctx.runTags();
        assert.ok((await moreDiscover({ fetch: ctx.fake.fetch, store: ctx.store, tags: ['metal'], tuning: TUNING, now: new Date(2026, 9, 9, 12) })).length > 0);
      });
    });

    test('hiding one from a genre list keeps it and its artist out of that genre\'s lists, as for any other album', async () => {
      const { store, fake, runTags } = await setupTags({ ...noMetal, discover: () => found });
      const first = await runTags();
      const [id] = first.tagLists.metal.discover;
      await applyFeedback({ fetch: fake.fetch, store, id, kind: 'dislike', tags: ['metal'], tuning: TUNING });
      const state = await store.load();
      assert.deepEqual(state.scoped[id].keys, ['metal']);
      assert.equal(state.scoped[id].artistId, state.pool[id].artistId);
      assert.equal(state.dismissed.includes(id), false, 'the genre only: not hidden everywhere');
    });
  });

  test('discoverTags: the key and the hyphenated spelling of the label, both', () => {
    assert.deepEqual(discoverTags('postpunk', 'post-punk'), ['postpunk', 'post-punk']);
    assert.deepEqual(discoverTags('darkwave', 'dark wave'), ['darkwave', 'dark-wave']);
    assert.deepEqual(discoverTags('metal', 'METAL'), ['metal']);
    assert.deepEqual(discoverTags('metal', undefined), ['metal']);
  });

  test('asking again is free, on any day; a refresh brings a list without what was played', async () => {
    const { fake, runTags, store } = await setupTags();
    const first = await runTags();
    const calls = fake.calls.length;
    const again = await runTags();
    assert.equal(fake.calls.length, calls, 'no network calls');
    assert.deepEqual(again.tagLists.metal.ids, first.tagLists.metal.ids);
    const state = await store.load();
    for (const id of first.tagLists.metal.ids) markPlayed(state, id);
    await store.save(state);
    const next = await runTags({ now: new Date(2026, 9, 8, 12), force: true });
    assert.equal(next.tagLists.metal.date, '2026-10-08');
    assert.equal(next.tagLists.metal.ids.filter((id) => first.tagLists.metal.ids.includes(id)).length, 0);
  });

  test('different genre sets keep their own lists on the same day', async () => {
    const { runTags } = await setupTags();
    await runTags({ tags: ['metal'] });
    const state = await runTags({ tags: ['doom', 'metal'] });
    assert.deepEqual(Object.keys(state.tagLists).sort(), ['doom+metal', 'metal']);
  });
});

describe('one more album for a list', () => {
  const extend = (ctx, extra = {}) => extendList({ fetch: ctx.fake.fetch, store: ctx.store, tuning: TUNING, now: NOW, ...extra });

  test('adds a new album at the end of the best list, one that is not in it yet', async () => {
    const ctx = await setup();
    const state = await ctx.run();
    const before = [...state.today.ids];
    const id = await extend(ctx);
    const after = (await ctx.store.load()).today.ids;
    assert.ok(id && !before.includes(id));
    assert.deepEqual(after, [...before, id], 'at the end, the rest untouched');
    const saved = await ctx.store.load();
    assert.ok(saved.pool[id], 'with the data of its card');
    const artists = after.map((a) => saved.pool[a].artistId);
    assert.equal(new Set(artists).size, artists.length, 'still one album per artist');
  });

  test('works for the surprise list and for a genre list too', async () => {
    const ctx = await setup({ libraryCount: 120, wishlistCount: 0, candidateCount: 600, sourceTags: (n) => (n % 4 === 0 ? ['metal'] : ['pop']), candidateTags: (i) => (i % 2 === 0 ? ['metal'] : ['pop']) });
    await ctx.run();
    await ctx.run({ mode: 'surprise' });
    await refreshTags({ fetch: ctx.fake.fetch, store: ctx.store, tags: ['metal'], tuning: TUNING, now: NOW });
    const surpriseId = await extend(ctx, { view: 'surprise' });
    assert.ok(surpriseId);
    const tagId = await extend(ctx, { view: 'tags', tags: ['metal'] });
    const saved = await ctx.store.load();
    assert.ok(tagId && saved.tagLists.metal.ids.at(-1) === tagId);
    assert.ok(Number(saved.pool[tagId].url.match(/cand(\d+)/)[1]) % 2 === 0, 'a metal album');
  });

  test('a replacement for a genre list is really of that genre, even after the checked candidates run out', async () => {
    const ctx = await setup({ libraryCount: 120, wishlistCount: 0, candidateCount: 600, sourceTags: (n) => (n % 4 === 0 ? ['metal'] : ['pop']), candidateTags: (i) => (i % 2 === 0 ? ['metal'] : ['pop']) });
    await refreshTags({ fetch: ctx.fake.fetch, store: ctx.store, tags: ['metal'], tuning: TUNING, now: NOW });
    const isMetal = (state, id) => Number(state.pool[id].url.match(/cand(\d+)/)[1]) % 2 === 0;
    let found = 0;
    for (let i = 0; i < 20; i++) {
      const id = await extend(ctx, { view: 'tags', tags: ['metal'] });
      if (!id) break; // nothing of the genre left to offer: better no replacement than one of another genre
      found++;
      assert.ok(isMetal(await ctx.store.load(), id), `replacement ${i + 1} is a metal album`);
    }
    assert.ok(found >= 5, `found ${found}`);
  });

  test('keeps finding new albums, reading a few more of the user\'s albums when the run\'s leftovers are used up', async () => {
    const ctx = await setup({ libraryCount: 100, wishlistCount: 0, candidateCount: 120, recsPerPage: 6 });
    await ctx.run();
    const found = [];
    for (let i = 0; i < 25; i++) { const id = await extend(ctx); if (id) found.push(id); }
    assert.ok(found.length >= 20, `found ${found.length}`);
    assert.equal(new Set(found).size, found.length, 'never the same album twice');
    assert.ok(sourcePageCalls(ctx.fake) > 80, 'it did read more albums');
  });

  test('answers null when there is no list of that kind today', async () => {
    const ctx = await setup();
    await ctx.run();
    assert.equal(await extend(ctx, { view: 'surprise' }), null);
    assert.equal(await extend(ctx, { now: new Date(2026, 9, 9, 12) }), null, 'or if the list is from another day');
  });
});

describe('taste bootstrap', () => {
  test('the first run reads many more albums to learn the genre profile, once', async () => {
    const { fake, store, run } = await setup({ libraryCount: 400, wishlistCount: 0, sourceTags: () => ['metal'] });
    const first = await run();
    assert.ok(first.tasteBootstrapped);
    assert.ok(Object.keys(first.sampled).length >= 100, `read ${Object.keys(first.sampled).length}`);
    assert.ok(store.statusLog.some((s) => s.bootstrap === true));
    const before = sourcePageCalls(fake);
    await run({ force: true });
    assert.ok(sourcePageCalls(fake) - before < 100, 'later runs go back to the normal amount');
  });

  test('a list built before the profile existed is rebuilt once, even on the same day', async () => {
    const { store, run } = await setup();
    const first = await run();
    const saved = await store.load();
    saved.tasteBootstrapped = false; // what a state saved by the previous version looks like
    await store.save(saved);
    const second = await run();
    assert.equal(second.today.ids.length, first.today.ids.length);
    assert.ok(second.tasteBootstrapped);
    const third = await run();
    assert.deepEqual(third.today.ids, second.today.ids, 'and not again');
  });
});

describe('taste (genre tags)', () => {
  const tasteOptions = {
    libraryCount: 200, candidateCount: 900,
    sourceTags: () => ['metal', 'noise'],                        // everything the user owns is metal / noise
    candidateTags: (i) => (i % 2 === 0 ? ['metal', 'noise'] : ['schlager']),
  };
  const candidateIndex = (state, id) => Number(state.pool[id].url.match(/cand(\d+)/)[1]);

  test('builds a genre profile from the user\'s own albums, one count per source', async () => {
    const { run } = await setup(tasteOptions);
    const state = await run();
    assert.ok(state.tasteTags.metal > 0 && state.tasteTags.noise > 0);
    assert.equal(state.tasteTags.schlager, undefined);
    const sources = Object.keys(state.sampled).length;
    assert.ok(state.tasteTags.metal <= sources * 1.01, 'each source is counted once');
  });

  test('best matches prefer albums whose tags fit the taste', async () => {
    const { run } = await setup(tasteOptions);
    const state = await run();
    const fitting = state.today.ids.filter((id) => candidateIndex(state, id) % 2 === 0).length;
    assert.ok(fitting >= DAILY_COUNT * 0.6, `expected mostly fitting albums, got ${fitting}/${DAILY_COUNT}`);
  });

  test('surprise never picks an album that shares nothing with the taste', async () => {
    const { run } = await setup(tasteOptions);
    await run();
    const state = await run({ mode: 'surprise' });
    assert.ok(state.surprise.ids.every((id) => candidateIndex(state, id) % 2 === 0));
  });

  test('works when pages have no tags at all', async () => {
    const { run } = await setup();
    const state = await run();
    assert.equal(state.today.ids.length, DAILY_COUNT);
    assert.deepEqual(state.tasteTags, {});
  });
});

describe('feedback', () => {
  async function withList() {
    const ctx = await setup();
    const state = await ctx.run();
    return { ...ctx, state, id: state.today.ids[0] };
  }
  const apply = (ctx, kind, id = ctx.id) => applyFeedback({ fetch: ctx.fake.fetch, store: ctx.store, id, kind, tuning: TUNING });

  test('like → unlike restores neutral and leaves a tombstone', async () => {
    const ctx = await withList();
    let state = await apply(ctx, 'like');
    assert.deepEqual(state.liked, [ctx.id]);
    assert.ok(Object.values(state.sourceLikes).some((n) => n > 0));
    state = await apply(ctx, 'unlike');
    assert.deepEqual(state.liked, []);
    assert.ok(Object.values(state.sourceLikes).every((n) => n === 0));
    assert.match(state.votes[ctx.id], /^u\./);
  });

  test('a like also reads the liked album’s own recommendations right away', async () => {
    const ctx = await withList();
    const likedUrl = ctx.state.pool[ctx.id].url;
    const poolBefore = Object.keys((await ctx.store.load()).pool).length;
    const state = await apply(ctx, 'like');
    assert.ok(ctx.fake.calls.some((c) => c.url === likedUrl), 'the liked album page was requested');
    assert.ok(state.sampled[likedUrl], 'and remembered as read');
    assert.ok(Object.keys(state.pool).length >= poolBefore);
  });

  test('the wishlist is kept apart from the like: a heart is not a like, a like is not a heart', async () => {
    const ctx = await withList();
    let state = await apply(ctx, 'wish');
    assert.deepEqual(state.wishlisted, [ctx.id]);
    assert.deepEqual(state.liked, [], 'the wishlist is not a like');
    assert.ok(Object.values(state.sourceLikes).every((n) => n === 0), 'and does not move the thermometer');
    assert.ok(state.sampled[ctx.state.pool[ctx.id].url], 'but its own recommendations are read');
    state = await apply(ctx, 'like');
    assert.deepEqual(state.liked, [ctx.id]);
    state = await apply(ctx, 'unlike');
    assert.deepEqual(state.wishlisted, [ctx.id], 'removing the like leaves the wishlist as it was');
    state = await apply(ctx, 'unwish');
    assert.deepEqual(state.wishlisted, []);
    state = await apply(ctx, 'unwish');
    assert.deepEqual(state.wishlisted, [], 'repeating it changes nothing');
  });

  test('a dislike never touches the wishlist, and it replaces a like instead of adding to it', async () => {
    const ctx = await withList();
    await apply(ctx, 'wish');
    await apply(ctx, 'like');
    let state = await apply(ctx, 'dislike');
    assert.deepEqual(state.wishlisted, [ctx.id]);
    assert.deepEqual(state.liked, []);
    assert.deepEqual(state.dismissed, [ctx.id]);
    assert.ok(Object.values(state.sourceLikes).every((n) => n === 0), 'the like no longer counts');
    state = await apply(ctx, 'like');
    assert.deepEqual(state.dismissed, [], 'liking an album that was hidden brings it back');
    assert.ok(Object.values(state.sourceDislikes).every((n) => n === 0), 'and takes the dislike back');
  });

  test('"don\'t show music like this" remembers the artist and the albums Bandcamp pairs with it; undoing it forgets them', async () => {
    const ctx = await withList();
    const hidden = ctx.state.pool[ctx.id];
    let state = await apply(ctx, 'dislike');
    assert.deepEqual(state.dismissed, [ctx.id]);
    assert.equal(state.avoid[ctx.id].artistId, hidden.artistId);
    assert.equal(state.avoid[ctx.id].artist, artistKey(hidden));
    assert.ok(state.avoid[ctx.id].near.length > 0, 'its neighbours were read from its page');
    assert.ok(ctx.fake.calls.some((c) => c.url === hidden.url), 'one request to its page');
    state = await apply(ctx, 'undislike');
    assert.deepEqual(state.avoid, {});
    assert.ok(Object.values(state.sourceDislikes).every((n) => n === 0));
  });

  test('hidden from a genre list, an album stays out only of lists of those genres; it still counts as itself elsewhere', async () => {
    const ctx = await withList();
    const hidden = ctx.state.pool[ctx.id];
    let state = await applyFeedback({ fetch: ctx.fake.fetch, store: ctx.store, id: ctx.id, kind: 'dislike', tags: ['ebm'], tuning: TUNING });
    assert.deepEqual(state.dismissed, [], 'no global vote');
    assert.ok(Object.values(state.sourceDislikes).every((n) => n === 0), 'the thermometer is not touched');
    assert.deepEqual(state.avoid, {});
    assert.equal(state.scoped[ctx.id].artistId, hidden.artistId);
    assert.equal(state.scoped[ctx.id].artist, artistKey(hidden));
    assert.deepEqual(state.scoped[ctx.id].keys, ['ebm']);
    assert.ok(state.scoped[ctx.id].near.length > 0);
    state = await applyFeedback({ fetch: ctx.fake.fetch, store: ctx.store, id: ctx.id, kind: 'undislike', tuning: TUNING });
    assert.deepEqual(state.scoped, {}, 'undoing it forgets it');
  });

  test('hiding the same album outside a genre list makes it global, and what was hidden from one genre is absorbed', async () => {
    const ctx = await withList();
    await applyFeedback({ fetch: ctx.fake.fetch, store: ctx.store, id: ctx.id, kind: 'dislike', tags: ['ebm'], tuning: TUNING });
    const state = await apply(ctx, 'dislike');
    assert.deepEqual(state.dismissed, [ctx.id]);
    assert.deepEqual(state.scoped, {});
    assert.ok(state.avoid[ctx.id]);
  });

  test('a hidden album is never replaced by its neighbours or by another album of its artist', async () => {
    const ctx = await withList();
    let state = await apply(ctx, 'dislike');
    const { near, artistId } = state.avoid[ctx.id];
    const next = await ctx.run({ mode: 'surprise', force: true });
    for (const id of next.surprise.ids) {
      assert.ok(!near.includes(id), 'not a neighbour');
      assert.notEqual(next.pool[id].artistId, artistId, 'not the same artist');
    }
  });

  test('the Liked list keeps tracks (not albums), asks for nothing in the votes, and can be added to and taken out of', async () => {
    const ctx = await withList();
    const before = await ctx.store.load();
    const save = (id, index, track, kind = 'save') => applyFeedback({ fetch: ctx.fake.fetch, store: ctx.store, id, kind, index, track, tuning: TUNING });
    let state = await save(ctx.id, 2, 'Third song');
    assert.deepEqual(state.saved, [{ id: ctx.id, i: 2, title: 'Third song' }]);
    assert.deepEqual(state.votes, before.votes, 'no vote');
    assert.deepEqual(state.dismissed, []);
    state = await save(ctx.id, 0, 'First song');
    assert.equal(state.saved.length, 2, 'two tracks of the same album are two items');
    state = await save(ctx.id, 2, 'Third song');
    assert.deepEqual(state.saved.map((entry) => entry.i), [0, 2], 'adding again moves it to the end, never twice');
    state = await save(ctx.id, 0, '', 'unsave');
    assert.deepEqual(state.saved, [{ id: ctx.id, i: 2, title: 'Third song' }]);
  });

  test('the albums of the Liked list feed the search: they are read as sources, are never recommended again, and weigh like the library', async () => {
    const ctx = await withList();
    const url = ctx.state.pool[ctx.id].url;
    const state = await applyFeedback({ fetch: ctx.fake.fetch, store: ctx.store, id: ctx.id, kind: 'save', index: 1, track: 'Song', tuning: TUNING });
    assert.ok(state.sampled[url], 'its page was read right away (recommendations and tags)');
    const next = await ctx.run({ mode: 'surprise', force: true });
    assert.ok(next.pool[ctx.id], 'it stays in the pool');
    assert.ok(!next.surprise.ids.includes(ctx.id), 'and is not recommended again');
    assert.ok(createSourceWeigher(state)(url) > createSourceWeigher({ ...state, saved: [] })(url), 'it counts more than an ordinary source');
  });

  test('albums in the wishlist never come back in a list', async () => {
    const ctx = await withList();
    const [wished] = ctx.state.today.ids;
    await apply(ctx, 'wish', wished);
    const state = await ctx.run({ mode: 'surprise', force: true });
    assert.ok(!state.surprise.ids.includes(wished));
  });

  test('dislike → undislike returns the thermometer to zero and does not become a like', async () => {
    const ctx = await withList();
    let state = await apply(ctx, 'dislike');
    assert.deepEqual(state.dismissed, [ctx.id]);
    assert.ok(Object.values(state.sourceDislikes).some((n) => n > 0));
    state = await apply(ctx, 'undislike');
    assert.deepEqual(state.dismissed, []);
    assert.deepEqual(state.liked, []);
    assert.ok(Object.values(state.sourceDislikes).every((n) => n === 0));
    state = await apply(ctx, 'undislike');
    assert.ok(Object.values(state.sourceDislikes).every((n) => n === 0), 'repeating an undo changes nothing');
  });

  test('albums with a vote never come back in a later list', async () => {
    const ctx = await withList();
    await apply(ctx, 'dislike', ctx.state.today.ids[1]);
    await apply(ctx, 'like', ctx.state.today.ids[2]);
    const next = await ctx.run({ force: true });
    assert.ok(!next.today.ids.includes(ctx.state.today.ids[1]));
    assert.ok(!next.today.ids.includes(ctx.state.today.ids[2]));
  });

  test('ignores feedback for an unknown album', async () => {
    const ctx = await withList();
    const state = await apply(ctx, 'like', '123');
    assert.deepEqual(state.liked, []);
  });
});

describe('the song of a card', () => {
  const albumPage = (title, id) => {
    const attribute = JSON.stringify({ trackinfo: [{ title, track_id: id, file: { 'mp3-128': `https://t4.bcbits.com/stream/${id}` } }] }).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return `<div data-tralbum="${attribute}"></div><a class="tag" href="https://bandcamp.com/discover/ebm">ebm</a>`;
  };
  const fakeFetch = (pages) => async (url) => ({
    ok: true, status: 200, headers: { get: () => null }, text: async () => pages[url] || '<html></html>', json: async () => ({}),
  });
  const withPool = (pool) => createMemoryStore({ ...emptyState(), pool });
  const album = (id) => ({ id, artistId: `a${id}`, title: `Album ${id}`, artist: `Artist ${id}`, url: `https://x${id}.bandcamp.com/album/y`, srcs: {} });

  test('cards of a list made by an older version get their song, and the genres they lacked', async () => {
    const store = withPool({ 1: album('1'), 2: album('2') });
    const fetch = fakeFetch({ 'https://x1.bandcamp.com/album/y': albumPage('First song', 11), 'https://x2.bandcamp.com/album/y': albumPage('Second song', 22) });
    const filled = await fillSongs({ fetch, store, ids: ['1', '2'], tuning: TUNING });
    assert.equal(filled, 2);
    const { pool } = store.peek();
    assert.deepEqual(pool['1'].song, { title: 'First song', i: 0, trackId: '11', url: '' });
    assert.deepEqual(pool['2'].tags, ['ebm']);
  });

  test('a card that already knows its song (or has none) is not read again', async () => {
    const store = withPool({ 1: { ...album('1'), song: { title: 'Known', i: 0, trackId: '5', url: 'https://x1.bandcamp.com/track/k' } }, 2: { ...album('2'), song: null } });
    let calls = 0;
    const fetch = async () => { calls += 1; return { ok: true, status: 200, headers: { get: () => null }, text: async () => '' }; };
    assert.equal(await fillSongs({ fetch, store, ids: ['1', '2'], tuning: TUNING }), 0);
    assert.equal(calls, 0);
  });

  test('a page without a song that streams leaves the song as "none", so it is not asked again', async () => {
    const store = withPool({ 1: album('1') });
    await fillSongs({ fetch: fakeFetch({}), store, ids: ['1'], tuning: TUNING });
    assert.equal(store.peek().pool['1'].song, null);
  });
});

describe('the radio when most candidates are not of the user\'s genres', () => {
  // one candidate in six is of the user's genre: the ones turned down stay high in the ranking, and must not hide the new ones
  const options = { libraryCount: 400, wishlistCount: 0, candidateCount: 3000, recsPerPage: 10, sourceTags: () => ['metal'], candidateTags: (i) => (i % 6 === 0 ? ['metal'] : ['jazz']) };

  test('every batch of the surprise list is full, not smaller each time', async () => {
    const ctx = await setup(options);
    await ctx.run();
    const state = await ctx.run({ mode: 'surprise' });
    assert.equal(state.surprise.ids.length, DAILY_COUNT);
    for (let i = 0; i < 3; i++) {
      const added = await extendListMany({ fetch: ctx.fake.fetch, store: ctx.store, view: 'surprise', count: 50, tuning: TUNING, now: NOW });
      assert.equal(added.length, 50, `batch ${i + 1}`);
    }
    const { surprise, pool } = await ctx.store.load();
    assert.equal(new Set(surprise.ids).size, surprise.ids.length, 'no album twice');
    assert.ok(surprise.ids.every((id) => pool[id].tags.includes('metal')), 'all of the user\'s genre');
  });

  test('the albums of each round are saved as soon as they are found, so the page shows them before the batch is over', async () => {
    const ctx = await setup(options);
    await ctx.run();
    await ctx.run({ mode: 'surprise' });
    for (let i = 0; i < 2; i++) await extendListMany({ fetch: ctx.fake.fetch, store: ctx.store, view: 'surprise', count: 50, tuning: TUNING, now: NOW });
    const start = (await ctx.store.load()).surprise.ids.length;
    const sizes = [];
    const originalSave = ctx.store.save;
    ctx.store.save = async (s) => { sizes.push(s.surprise.ids.length); return originalSave(s); };
    const added = await extendListMany({ fetch: ctx.fake.fetch, store: ctx.store, view: 'surprise', count: 50, tuning: TUNING, now: NOW });
    const steps = [...new Set(sizes)].filter((size) => size > start);
    assert.ok(steps.length >= 2, `the list grew in more than one save: ${sizes.join(', ')}`);
    assert.equal(steps.at(-1), start + added.length);
  });
});

describe('surprise next to a long best list', () => {
  const options = { libraryCount: 200, wishlistCount: 0, candidateCount: 900, recsPerPage: 10, sourceTags: () => ['metal'], candidateTags: () => ['metal'] };

  test('is still full when the radio has made the best list longer than the genres that are checked', async () => {
    const ctx = await setup(options);
    await ctx.run();
    for (let i = 0; i < 3; i++) await extendListMany({ fetch: ctx.fake.fetch, store: ctx.store, view: 'best', count: 50, tuning: TUNING, now: NOW });
    const best = (await ctx.store.load()).today.ids;
    assert.ok(best.length >= 150, `the best list is long: ${best.length}`);
    const state = await ctx.run({ mode: 'surprise' });
    assert.equal(state.surprise.ids.length, DAILY_COUNT);
    assert.ok(state.surprise.ids.every((id) => !best.includes(id)), 'and repeats nothing of the best list');
  });
});

describe('when the albums the collection points at have all been heard', () => {
  // Four albums of the user's: about thirty albums straight from them. Everything else is only reachable one step further.
  const direct = (fake, sources = 4) => new Set(Array.from({ length: sources }, (_, n) => fake.recsFor(n)).flat().map((c) => c.id));
  const discoverAlbums = Array.from({ length: 80 }, (_, i) => ({ id: 700000 + i, artistId: 710000 + i, title: `Found ${i}`, artist: `Found Artist ${i}`, url: `https://found${i}.bandcamp.com/album/found-${i}` }));

  test('Best matches looks one step further, at what the albums close to the taste recommend', async () => {
    const ctx = await setup({ libraryCount: 4, wishlistCount: 0, candidateCount: 2000, sourceTags: () => ['metal'], candidateTags: () => ['metal'] });
    const state = await ctx.run();
    assert.equal(state.today.ids.length, DAILY_COUNT);
    const near = direct(ctx.fake);
    assert.ok(state.today.ids.some((id) => !near.has(Number(id)) && !near.has(id)), 'some albums come from one step further');
  });

  test('Best matches below the minimum gets albums of Bandcamp Discover, in the genres of the collection, up to the minimum and no more', async () => {
    let near;
    const ctx = await setup({
      libraryCount: 2, wishlistCount: 0, candidateCount: 2000, sourceTags: () => ['metal'],
      candidateTags: (i) => (near.has(900000 + i) ? ['metal'] : ['polka']),
      discover: (tag) => (tag === 'metal' ? discoverAlbums : []),
      discoverPageTags: (n) => (n % 5 ? ['metal'] : ['pop', 'rock', 'polka', 'ska', 'metal']),   // one in five is mostly of other genres (they are drawn at random and only three pages are read for each place: with more of them the list would sometimes come short)
    });
    near = direct(ctx.fake, 2);
    const state = await ctx.run();
    assert.equal(state.today.ids.length, 20);
    const found = state.today.ids.filter((id) => String(id).startsWith('7'));
    assert.ok(found.length, 'albums of the discover page fill the list');
    assert.ok(found.every((id) => state.pool[id].tags[0] === 'metal'), 'and only the ones whose own page says they are close to the taste');
    assert.ok(ctx.fake.calls.filter((c) => c.url.endsWith('/api/discover/1/discover_web')).every((c) => JSON.parse(c.body).slice === 'top'), 'best sellers, not whatever was uploaded last');
    assert.ok(ctx.fake.calls.some((c) => c.url.endsWith('/api/discover/1/discover_web')));
  });

  test('Bandcamp Discover is not asked when the list reaches the minimum', async () => {
    let near;
    const ctx = await setup({
      libraryCount: 6, wishlistCount: 0, candidateCount: 2000, sourceTags: () => ['metal'],
      candidateTags: (i) => (near.has(900000 + i) ? ['metal'] : ['polka']),
      discover: (tag) => (tag === 'metal' ? discoverAlbums : []),
    });
    near = new Set(Array.from({ length: 6 }, (_, n) => ctx.fake.recsFor(n)).flat().map((c) => c.id));
    const state = await ctx.run();
    assert.ok(state.today.ids.length >= 20 && state.today.ids.length < DAILY_COUNT, `a short list: ${state.today.ids.length}`);
    assert.ok(!ctx.fake.calls.some((c) => c.url.endsWith('/api/discover/1/discover_web')), 'the discover page was not asked');
    await extendListMany({ fetch: ctx.fake.fetch, store: ctx.store, view: 'best', count: 20, tuning: TUNING, now: NOW });
    assert.ok(!ctx.fake.calls.some((c) => c.url.endsWith('/api/discover/1/discover_web')), 'nor by the radio');
  });
});

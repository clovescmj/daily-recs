// The list "Related to {artist}": which albums get in, how it grows, and "More in this style" when few are related.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extendArtist, moreStyle, needsLook, refreshArtist } from '../src/lib/artist-list.js';
import { refresh } from '../src/lib/recommender.js';
import { createRelated, discoverSlug, stylePairs, styleMatches } from '../src/lib/related.js';
import { hiddenIn, listFor, markPlayed, todayKey } from '../src/lib/state.js';
import { NOVA, createFakeArtist } from './helpers/fake-artist.js';
import { createMemoryStore } from './helpers/memory-store.js';

const TUNING = { delayMs: 0, stagePauseMs: 0, retryDelayMs: 1, pageDelayMs: 0 };
const NOW = new Date();
const on = (days) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + days, 12);

function setup(options) {
  const fake = createFakeArtist(options);
  const store = createMemoryStore();
  const common = { fetch: fake.fetch, store, tuning: TUNING, now: NOW };
  return {
    fake, store, common,
    make: async (extra) => (await refreshArtist({ ...common, artist: NOVA, ...extra })).artistLists[NOVA.id],
    grow: (extra) => extendArtist({ ...common, id: NOVA.id, count: 50, ...extra }),
    list: async () => (await store.load()).artistLists[NOVA.id],
  };
}
const edit = async (store, change) => { const state = await store.load(); change(state); await store.save(state); };
const titles = async (store, ids) => { const { pool } = await store.load(); return ids.map((id) => pool[id].title); };

describe('the albums of the artist', () => {
  test('those on other pages count only when they say so and share a precise genre', async () => {
    const elsewhere = (name) => `https://${name}.bandcamp.com/album/${name}`;
    const mark = (id) => ({ id, artistId: `9${id}`, title: `From ${id}`, artist: `By ${id}`, url: `https://m${id}.bandcamp.com/album/m` });
    const { fake, make } = setup({
      related: 2,
      music: [elsewhere('friend')],
      found: [{ type: 'a', band_name: 'Nova', item_url_path: elsewhere('label') }, { type: 'a', band_name: 'NOVA', item_url_path: elsewhere('namesake') }, { type: 'a', band_name: 'Nova Scotia', item_url_path: elsewhere('other') }],
      extra: {
        [elsewhere('friend')]: { tags: ['shoegaze'], by: 'A friend', recs: [mark('1')] },
        [elsewhere('label')]: { tags: ['shoegaze'], by: 'Nova', recs: [mark('2')] },
        [elsewhere('namesake')]: { tags: ['gospel', 'electronic'], by: 'Nova', recs: [mark('3')] },
      },
    });
    const list = await make();
    const linked = list.search.unread.concat(list.search.waiting).map((album) => album.id);
    const asked = (id) => linked.includes(id) || fake.calls.some(({ url }) => url === `https://m${id}.bandcamp.com/album/m`);
    assert.ok(asked('2'), 'their album on a label');
    assert.ok(!asked('1'), 'an album of someone else that their page links to');
    assert.ok(!asked('3'), 'a namesake');
    assert.ok(!fake.calls.some(({ url }) => url === elsewhere('other')), 'another name is not even read');
  });
});

describe('the list', () => {
  test('is made, kept on any day, and does not touch the others', async () => {
    const { fake, store, common, make } = setup({ related: 60 });
    const list = await make();
    assert.ok(list.ids.length >= 12);
    assert.equal(list.discover, undefined);
    const calls = fake.calls.length;
    assert.deepEqual(await make({ now: on(1) }), list);
    assert.equal(fake.calls.length, calls, 'opened again without reading Bandcamp');
    const state = await store.load();
    assert.deepEqual(listFor(state, 'artist', [NOVA.id], todayKey(on(3))).ids, list.ids);
    assert.ok(list.ids.every((id) => state.pool[id].related));
    const later = await refresh({ ...common, now: on(1) });
    assert.ok(!later.today.ids.some((id) => list.ids.includes(id)));
    assert.ok(list.ids.every((id) => later.pool[id]), 'and its cards stay when a new day is made');
  });

  test('leaves out what shares no genre, the artist, and who the user hid', async () => {
    const { store, make } = setup({ related: 40, tagsOf: (n) => (n % 5 === 4 ? ['electronic', 'polka'] : ['shoegaze', 'dream pop']) });
    const list = await make();
    const shown = await titles(store, list.ids);
    assert.ok(!shown.some((title) => Number(title.split(' ')[1]) % 5 === 4));
    const [hidden] = list.ids;
    await edit(store, (state) => { state.dismissed.push(hidden); });
    assert.ok(hiddenIn(await store.load(), hidden, list));
    assert.ok(!(await make({ force: true })).ids.includes(hidden));
  });

  test('has one album of each artist', async () => {
    const { fake, store, make } = setup({ related: 30 });
    for (const [n, album] of fake.albums.entries()) if (n % 2) album.artist = fake.albums[n - 1].artist;
    const { ids } = await make();
    const { pool } = await store.load();
    assert.equal(new Set(ids.map((id) => pool[id].artist)).size, ids.length);
  });

  test('grows from where it stopped, until everything was found', async () => {
    const { store, make, grow, list } = setup({ related: 90 });
    const first = await make();
    let added = [];
    for (let i = 0; i < 6; i++) added = added.concat(await grow());
    const full = await list();
    assert.deepEqual(full.ids, [...first.ids, ...added]);
    assert.ok(full.ids.length > 80);
    assert.equal(new Set(full.ids).size, full.ids.length);
    assert.equal(full.done, true);
    assert.equal(full.discover, undefined, '20 or more: no section');
    assert.equal(needsLook(full, todayKey(NOW)), false);
    assert.equal(needsLook(full, todayKey(on(1))), true, 'on another day the artist is looked at again');
    assert.ok(Object.keys((await store.load()).pool).length >= full.ids.length);
  });

  test('finds what is new when it had ended, on another day', async () => {
    const { fake, make, grow, list } = setup({ related: 22 });
    await make();
    await grow();
    const before = await list();
    assert.equal(before.done, true);
    const fresh = { id: '4242', artistId: '4343', title: 'Fresh', artist: 'Newcomer', url: 'https://fresh.bandcamp.com/album/fresh' };
    fake.pages[fresh.url] = { tags: ['shoegaze'], recs: [], by: 'Newcomer' };
    fake.pages[`${NOVA.url}album/one`].recs = [fresh];
    assert.deepEqual(await grow(), [], 'the same day it is not read again');
    assert.deepEqual(await grow({ now: on(1) }), ['4242']);
    assert.equal((await list()).ids.at(-1), '4242');
  });

  test('says so when nothing is related', async () => {
    const { store, make } = setup({ related: 0, ownTags: ['nowhere town'] });
    assert.equal(await make(), undefined);
    const status = store.getStatus();
    assert.equal(status.error, 'no_related');
    assert.equal(status.artist.name, 'Nova');
    assert.equal(status.running, false);
  });

  test('keeps the artist when Bandcamp asks to slow down, to try again', async () => {
    const { fake, store, make } = setup();
    fake.failures.push({ match: /nova\.bandcamp\.com/, status: 429 });
    assert.equal(await make(), undefined);
    assert.equal(store.getStatus().error, 'rate_limited');
    assert.deepEqual(store.getStatus().artist, NOVA);
    assert.equal(store.getStatus().mode, 'artist');
  });
});

describe('Refresh list', () => {
  test('brings only what did not play, the never seen before the seen', async () => {
    const { store, make } = setup({ related: 70 });
    const first = await make();
    const played = first.ids.slice(0, 5);
    await edit(store, (state) => played.forEach((id) => markPlayed(state, id)));
    const next = await make({ force: true });
    assert.ok(next.made > first.made);
    assert.ok(!next.ids.some((id) => played.includes(id)));
    const seen = next.ids.map((id) => first.ids.includes(id));
    assert.ok(seen.includes(false));
    assert.equal(seen.lastIndexOf(false) < seen.indexOf(true) || !seen.includes(true), true);
  });

  test('leaves the list as it is when nothing is left, or when it fails', async () => {
    const { fake, store, make, list } = setup({ related: 25 });
    const first = await make();
    fake.failures.push({ match: /nova\.bandcamp\.com/, status: 429 });
    await make({ force: true });
    assert.deepEqual(await list(), first);
    assert.equal(store.getStatus().force, true, 'the retry is a refresh too');
    fake.failures.length = 0;
    await edit(store, (state) => Object.keys(state.pool).forEach((id) => markPlayed(state, id)));
    fake.albums.forEach((album) => { fake.pages[album.url].tags = ['gospel']; });
    await make({ force: true });
    assert.deepEqual((await list()).ids, first.ids);
    assert.equal(store.getStatus().nothingNew, true);
  });
});

describe('More in this style', () => {
  const found = (count) => Array.from({ length: count }, (_, n) => ({ id: 30000 + n, artistId: 40000 + n, title: `Found ${n}`, artist: `Finder ${n}`, url: `https://found${n}.bandcamp.com/album/found-${n}` }));
  const styled = { related: 6, discover: () => found(90), discoverPageTags: (n) => (n % 3 === 0 ? ['gospel', 'choir', 'organ', 'live', 'tape', 'shoegaze'] : ['shoegaze', 'dreampop']) };

  test('comes with the list when few are related, 20 at a time, only with genres in common', async () => {
    const { fake, store, common, make, list } = setup(styled);
    const made = await make();
    assert.equal(made.done, true);
    assert.equal(made.discover.length, 20);
    assert.ok(made.styles.length > 0);
    assert.ok((await titles(store, made.discover)).every((title) => Number(title.split(' ')[1]) % 3 !== 0), 'one genre in common of many is not enough');
    assert.ok(JSON.parse(fake.calls.find(({ url }) => url.includes('discover_web')).body).tag_norm_names.length >= 1);
    const more = await moreStyle({ ...common, id: NOVA.id });
    assert.ok(more.length > 0);
    assert.deepEqual((await list()).discover, [...made.discover, ...more]);
    for (let i = 0; i < 6; i++) await moreStyle({ ...common, id: NOVA.id });
    const end = await list();
    assert.equal(end.discoverDone, true);
    assert.equal(new Set(end.discover).size, end.discover.length);
  });

  test('is tried again when the discover page does not answer', async () => {
    const { fake, make, grow, list } = setup(styled);
    fake.failures.push({ match: /discover_web/, status: 500 });
    const made = await make();
    assert.equal(made.discoverFailed, true);
    assert.equal(needsLook(made, todayKey(NOW)), true);
    fake.failures.length = 0;
    assert.equal((await grow()).length, 20);
    assert.equal((await list()).discoverFailed, undefined);
  });

  test('what it needs in common', () => {
    const profile = new Set(['a', 'b', 'c', 'd', 'e', 'f']);
    assert.equal(styleMatches(profile, ['a', 'b', 'c', 'x', 'y', 'z', 'w']), 3);
    assert.equal(styleMatches(profile, ['a', 'b', 'x', 'y', 'z']), 0);
    assert.equal(styleMatches(profile, ['a', 'b']), 2, 'half of its own');
    assert.equal(styleMatches(new Set(['a', 'b']), ['a', 'b', 'x', 'y', 'z']), 2, 'a list with few genres');
  });

  test('which tags it asks for', () => {
    const tag = (label) => ({ key: label.replace(/[^a-z]/g, ''), label });
    const own = [['deep house', 'house', 'dub techno', 'berlin', 'electronic', 'nova records'].map(tag)];
    const near = [['deephouse'], ['dubtechno'], ['house']];
    const pairs = stylePairs(own, near);
    assert.ok(pairs.length);
    assert.ok(!pairs.flat().some((name) => ['berlin', 'electronic', 'nova records'].includes(name)), 'no place, name or empty genre');
    assert.ok(!pairs.some((pair) => pair.includes('house') && pair.includes('deep house')), 'one inside the other');
    assert.deepEqual(stylePairs([[tag('berlin'), tag('someone')]], []), []);
    assert.equal(discoverSlug('R&B'), 'r-and-b');
  });
});

test('an artist of one kind of a genre asks for that kind', () => {
  const labels = (...tags) => tags.map((key) => ({ key, label: key }));
  const rec = (id) => ({ id: `1${id}`, artistId: id, title: id, artist: `Artist ${id}`, url: `https://a${id}.bandcamp.com/album/x`, fans: 0 });
  const related = createRelated(NOVA);
  related.setOwn([{ labels: labels('metal', 'blackmetal'), recs: [rec('1'), rec('2'), rec('3')] }]);
  related.take('11', { tags: ['blackmetal', 'metal'], recs: [rec('4'), rec('5'), rec('6')], song: null });
  related.take('12', { tags: ['blackmetal'], recs: [rec('4'), rec('5'), rec('6')], song: null });
  assert.equal(related.settle().length, 2);
  related.take('14', { tags: ['metal', 'deathmetal'], recs: [], song: null });
  related.take('15', { tags: ['metal'], recs: [], song: null });
  related.take('16', { tags: ['rawblackmetal'], recs: [], song: null });
  assert.deepEqual(related.settle().map(({ id }) => id).sort(), ['15', '16'], 'only "metal" may be, another kind of metal is not');
});

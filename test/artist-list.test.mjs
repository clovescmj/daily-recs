// The list "Related to {artist}": which albums get in, how it grows, and "More in this style" when few are related.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extendArtist, lacksStyle, moreStyle, refreshArtist } from '../src/lib/artist-list.js';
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
  test('keeps the photo and the details of the artist, also when they come later in the day', async () => {
    const { fake, make } = setup({ related: 60 });
    assert.deepEqual((await make()).artist, NOVA);
    const calls = fake.calls.length;
    const known = { ...NOVA, photo: 'https://f4.bcbits.com/img/a1_23.jpg', place: 'Porto, Portugal', genre: 'Ambient' };
    assert.deepEqual((await make({ artist: known })).artist, known);
    assert.deepEqual((await make()).artist, known, 'and does not lose them');
    assert.equal(fake.calls.length, calls, 'nothing is read for this');
  });

  test('is made, stays the same all day, and does not touch the others', async () => {
    const { fake, store, common, make } = setup({ related: 60 });
    const list = await make();
    assert.ok(list.ids.length >= 12);
    assert.equal(list.discover, undefined);
    const calls = fake.calls.length;
    assert.deepEqual(await make(), list);
    assert.equal(fake.calls.length, calls, 'opened again without reading Bandcamp');
    const state = await store.load();
    assert.deepEqual(listFor(state, 'artist', [NOVA.id], todayKey(NOW)).ids, list.ids);
    assert.equal(listFor(state, 'artist', [NOVA.id], todayKey(on(1))), null, 'the next day it is another one');
    assert.ok(list.ids.every((id) => state.pool[id].related));
    const later = await refresh({ ...common, now: on(1) });
    assert.ok(!later.today.ids.some((id) => list.ids.includes(id)));
    assert.ok(list.ids.every((id) => later.pool[id]), 'and its albums stay for the next list of the artist');
  });

  test('leaves out what shares no genre, the artist, and who the user hid', async () => {
    const { store, make } = setup({ related: 40, tagsOf: (n) => (n % 5 === 4 ? ['electronic', 'polka'] : ['shoegaze', 'dream pop']) });
    const list = await make();
    const shown = await titles(store, list.ids);
    assert.ok(!shown.some((title) => Number(title.split(' ')[1]) % 5 === 4));
    const [hidden] = list.ids;
    await edit(store, (state) => { state.dismissed.push(hidden); });
    assert.ok(hiddenIn(await store.load(), hidden, list));
    assert.ok(!(await make({ now: on(1) })).ids.includes(hidden));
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
    assert.equal(lacksStyle(full), false);
    assert.ok(Object.keys((await store.load()).pool).length >= full.ids.length);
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

describe('the list of the next day', () => {
  test('has nothing that played: first what is found now, then what was left', async () => {
    const { fake, store, make } = setup({ related: 90 });
    const first = await make();
    const played = first.ids.slice(0, 5);
    await edit(store, (state) => played.forEach((id) => markPlayed(state, id)));
    const calls = fake.calls.length;
    const next = await make({ now: on(1) });
    assert.equal(next.date, todayKey(on(1)));
    assert.ok(!next.ids.some((id) => played.includes(id)));
    const seen = next.ids.map((id) => first.ids.includes(id));
    assert.ok(seen.includes(false) && seen.includes(true));
    assert.ok(seen.lastIndexOf(false) < seen.indexOf(true));
    assert.ok(!fake.calls.slice(calls).some(({ url }) => url.startsWith(NOVA.url)), 'the search goes on, it does not start again');
  });

  test('looks at the artist again once everything was found', async () => {
    const { fake, make, grow, list } = setup({ related: 22 });
    await make();
    await grow();
    const before = await list();
    assert.equal(before.done, true);
    const fresh = { id: '4242', artistId: '4343', title: 'Fresh', artist: 'Newcomer', url: 'https://fresh.bandcamp.com/album/fresh' };
    fake.pages[fresh.url] = { tags: ['shoegaze'], recs: [], by: 'Newcomer' };
    fake.pages[`${NOVA.url}album/one`].recs = [fresh];
    const next = await make({ now: on(1) });
    assert.equal(next.ids[0], '4242');
    assert.deepEqual([...next.ids.slice(1)].sort(), [...before.ids].sort());
  });

  test('is made with what was left when Bandcamp asks to slow down', async () => {
    const { fake, store, make, grow } = setup({ related: 22 });
    await make();
    await grow();
    fake.failures.push({ match: /nova\.bandcamp\.com/, status: 429 });
    const next = await make({ now: on(1) });
    assert.ok(next.ids.length >= 20);
    assert.equal(next.done, undefined, 'the rest is looked for later');
    assert.equal(store.getStatus().error, undefined);
  });

  test('says so when everything was heard, and is not made', async () => {
    const { store, make } = setup({ related: 6, discover: () => [] });
    const first = await make();
    await edit(store, (state) => first.ids.forEach((id) => markPlayed(state, id)));
    await make({ now: on(1) });
    assert.equal(store.getStatus().error, 'all_heard');
    assert.equal(store.getStatus().artist.name, 'Nova');
    assert.equal(listFor(await store.load(), 'artist', [NOVA.id], todayKey(on(1))), null);
  });

  test('a list of another day does not grow', async () => {
    const { make, grow, common } = setup({ related: 90 });
    await make();
    assert.deepEqual(await grow({ now: on(1) }), []);
    assert.deepEqual(await moreStyle({ ...common, id: NOVA.id, now: on(1) }), []);
  });

  test('the ten latest artists are remembered', async () => {
    const { store, make } = setup({ related: 30 });
    await make();
    await edit(store, (state) => { for (let i = 1; i <= 12; i++) state.artistLists[`${900 + i}`] = { date: `2020-01-${String(i).padStart(2, '0')}`, ids: [], artist: NOVA }; delete state.artistLists[NOVA.id]; });
    await make();
    const { artistLists } = await store.load();
    assert.equal(Object.keys(artistLists).length, 11, "today's and ten of other days");
    assert.ok(artistLists[912] && !artistLists[902]);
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

  test('of the next day has what did not play, and more when little is left', async () => {
    const { store, make } = setup(styled);
    const made = await make();
    const played = made.discover.slice(0, 17);
    await edit(store, (state) => played.forEach((id) => markPlayed(state, id)));
    const next = await make({ now: on(1) });
    assert.ok(!next.discover.some((id) => played.includes(id)));
    assert.deepEqual(next.discover.slice(0, 3), made.discover.slice(17));
    assert.ok(next.discover.length > 3);
  });

  test('is tried again when the discover page does not answer', async () => {
    const { fake, make, grow, list } = setup(styled);
    fake.failures.push({ match: /discover_web/, status: 500 });
    const made = await make();
    assert.equal(made.discoverFailed, true);
    assert.equal(lacksStyle(made), true);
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

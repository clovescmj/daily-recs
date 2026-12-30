// The list "Related to {artist}": which albums get in, how it grows, and where it looks when the links end.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { extendArtist, refreshArtist } from '../src/lib/artist-list.js';
import { refresh } from '../src/lib/recommender.js';
import { createRelated } from '../src/lib/related.js';
import { emptyState, hiddenIn, isFinished, listFor, markPlayed, todayKey } from '../src/lib/state.js';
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
    /** Grows the list until everything was found. Returns the ids that came. */
    async growAll() {
      const added = [];
      for (let i = 0; i < 30 && !(await this.list()).done; i++) added.push(...await this.grow());
      return added;
    },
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
    const it = setup({ related: 90 });
    const { store, make, list } = it;
    const first = await make();
    const added = await it.growAll();
    const full = await list();
    assert.deepEqual(full.ids, [...first.ids, ...added]);
    assert.ok(full.ids.length > 80);
    assert.equal(new Set(full.ids).size, full.ids.length);
    assert.equal(full.done, true);
    assert.equal(isFinished(full), true);
    assert.equal(full.discover, undefined, 'no section of its own');
    assert.deepEqual(await it.grow(), [], 'and nothing else is asked for');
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
    assert.deepEqual(fake.calls.slice(calls).map(({ url }) => url).filter((url) => url.startsWith(NOVA.url)), [`${NOVA.url}music`], 'the search goes on, it does not start again: only their page is looked at, for whose it is');
  });

  test('looks at the artist again once everything was found', async () => {
    const it = setup({ related: 22 });
    const { fake, make, list } = it;
    await make();
    await it.growAll();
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
    const it = setup({ related: 22 });
    const { fake, store, make } = it;
    await make();
    await it.growAll();
    fake.failures.push({ match: /nova\.bandcamp\.com/, status: 429 });
    const next = await make({ now: on(1) });
    assert.ok(next.ids.length >= 20);
    assert.equal(next.done, undefined, 'the rest is looked for later');
    assert.equal(store.getStatus().error, undefined);
  });

  test('says so when everything was heard, and is not made', async () => {
    const { store, make } = setup({ related: 6 });
    const first = await make();
    await edit(store, (state) => first.ids.forEach((id) => markPlayed(state, id)));
    await make({ now: on(1) });
    assert.equal(store.getStatus().error, 'all_heard');
    assert.equal(store.getStatus().artist.name, 'Nova');
    assert.equal(listFor(await store.load(), 'artist', [NOVA.id], todayKey(on(1))), null);
  });

  test('a list of another day does not grow', async () => {
    const { make, grow } = setup({ related: 90 });
    await make();
    assert.deepEqual(await grow({ now: on(1) }), []);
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

describe('when the links end', () => {
  const page = (id, artist = `Artist ${id}`) => ({ id: `5${id}`, artistId: `8${id}`, title: `Album ${id}`, artist, url: `https://z${id}.bandcamp.com/album/a${id}` });
  const both = ['shoegaze', 'dream pop'];

  test('it goes on through the other albums of the related artists', async () => {
    const [far, further] = [page('1'), page('2')];
    const it = setup({
      related: 3,
      extra: {
        'https://rel0.bandcamp.com/album/another': { tags: both, recs: [far], by: 'Neighbour 0' },
        [far.url]: { tags: both, recs: [], by: far.artist },
        'https://z1.bandcamp.com/album/another-too': { tags: both, recs: [further], by: far.artist },
        [further.url]: { tags: both, recs: [], by: further.artist },
      },
    });
    const { store, make, list } = it;
    await make();
    await it.growAll();
    const { ids, done } = await list();
    assert.equal(done, true);
    assert.ok(ids.includes(far.id), 'found through another album of who is on the list');
    assert.ok(ids.includes(further.id), 'and from there on');
    const shown = await titles(store, ids);
    assert.ok(!shown.includes('another'), 'the other album itself is not shown');
    assert.equal(new Set(ids).size, ids.length);
  });

  test('it also reads the albums of the artist that were left out at first', async () => {
    const last = page('3');
    const extra = Object.fromEntries(['three', 'four', 'five', 'six', 'seven', 'eight'].map((name) => [`${NOVA.url}album/${name}`, { tags: both, recs: name === 'eight' ? [last] : [], by: 'Nova' }]));
    const it = setup({ related: 3, music: Object.keys(extra), extra: { ...extra, [last.url]: { tags: both, recs: [], by: last.artist } } });
    await it.make();
    await it.growAll();
    assert.ok((await it.list()).ids.includes(last.id));
  });

  test('on the page of a label, the albums of other artists are not followed', async () => {
    const stranger = page('4');
    const it = setup({ related: 3, extra: { 'https://rel0.bandcamp.com/album/mate': { tags: both, recs: [stranger], by: 'Label mate' }, [stranger.url]: { tags: both, recs: [], by: stranger.artist } } });
    await it.make();
    await it.growAll();
    assert.ok(!(await it.list()).ids.includes(stranger.id));
  });

  test('the ones that almost got in come last, and only with a precise genre in common', async () => {
    const [close, none, broad] = [page('5'), page('6'), page('7')];
    const it = setup({
      related: 3,
      extra: {
        'https://rel0.bandcamp.com/album/another': { tags: both, recs: [close, none, broad], by: 'Neighbour 0' },
        [close.url]: { tags: ['shoegaze', 'folk', 'jazz'], recs: [], by: close.artist },
        [none.url]: { tags: ['gospel'], recs: [], by: none.artist },
        [broad.url]: { tags: ['electronic', 'rock'], recs: [], by: broad.artist },
      },
    });
    await it.make();
    await it.growAll();
    const { ids } = await it.list();
    assert.equal(ids.at(-1), close.id);
    assert.ok(!ids.includes(none.id) && !ids.includes(broad.id));
  });

  test('a page that Bandcamp refuses for now is read later', async () => {
    const far = page('8');
    const it = setup({ related: 3, extra: { 'https://rel0.bandcamp.com/album/another': { tags: both, recs: [far], by: 'Neighbour 0' }, [far.url]: { tags: both, recs: [], by: far.artist } } });
    it.fake.failures.push({ match: /rel0\.bandcamp\.com\/music/, status: 429 });
    await it.make();
    await it.grow();
    assert.equal((await it.list()).done, undefined, 'it is not over');
    it.fake.failures.length = 0;
    await it.growAll();
    assert.ok((await it.list()).ids.includes(far.id));
  });

  test('a list that an older version ended goes on, without its old section', async () => {
    const far = page('9');
    const it = setup({ related: 3, extra: { 'https://rel0.bandcamp.com/album/another': { tags: both, recs: [far], by: 'Neighbour 0' }, [far.url]: { tags: both, recs: [], by: far.artist } } });
    await it.make();
    await it.growAll();
    await edit(it.store, (state) => {
      const list = state.artistLists[NOVA.id];
      delete list.search.sources;
      list.search.read = list.search.read.filter((id) => id !== far.id);
      list.ids = list.ids.filter((id) => id !== far.id);
      delete list.search.members[far.artistId];
      Object.assign(list, { done: true, discover: ['1'], styles: ['shoegaze'], discoverDone: true });
    });
    assert.equal(isFinished(await it.list()), false);
    for (let i = 0; i < 5; i++) await it.grow();
    const after = await it.list();
    assert.ok(after.ids.includes(far.id));
    assert.equal(after.discover, undefined);
    assert.equal(isFinished(after), true);
  });
});

describe('the list of a label', () => {
  const LABEL = { id: '88', name: 'Tape House', url: 'https://tapehouse.bandcamp.com/' };
  const mate = (n, artist = `Mate ${n}`) => ({ type: 'album', id: 500 + n, band_id: 88, art_id: 7, title: `Tape ${n}`, artist, page_url: `/album/tape-${n}` });
  const outside = (n) => ({ id: `${900 + n}`, artistId: `${950 + n}`, title: `Out ${n}`, artist: `Outsider ${n}`, url: `https://out${n}.bandcamp.com/album/o` });
  const further = (n, step) => ({ id: `${2000 + step * 100 + n}`, artistId: `${3000 + step * 100 + n}`, title: `Far ${step}.${n}`, artist: `Outsider ${step}.${n}`, url: `https://far${step}x${n}.bandcamp.com/album/f` });
  /** A label with `count` artists; each album links to one from outside, whose tags are `tagsOf(n)`, and that one to another, `steps` times. */
  function label({ count = 30, steps = 0, tagsOf = () => ['shoegaze'], items = Array.from({ length: count }, (_, n) => mate(n)), onPage = 0 } = {}) {
    const extra = {};
    items.forEach((item, n) => {
      extra[new URL(item.page_url, LABEL.url).href] = { tags: ['shoegaze'], by: item.artist, recs: [outside(n)] };
      const back = { ...outside(n), id: '1', artistId: LABEL.id, artist: 'x' };
      extra[outside(n).url] = { tags: tagsOf(n), by: outside(n).artist, recs: [back, ...(steps ? [further(n, 1)] : [])] };
      for (let step = 1; step <= steps; step += 1) extra[further(n, step).url] = { tags: tagsOf(n), by: further(n, step).artist, recs: [back, ...(step < steps ? [further(n, step + 1)] : [])] };
    });
    const it = setup({ related: 0, extra });
    // As on Bandcamp: the first albums are in the page itself, each attribute on a line, and only the others in the data (a small label has none there).
    const first = items.slice(0, onPage).map((item) => `<li data-item-id="album-${item.id}"\n    data-band-id="${item.band_id}"\n    class="music-grid-item square">
      <a href="${item.page_url}"><div class="art"><img src="https://f4.bcbits.com/img/a${item.art_id}_2.jpg"></div><p class="title">\n ${item.title}\n <br><span class="artist-override">\n ${item.artist}\n </span></p></a>\n</li>`).join('');
    const others = items.slice(onPage);
    const text = `<ol id="music-grid"${others.length ? ` data-client-items="${JSON.stringify(others).replace(/"/g, '&quot;')}"` : ''}>${first}</ol>`;
    const fetch = async (url, options) => (url === `${LABEL.url}music` ? { ok: true, status: 200, url, headers: { get: () => null }, text: async () => text } : it.fake.fetch(url, options));
    const get = async () => (await it.store.load()).artistLists[LABEL.id];
    const make = async (extraOptions) => { await refreshArtist({ ...it.common, fetch, artist: LABEL, ...extraOptions }); return get(); };
    const growAll = async () => { for (let i = 0; i < 30 && !(await get()).done; i++) await extendArtist({ ...it.common, fetch, id: LABEL.id, count: 50 }); return get(); };
    const artists = async (ids) => { const { pool } = await it.store.load(); return ids.map((id) => pool[id].artist); };
    return { ...it, make, growAll, artists };
  }

  test('its artists and music from outside take turns, also with the account of an artist', async () => {
    const { make, artists } = label();
    const list = await make();
    assert.equal(list.artist.label, true, 'its page says what it is');
    const names = await artists(list.ids);
    assert.deepEqual(names.slice(0, 6).map((name) => name.split(' ')[0]), ['Mate', 'Outsider', 'Mate', 'Outsider', 'Mate', 'Outsider']);
    assert.ok(names.includes('Mate 0') && names.some((name) => /^Mate 2\d$/.test(name)), 'from the whole catalog, not only the newest');
  });

  test('when the closest ones from outside are known already, it goes on until there are others', async () => {
    const { store, make, artists } = label({ steps: 2 });
    const known = Array.from({ length: 30 }, (_, n) => [outside(n).id, further(n, 1).id]).flat();
    await store.save({ ...emptyState(), dismissed: known });
    const names = await artists((await make()).ids);
    assert.ok(names.filter((name) => name.startsWith('Outsider')).length >= 6, 'not a list of the label alone');
    assert.deepEqual(names.slice(0, 4).map((name) => name.split(' ')[0]), ['Mate', 'Outsider', 'Mate', 'Outsider']);
  });

  test('a small label, whose albums are all in the page itself', async () => {
    const { make, artists } = label({ count: 5, steps: 2, onPage: 5 });
    const list = await make();
    assert.equal(list.artist.label, true);
    const names = await artists(list.ids);
    assert.equal(names.filter((name) => name.startsWith('Mate')).length, 5);
    assert.ok(names.filter((name) => name.startsWith('Outsider')).length >= 6);
  });

  test('the newest albums of a big one are in the page itself: they count too', async () => {
    const { make, growAll, artists } = label({ count: 30, onPage: 16 });
    await make();
    assert.equal((await artists((await growAll()).ids)).filter((name) => name.startsWith('Mate')).length, 30);
  });

  test('a label that was taken for an artist is a label the next day', async () => {
    const { make, store, artists } = label({ count: 5, steps: 3, onPage: 5 });
    await make();
    const state = await store.load();
    const list = state.artistLists[LABEL.id];
    delete list.artist.label;
    delete list.search.catalog;
    list.ids = list.ids.filter((id) => state.pool[id].artistId !== LABEL.id);
    await store.save(state);
    const next = await make({ now: on(1) });
    assert.equal(next.artist.label, true);
    assert.ok((await artists(next.ids)).some((name) => name.startsWith('Mate')));
  });

  test('also when the list it had as an artist came to its end', async () => {
    const { make, store, artists } = label({ count: 5, steps: 3, onPage: 5 });
    await make();
    const state = await store.load();
    const list = state.artistLists[LABEL.id];
    delete list.artist.label;
    list.ids = list.ids.filter((id) => state.pool[id].artistId !== LABEL.id);
    Object.assign(list, { done: true, search: { ...list.search, catalog: undefined, unread: [], sources: [], waiting: [] } });
    await store.save(state);
    const next = await make({ now: on(1) });
    assert.equal(next.artist.label, true);
    assert.equal((await artists(next.ids)).filter((name) => name.startsWith('Mate')).length, 5);
  });

  test('it grows until every artist of the label is there, once', async () => {
    const { make, growAll, artists } = label({ items: [...Array.from({ length: 30 }, (_, n) => mate(n)), mate(30, 'Mate 0'), mate(31, 'Various Artists'), mate(32, 'Tape House')] });
    await make();
    const list = await growAll();
    const names = await artists(list.ids);
    assert.equal(list.done, true);
    assert.equal(names.filter((name) => name.startsWith('Mate')).length, 30);
    assert.equal(new Set(names).size, names.length);
    assert.ok(!names.includes('Various Artists') && !names.includes('Tape House'));
  });

  test('a link to one of its albums is not enough', async () => {
    const { make, growAll, artists } = label({ tagsOf: (n) => (n % 2 ? ['pop'] : ['shoegaze']) });
    await make();
    const names = await artists((await growAll()).ids);
    assert.ok(names.includes('Outsider 0') && !names.includes('Outsider 1'));
  });

  test('the next day goes on through the catalog', async () => {
    const { store, make, artists } = label();
    const first = await make({ artist: { ...LABEL, label: true } });
    await edit(store, (state) => first.ids.forEach((id) => markPlayed(state, id)));
    const next = await make({ now: on(1) });
    assert.equal(next.artist.label, true);
    assert.ok((await artists(next.ids)).some((name) => name.startsWith('Mate')));
    assert.ok(!next.ids.some((id) => first.ids.includes(id)));
  });
});

test('one style in common is not enough for an album that is mostly of others', () => {
  const labels = (...tags) => tags.map((key) => ({ key, label: key }));
  const rec = (id) => ({ id: `1${id}`, artistId: id, title: id, artist: `Artist ${id}`, url: `https://a${id}.bandcamp.com/album/x`, fans: 0 });
  const related = createRelated(NOVA);
  related.setOwn([{ labels: labels('industrial', 'noise', 'powerelectronics'), recs: [rec('1'), rec('2')] }]);
  for (const id of ['11', '12']) related.take(id, { tags: ['noise', 'industrial'], recs: [rec('3'), rec('4')], song: null });
  assert.equal(related.settle().length, 2);
  related.take('13', { tags: ['industrial', 'doom', 'postmetal', 'sludge', 'metal'], recs: [], song: null });
  related.take('14', { tags: ['industrial', 'techno'], recs: [], song: null });
  assert.deepEqual(related.settle().map(({ id }) => id), ['14']);
  assert.deepEqual(related.nearly(), []);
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

test('another kind of the genre does not get in at the end either', () => {
  const labels = (...tags) => tags.map((key) => ({ key, label: key }));
  const rec = (id) => ({ id: `1${id}`, artistId: id, title: id, artist: `Artist ${id}`, url: `https://a${id}.bandcamp.com/album/x`, fans: 0 });
  const related = createRelated(NOVA);
  related.setOwn([{ labels: labels('metal', 'blackmetal', 'atmospheric'), recs: [rec('1')] }]);
  related.take('11', { tags: ['blackmetal'], recs: [rec('4'), rec('5')], song: null });
  related.settle();
  related.take('14', { tags: ['deathmetal', 'atmospheric'], recs: [], song: null });
  assert.deepEqual(related.settle(), []);
  assert.deepEqual(related.nearly(), []);
});

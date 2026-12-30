// The search for an artist: what is asked, what is kept of the answer, and in what order it shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressName, cleanArtist, findArtistAt, parseMusicLinks, searchArtists } from '../src/lib/bandcamp.js';
import { artistsOfToday } from '../src/lib/state.js';
import { MSG, parseMessage } from '../src/lib/messages.js';
import { listName, listTitle } from '../src/lib/list-places.js';
import { rankArtists } from '../src/pages/recs/artist-picker.js';

const NOVA = { id: '71', name: 'Nova', url: 'https://nova.bandcamp.com/' };
const named = (id, name) => ({ id, name });

test('the search sends only the text, marks the labels and drops what is not usable', async () => {
  let sent;
  const band = (extra) => ({ type: 'b', id: 71, name: 'Nova', item_url_root: 'https://nova.bandcamp.com', location: 'Porto, Portugal', genre_name: 'Ambient', img: 'https://f4.bcbits.com/img/1_3.jpg', ...extra });
  const results = [band(), band({ id: 2, is_label: true }), band({ id: 'x' }), band({ id: 3, item_url_root: 'https://evil.example/' }), band({ id: 4, img: 'https://evil.example/a.jpg' }), { type: 'a', id: 5 }];
  const found = await searchArtists(async (url, options) => { sent = options; return { ok: true, json: async () => ({ auto: { results } }) }; }, 'nov');
  assert.equal(sent.credentials, 'omit');
  assert.deepEqual(JSON.parse(sent.body), { search_text: 'nov', search_filter: 'b', full_page: false, fan_id: null });
  assert.deepEqual(found.map(({ id }) => id), ['71', '2', '4']);
  assert.deepEqual(found.map(({ label }) => label), [undefined, true, undefined]);
  assert.equal(found[0].place, 'Porto, Portugal');
  assert.ok(!found[2].photo, 'a photo from elsewhere is not loaded');
  await assert.rejects(searchArtists(async () => ({ ok: true, json: async () => ({}) }), 'nov'));
});

test('an artist without a photo shows the cover the search gives', async () => {
  const band = (extra) => ({ type: 'b', id: 71, name: 'Nova', item_url_root: 'https://nova.bandcamp.com', ...extra });
  const results = [band({ img: 'https://f4.bcbits.com/img/12_23.jpg', art_id: 12, img_id: null }), band({ id: 72, img: 'https://f4.bcbits.com/img/0034_23.jpg', art_id: null, img_id: 34 })];
  const found = await searchArtists(async () => ({ ok: true, json: async () => ({ auto: { results } }) }), 'nov');
  assert.deepEqual(found.map(({ photo }) => photo), ['https://f4.bcbits.com/img/a12_23.jpg', 'https://f4.bcbits.com/img/0034_23.jpg']);
});

test('the same name comes first, and what still matches stays', () => {
  const found = [named('1', 'Supernova'), named('2', 'Someone Else'), named('3', 'Nova Twins'), named('4', 'Nóva')];
  const previous = [named('5', 'Novak'), named('6', 'Noir'), named('3', 'Nova Twins')];
  assert.deepEqual(rankArtists('nova', found, previous).map(({ id }) => id), ['4', '3', '5', '1', '2']);
  assert.equal(rankArtists('a', Array.from({ length: 50 }, (_, n) => named(String(n), 'a'))).length, 20);
});

test('a page the search leaves out is found by the name in its address', async () => {
  assert.equal(addressName('Nova Label'), 'novalabel');
  assert.deepEqual(['a', '-ab', 'nóva', 'nova.evil', 'nova/x', 'nova?x'].map(addressName), ['', '', '', '', '', '']);
  const page = `<meta property="og:image" content="https://f4.bcbits.com/img/1_23.jpg"><div data-band="{&quot;id&quot;:71,&quot;name&quot;:&quot;Nova &amp; Co&quot;}"></div><span class="location secondaryText">Porto, Portugal</span>`;
  let asked;
  const found = await findArtistAt(async (url, { credentials }) => { asked = [url, credentials]; return { ok: true, text: async () => page }; }, 'novalabel');
  assert.deepEqual(asked, ['https://novalabel.bandcamp.com/music', 'omit']);
  assert.deepEqual(found, { id: '71', name: 'Nova & Co', url: 'https://novalabel.bandcamp.com/', photo: 'https://f4.bcbits.com/img/1_23.jpg', place: 'Porto, Portugal' });
  assert.equal(await findArtistAt(async () => ({ ok: false, status: 404 }), 'nobody'), null);
  assert.equal(await findArtistAt(async () => ({ ok: true, text: async () => '<html></html>' }), 'nobody'), null);
  const others = [named('1', 'Supernovalabel'), named('2', 'Novalabel Two'), named('3', 'Someone')];
  assert.deepEqual(rankArtists('novalabel', [...others, found]).map(({ id }) => id), ['2', '71', '1', '3']);
});

test('messages carry a clean artist, and a list of an artist without one is refused', () => {
  const dirty = { ...NOVA, junk: 1 };
  assert.deepEqual(parseMessage({ type: MSG.REFRESH, mode: 'artist', artist: dirty }).artist, NOVA);
  assert.deepEqual(parseMessage({ type: MSG.EXTEND_LIST, view: 'artist', artist: dirty, count: 50 }).artist, NOVA);
  assert.equal(parseMessage({ type: MSG.REFRESH, mode: 'artist' }), null);
  assert.equal(parseMessage({ type: MSG.EXTEND_LIST, view: 'artist', artist: { ...NOVA, url: 'https://evil.example/' } }), null);
  assert.equal(cleanArtist({ ...NOVA, id: '7;1' }), null);
});

test('the artists that have a list of today, the latest first, with their photo', () => {
  const photo = 'https://f4.bcbits.com/img/1_3.jpg';
  assert.deepEqual(cleanArtist({ ...NOVA, photo }), { ...NOVA, photo });
  assert.deepEqual(cleanArtist({ ...NOVA, photo: 'https://evil.example/a.jpg' }), NOVA);
  const of = (id, date, made) => ({ date, made, ids: [], artist: named(id, `Artist ${id}`) });
  const state = { artistLists: { 1: of('1', '2026-02-02', 5), 2: of('2', '2026-02-01', 9), 3: of('3', '2026-02-02', 8) } };
  assert.deepEqual(artistsOfToday(state, '2026-02-02').map(({ id }) => id), ['3', '1']);
  assert.deepEqual(artistsOfToday(null, '2026-02-02'), []);
});

test('the albums of an artist page', () => {
  const text = '<a href="/album/a"></a><a href="https://label.bandcamp.com/album/b?x=1"></a><a href="/album/a#t"></a><a href="https://evil.example/album/c"></a><a href="/track/d"></a>';
  assert.deepEqual(parseMusicLinks({ url: 'https://nova.bandcamp.com/music', text }), ['https://nova.bandcamp.com/album/a', 'https://label.bandcamp.com/album/b']);
  assert.deepEqual(parseMusicLinks({ url: 'https://nova.bandcamp.com/album/only', text: '' }), ['https://nova.bandcamp.com/album/only']);
});

test('the list has its own name and title', () => {
  assert.equal(listName({ view: 'artist', tagKeys: ['71'], day: '2026-02-02' }), 'artist|71|2026-02-02');
  assert.equal(listTitle({ view: 'artist', labels: ['Nova'] }), 'Music related to Nova');
});

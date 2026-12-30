// The search for an artist: what is asked, what is kept of the answer, and in what order it shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanArtist, parseMusicLinks, searchArtists } from '../src/lib/bandcamp.js';
import { MSG, parseMessage } from '../src/lib/messages.js';
import { currentName, isLiveList, listTitle, openedLists } from '../src/lib/list-places.js';
import { rankArtists } from '../src/pages/recs/artist-picker.js';

const NOVA = { id: '71', name: 'Nova', url: 'https://nova.bandcamp.com/' };
const named = (id, name) => ({ id, name });

test('the search sends only the text, and drops labels and what is not usable', async () => {
  let sent;
  const band = (extra) => ({ type: 'b', id: 71, name: 'Nova', item_url_root: 'https://nova.bandcamp.com', location: 'Porto, Portugal', genre_name: 'Ambient', img: 'https://f4.bcbits.com/img/1_3.jpg', ...extra });
  const results = [band(), band({ id: 2, is_label: true }), band({ id: 'x' }), band({ id: 3, item_url_root: 'https://evil.example/' }), band({ id: 4, img: 'https://evil.example/a.jpg' }), { type: 'a', id: 5 }];
  const found = await searchArtists(async (url, options) => { sent = options; return { ok: true, json: async () => ({ auto: { results } }) }; }, 'nov');
  assert.equal(sent.credentials, 'omit');
  assert.deepEqual(JSON.parse(sent.body), { search_text: 'nov', search_filter: 'b', full_page: false, fan_id: null });
  assert.deepEqual(found.map(({ id }) => id), ['71', '4']);
  assert.equal(found[0].place, 'Porto, Portugal');
  assert.ok(!found[1].photo, 'a photo from elsewhere is not loaded');
  await assert.rejects(searchArtists(async () => ({ ok: true, json: async () => ({}) }), 'nov'));
});

test('the same name comes first, and what still matches stays', () => {
  const found = [named('1', 'Supernova'), named('2', 'Someone Else'), named('3', 'Nova Twins'), named('4', 'Nóva')];
  const previous = [named('5', 'Novak'), named('6', 'Noir'), named('3', 'Nova Twins')];
  assert.deepEqual(rankArtists('nova', found, previous).map(({ id }) => id), ['4', '3', '5', '1', '2']);
  assert.equal(rankArtists('a', Array.from({ length: 9 }, (_, n) => named(String(n), 'a'))).length, 6);
});

test('messages carry a clean artist, and a list of an artist without one is refused', () => {
  const dirty = { ...NOVA, junk: 1 };
  assert.deepEqual(parseMessage({ type: MSG.REFRESH, mode: 'artist', artist: dirty }).artist, NOVA);
  assert.deepEqual(parseMessage({ type: MSG.EXTEND_LIST, view: 'artist', artist: dirty, count: 50 }).artist, NOVA);
  assert.deepEqual(parseMessage({ type: MSG.MORE_DISCOVER, artist: dirty }).artist, NOVA);
  assert.equal(parseMessage({ type: MSG.REFRESH, mode: 'artist' }), null);
  assert.equal(parseMessage({ type: MSG.EXTEND_LIST, view: 'artist', artist: { ...NOVA, url: 'https://evil.example/' } }), null);
  assert.equal(cleanArtist({ ...NOVA, id: '7;1' }), null);
});

test('the albums of an artist page', () => {
  const text = '<a href="/album/a"></a><a href="https://label.bandcamp.com/album/b?x=1"></a><a href="/album/a#t"></a><a href="https://evil.example/album/c"></a><a href="/track/d"></a>';
  assert.deepEqual(parseMusicLinks({ url: 'https://nova.bandcamp.com/music', text }), ['https://nova.bandcamp.com/album/a', 'https://label.bandcamp.com/album/b']);
  assert.deepEqual(parseMusicLinks({ url: 'https://nova.bandcamp.com/album/only', text: '' }), ['https://nova.bandcamp.com/album/only']);
});

test('the list has its own name and title, kept until it is made again', () => {
  const state = { tagLists: {}, artistLists: { 71: { made: 5, date: '2026-01-01', ids: [], artist: NOVA } }, pool: {} };
  const name = currentName(state, { view: 'artist', tagKeys: ['71'], day: '2026-02-02' });
  assert.equal(name, 'artist|71|5');
  assert.equal(isLiveList(state, name, '2026-02-02'), true);
  assert.equal(isLiveList(state, 'artist|71|4', '2026-02-02'), false);
  assert.deepEqual(openedLists({ [name]: { openedAt: 9 }, 'tags|71|5': { openedAt: 3 } }, 'artist'), { 71: 9 });
  assert.equal(listTitle({ view: 'artist', labels: ['Nova'] }), 'Related to Nova');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listRef, listLabel, createPlaces, isListOf, listAlbums, listName, listTitle, cursorIn, listOrder, startingCard, isSongOf } from '../src/lib/list-places.js';

test('each list has its own place, also when an album is on both', () => {
  const places = createPlaces();
  places.move('tags', '2');
  assert.equal(places.at('surprise'), null, 'the new list starts from its top');
  places.move('surprise', '6');
  assert.equal(places.at('tags'), '2', 'the other one is where it was');
});

test('going back moves a list only to a song that played from it', () => {
  const places = createPlaces();
  places.move('tags', '1');
  places.move('tags', '2');
  places.move('surprise', '6');
  places.goBack('tags', '1');
  assert.equal(places.at('tags'), '1');
  places.goBack('surprise', '2');
  assert.equal(places.at('surprise'), '6');
  places.goBack('best', '2');
  assert.equal(places.at('best'), null);
});

test('the genres name a Tags list only, in any order', () => {
  assert.equal(listName({ view: 'tags', tagKeys: ['b', 'a'], day: 'd' }), listName({ view: 'tags', tagKeys: ['a', 'b'], day: 'd' }));
  assert.equal(listName({ view: 'best', tagKeys: ['a'], day: 'd' }), listName({ view: 'best', tagKeys: [], day: 'd' }));
  assert.notEqual(listName({ view: 'best', day: 'd' }), listName({ view: 'best', day: 'e' }));
});

test('a list is called what its button says, and a Tags list says which genres', () => {
  assert.equal(listTitle({ view: 'best' }), 'Best matches');
  assert.equal(listTitle({ view: 'surprise', labels: ['metal'] }), 'Surprise me');
  assert.equal(listTitle({ view: 'tags', labels: ['post-punk', 'goth'] }), 'Tags: post-punk + goth');
  assert.equal(listTitle({ view: 'tags', labels: ['a', 'b', 'c'] }), 'Tags: a + b + c');
  assert.equal(listTitle({ view: 'tags', labels: ['a', 'b', 'c', 'd', 'e'] }), 'Tags: a + b + 3 more');
});

const day = '2026-12-28';
const stateWith = () => ({
  pool: Object.fromEntries(['1', '2', '3', '4', '5', '6'].map((id) => [id, { id }])),
  surprise: { date: day, ids: ['1', '2', '3'] },
  today: { date: day, ids: ['4', '5'] },
  tagLists: { 'doom+metal': { date: day, tags: ['doom', 'metal'], ids: ['6'], discover: ['1'] } },
});

test('the albums of a list are found by its name, as the page shows them', () => {
  const state = stateWith();
  assert.deepEqual(listAlbums(state, listName({ view: 'surprise', day })), ['1', '2', '3']);
  assert.deepEqual(listAlbums(state, listName({ view: 'best', day })), ['4', '5']);
  assert.deepEqual(listAlbums(state, listName({ view: 'tags', tagKeys: ['metal', 'doom'], day })), ['6', '1'], 'the discovery section comes after');
  state.dismissed = ['2'];
  delete state.pool[3];
  assert.deepEqual(listAlbums(state, listName({ view: 'surprise', day })), ['1'], 'not the hidden ones, nor the ones that are gone');
});

test('a list that was not made, or is from another day, is null', () => {
  assert.equal(listAlbums(stateWith(), listName({ view: 'tags', tagKeys: ['goth'], day })), null);
  assert.equal(listAlbums(stateWith(), listName({ view: 'surprise', day: '2026-12-29' })), null);
  assert.equal(listAlbums(stateWith(), ''), null);
  assert.equal(listAlbums(null, listName({ view: 'best', day })), null);
});

const of = (date) => (name) => name.endsWith(`|${date}`);
const song = (id) => ({ id, index: 0, title: `Song ${id}` });
const best = listName({ view: 'best', day: '2026-12-28' });
const tags = listName({ view: 'tags', tagKeys: ['a'], day: '2026-12-28' });

test('a list remembers what played from it, once', () => {
  const places = createPlaces();
  places.move(best, '1');
  assert.equal(places.wasPlayed('1'), false, 'chosen is not played yet');
  assert.equal(places.markPlayed(best, song('1')), true);
  assert.equal(places.markPlayed(best, song('1')), false);
  assert.equal(places.markPlayed(best, song('2')), false, 'it never played from this list');
  assert.equal(places.wasPlayed('1'), true);
});

test('what played comes back after a reload, for the lists of the day only', () => {
  const before = createPlaces();
  before.move(best, '1'); before.markPlayed(best, song('1')); before.move(best, '2');
  const saved = JSON.parse(JSON.stringify(before.dump(of('2026-12-28'))));
  assert.deepEqual(saved, { [best]: { at: '2', ended: false, played: [song('1')] } });
  const after = createPlaces();
  after.load(saved, of('2026-12-28'));
  assert.equal(after.at(best), '2');
  assert.equal(after.wasPlayed('1'), true);
  after.goBack(best, '1');
  assert.equal(after.at(best), '1', 'the previous button still knows it played from here');
  const nextDay = createPlaces();
  nextDay.load(saved, of('2026-12-29'));
  assert.equal(nextDay.wasPlayed('1'), false);
  assert.deepEqual(before.dump(of('2026-12-29')), {});
});

test('two tabs add up, and the place of this one stays', () => {
  const here = createPlaces();
  here.move(best, '1'); here.markPlayed(best, song('1'));
  const other = createPlaces();
  other.move(best, '3'); other.markPlayed(best, song('3')); other.move(tags, '4'); other.markPlayed(tags, song('4'));
  here.load(other.dump(of('2026-12-28')), of('2026-12-28'));
  assert.equal(here.at(best), '1');
  assert.deepEqual(here.dump(of('2026-12-28'))[best].played.map((s) => s.id).sort(), ['1', '3']);
  assert.equal(here.wasPlayed('4'), true);
});

test('odd things in storage are ignored', () => {
  const places = createPlaces();
  for (const raw of [null, 'x', [], { [best]: null }, { [best]: { at: {}, played: 'x' } }, { [best]: { at: '1', played: [null, { id: 'abc' }, { id: '5', index: -1 }] } }]) places.load(raw, of('2026-12-28'));
  assert.equal(places.wasPlayed('abc'), false);
  assert.equal(places.wasPlayed('5'), false);
});

test('play starts where the list stopped', () => {
  const ids = ['1', '2', '3'];
  assert.equal(startingCard(ids, null, false), '1');
  assert.equal(startingCard(ids, '2', false), '2', 'its song had not ended');
  assert.equal(startingCard(ids, '2', true), '3');
  assert.equal(startingCard(ids, '3', true), '1', 'all of it played: from the top');
  assert.equal(startingCard(ids, '9', false), '1', 'the card is gone');
  assert.equal(startingCard([], '2', true), undefined);
});

test('a song that ended is remembered until the list moves', () => {
  const places = createPlaces();
  places.move(best, '1'); places.finish(best);
  const after = createPlaces();
  after.load(places.dump(() => true), () => true);
  assert.equal(after.ended(best), true);
  after.move(best, '2');
  assert.equal(after.ended(best), false);
  assert.equal(after.ended(tags), false);
});

test('the lists of a day are the ones remembered', () => {
  for (const view of ['best', 'surprise', 'tags', 'artist']) {
    const name = listName({ view, tagKeys: ['7'], day });
    assert.equal(isListOf(name, day), true);
    assert.equal(isListOf(name, '2027-01-01'), false);
  }
});

test('a list whose card was hidden goes on from where that card was', () => {
  const order = ['1', '2', '3', '4'];
  assert.equal(cursorIn(['1', '2', '4'], order, '2'), 1);
  assert.equal(cursorIn(['1', '2', '4'], order, '3'), 1, 'the one before it');
  assert.equal(cursorIn(['2', '3', '4'], order, '1'), -1);
  assert.equal(cursorIn(order, order, null), -1);
  assert.equal(startingCard(['1', '2', '4'], '3', false, order), '4');
  assert.equal(startingCard(['2', '3', '4'], '1', false, order), '2');
  assert.equal(startingCard(['1', '2', '3'], '4', false, order), '1', 'it was the last one: from the top');
});

test('the play button of the header is about the song in the bar only when that song is of the list on the page', () => {
  const best = 'best||2026-01-02';
  const song = { id: '1', list: best, context: 'list', waiting: false };
  assert.equal(isSongOf(song, best), true);
  assert.equal(isSongOf({ ...song, list: 'artist|7|2026-01-02' }, best), false);
  assert.equal(isSongOf({ ...song, context: 'liked' }, best), false, 'Liked Songs');
  assert.equal(isSongOf({ ...song, id: null }, best), true, 'nothing played yet');
  assert.equal(isSongOf({ ...song, list: '', waiting: true }, best), true, 'the song played while a list is made');
});

test('a list is found again by its name, with what it was asked for', () => {
  const artist = { id: '71', name: 'Someone' };
  const state = { artistLists: { 71: { date: '2026-12-30', ids: ['1'], artist } }, tagLists: {}, pool: {} };
  const name = listName({ view: 'artist', tagKeys: ['71'], day: '2026-12-30' });
  assert.deepEqual(listRef(state, name), { view: 'artist', keys: ['71'], artist, list: state.artistLists[71] });
  assert.deepEqual(listRef(state, listName({ view: 'tags', tagKeys: ['rock', 'jazz'], day: '2026-12-30' })), { view: 'tags', keys: ['jazz', 'rock'], artist: null, list: null }, 'one that was not made');
  assert.deepEqual(listRef(null, ''), { view: '', keys: [], artist: null, list: null });
});

test('the short name of a list, for the top of the queue', () => {
  assert.equal(listLabel({ view: 'best' }), 'Best matches');
  assert.equal(listLabel({ view: 'artist', labels: ['Someone'] }), 'Artist: Someone');
  assert.equal(listLabel({ view: 'tags', labels: ['rock', 'jazz'] }), 'Tags: rock + jazz');
});

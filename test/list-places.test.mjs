import assert from 'node:assert/strict';
import { test } from 'node:test';
import { comingAfter, listRef, listLabel, createPlaces, isListOf, listAlbums, listName, listTitle, cursorIn, listOrder, startingCard, isSongOf, sortIds, NEWEST, RELEVANCE } from '../src/lib/list-places.js';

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
  tagLists: { 'doom+metal': { date: day, tags: ['doom', 'metal'], ids: ['6', '1'] } },
});

test('the albums of a list are found by its name, as the page shows them', () => {
  const state = stateWith();
  assert.deepEqual(listAlbums(state, listName({ view: 'surprise', day })), ['1', '2', '3']);
  assert.deepEqual(listAlbums(state, listName({ view: 'best', day })), ['4', '5']);
  assert.deepEqual(listAlbums(state, listName({ view: 'tags', tagKeys: ['metal', 'doom'], day })), ['6', '1']);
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
  const song = { id: '1', list: best, context: 'list' };
  assert.equal(isSongOf(song, best), true);
  assert.equal(isSongOf({ ...song, list: 'artist|7|2026-01-02' }, best), false);
  assert.equal(isSongOf({ ...song, context: 'liked' }, best), false, 'Liked Songs');
  assert.equal(isSongOf({ ...song, id: null }, best), true, 'nothing played yet');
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

test('the newest first: by the date of the album, the unknown ones last and the ties as they were', () => {
  const state = { pool: { 1: { song: { released: 5 } }, 2: { song: null }, 3: { song: { released: 9 } }, 4: { song: { released: 5 } }, 5: {} } };
  const ids = ['1', '2', '3', '4', '5'];
  assert.deepEqual(sortIds(state, ids, NEWEST), ['3', '1', '4', '2', '5']);
  assert.deepEqual(sortIds(state, ids, RELEVANCE), ids);
  assert.deepEqual(ids, ['1', '2', '3', '4', '5'], 'the list itself is not touched');
});

test('what comes above the card a list is at is kept to play next, and only that', () => {
  const places = createPlaces();
  places.move('best', '3');
  places.arrived('best', ['1', '2', '3', '4'], true);
  assert.equal(places.isEarly('best', '1'), false, 'the ones that were there were passed over by the user');
  places.arrived('best', ['new', '1', '2', '3', 'below', '4'], true);
  assert.equal(places.isEarly('best', 'new'), true);
  assert.equal(places.isEarly('best', 'below'), false, 'it plays when the list gets there');
  places.takeEarly('best', 'new');
  places.playAside('best', 'new');
  assert.equal(places.at('best'), '3', 'the list goes on from where it was');
  places.goBack('best', 'new');
  assert.equal(places.at('best'), '3');
  places.move('best', 'below');
  places.goBack('best', 'new');
  assert.equal(places.at('best'), '3', 'back to it: what comes after is the same as the first time');
  places.arrived('best', ['new', '1', '2', '3', 'below', '4'], true);
  assert.equal(places.isEarly('best', 'new'), false, 'once');
});

test('nothing is kept apart in the order of relevance, before anything played, or after another order or card is chosen', () => {
  const places = createPlaces();
  places.arrived('best', ['1'], true);
  places.arrived('best', ['new', '1'], true);
  assert.equal(places.isEarly('best', 'new'), false, 'nothing played: it starts from the top');
  places.move('best', '1');
  places.arrived('best', ['a', 'new', '1'], false);
  assert.equal(places.isEarly('best', 'a'), false);
  places.arrived('best', ['b', 'a', 'new', '1'], true);
  assert.equal(places.isEarly('best', 'b'), true);
  places.startOver();
  assert.equal(places.isEarly('best', 'b'), false);
  places.move('best', '1');
  places.arrived('best', ['c', 'b', 'a', 'new', '1'], true);
  places.move('best', 'a');
  assert.equal(places.isEarly('best', 'c'), false);
});

test('another order: the list goes on from its top, without what already played', () => {
  const places = createPlaces();
  for (const id of ['1', '2', '3']) places.move(best, id);
  places.startOver();
  const newest = ['5', '2', '6', '1', '3', '4'];
  const ahead = () => comingAfter(newest, newest, places.at(best), places.passed(best));
  assert.deepEqual(ahead(), ['5', '6', '4']);
  assert.equal(startingCard(newest, places.at(best), places.ended(best), newest, places.passed(best)), '5');
  places.move(best, '5');
  assert.deepEqual(ahead(), ['6', '4']);
  places.goBack(best, '3');
  assert.deepEqual(ahead(), ['5', '6', '4'], 'back to one of before: after it comes the top');
  places.move(best, '6');
  places.startOver();
  assert.deepEqual(comingAfter(['1', '2', '3', '4', '5', '6'], ['1', '2', '3', '4', '5', '6'], places.at(best), places.passed(best)), ['4'], 'and the same on the way back');
});

test('after another order, a card that already played makes the list play again from it', () => {
  const places = createPlaces();
  places.move(best, '1'); places.move(best, '2');
  places.startOver();
  places.move(best, '2');
  assert.deepEqual(comingAfter(['2', '1', '3'], ['2', '1', '3'], '2', places.passed(best)), ['1', '3']);
  assert.equal(startingCard(['1', '2'], null, false, ['1', '2'], new Set(['1', '2'])), '1', 'all of it played: from the top');
});

test('another order is kept after a reload, and what storage had before does not undo it', () => {
  const places = createPlaces();
  places.move(best, '1'); places.move(best, '2');
  const older = places.dump(() => true);
  places.startOver();
  places.load(older, () => true);
  assert.equal(places.at(best), null);
  const after = createPlaces();
  after.load(JSON.parse(JSON.stringify(places.dump(() => true))), () => true);
  assert.equal(after.at(best), null);
  assert.deepEqual([...after.passed(best)], ['1', '2']);
});

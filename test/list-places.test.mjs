import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlaces, listAlbums, listName, listTitle } from '../src/lib/list-places.js';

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

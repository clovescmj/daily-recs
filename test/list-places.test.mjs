import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlaces, listName, listTitle } from '../src/lib/list-places.js';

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

// One genre has one name on the page and is searched in every spelling, however the user's albums write it.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { genreName, genreSpellings } from '../src/lib/genres.js';
import { discoverTags } from '../src/lib/recommender.js';
import { knownTags, recordAlbumTags, tagName } from '../src/lib/taste-profile.js';
import { normalizeTag } from '../src/lib/bandcamp.js';
import { labelOf } from '../src/pages/recs/tag-picker.js';

const record = (...labels) => {
  const state = {};
  labels.forEach((label, i) => recordAlbumTags(state, `https://a.bandcamp.com/album/${i}`, [{ key: normalizeTag(label), label }]));
  return state;
};

describe('the name of a tag', () => {
  test('a known genre has one spelling, whichever the albums use', () => {
    for (const text of ['postpunk', 'post punk', 'post-punk']) assert.equal(tagName(record(text), 'postpunk'), 'post-punk');
    for (const text of ['powerelectronics', 'power-electronics']) assert.equal(tagName(record(text), 'powerelectronics'), 'power electronics');
  });

  test('names saved before are corrected without reading the albums again, in the picker too', () => {
    const state = { tagLabels: { postpunk: 'postpunk' }, albumTags: { a: 'postpunk' } };
    assert.equal(labelOf(state, 'postpunk'), 'post-punk');
    assert.equal(knownTags(state)[0].label, 'post-punk');
  });

  test('a tag that is not a known genre: separate words win over the joined ones, plain letters over dots', () => {
    assert.equal(tagName(record('zolowave', 'zolo wave', 'zolowave'), 'zolowave'), 'zolo wave');
    assert.equal(tagName(record('z.q.x', 'zqx', 'z q x'), 'zqx'), 'zqx');
    assert.equal(tagName({}, 'zqx'), 'zqx');
  });
});

describe('the search in Discover', () => {
  test('asks for every spelling, with hyphens, also when the saved name is the joined one', () => {
    assert.deepEqual(discoverTags('postpunk', 'postpunk'), ['postpunk', 'post-punk']);
    assert.deepEqual(discoverTags('postpunk', undefined), ['postpunk', 'post-punk']);
    assert.deepEqual(discoverTags('powerelectronics', 'powerelectronics'), ['powerelectronics', 'power-electronics']);
    assert.deepEqual(discoverTags('goth', 'goth'), ['goth', 'gothic']);
  });

  test('a genre of one word is still one request', () => {
    for (const key of ['metal', 'techno', 'shoegaze']) assert.deepEqual(discoverTags(key, key), [key]);
  });

  test('a tag that is not a known genre: its key and its name', () => {
    assert.deepEqual(discoverTags('zolowave', 'zolo wave'), ['zolowave', 'zolo-wave']);
    assert.equal(genreName('zolowave'), '');
    assert.deepEqual(genreSpellings('zolowave'), []);
  });
});

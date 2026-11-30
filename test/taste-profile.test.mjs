import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { emptyCollectionCase } from '../src/lib/taste-profile.js';
import { hashSource } from '../src/lib/taste-sync.js';

const album = (n) => ({ url: `https://a${n}.bandcamp.com/album/x${n}`, artist: 'a', title: 't' });
const tagged = (entries) => Object.fromEntries(entries.map(([n, tags]) => [hashSource(album(n).url), tags]));

describe('emptyCollectionCase', () => {
  test('the user has albums of the tag: the note says nothing new came out of them', () => {
    const state = { owned: { sources: [album(1), album(2)] }, albumTags: tagged([[1, 'x|punk']]) };
    assert.deepEqual(emptyCollectionCase(state, ['x']), { hasAlbums: true, scanning: true, scanned: 1, total: 2 });
  });

  test('none has the tag and the scan is going: "yet", with how far it is', () => {
    const state = { owned: { sources: [album(1), album(2), album(3)] }, albumTags: tagged([[1, 'punk']]) };
    assert.deepEqual(emptyCollectionCase(state, ['x']), { hasAlbums: false, scanning: true, scanned: 1, total: 3 });
  });

  test('none has the tag and nothing was scanned yet: still "yet", 0 of the total', () => {
    const state = { owned: { sources: [album(1), album(2), album(3)] }, albumTags: {} };
    assert.deepEqual(emptyCollectionCase(state, ['x']), { hasAlbums: false, scanning: true, scanned: 0, total: 3 });
  });

  test('every album was read and none has the tag: no "yet" and no count', () => {
    const state = { owned: { sources: [album(1), album(2)] }, albumTags: tagged([[1, 'punk'], [2, '']]) };
    assert.deepEqual(emptyCollectionCase(state, ['x']), { hasAlbums: false, scanning: false, scanned: 2, total: 2 });
  });

  test('no library to read (not loaded, or empty): there is no scan to talk about', () => {
    assert.equal(emptyCollectionCase({}, ['x']).scanning, false);
    assert.equal(emptyCollectionCase({ owned: { sources: [] } }, ['x']).scanning, false);
  });

  test('with several tags, an album of any of them counts', () => {
    const state = { owned: { sources: [album(1)] }, albumTags: tagged([[1, 'punk']]) };
    assert.equal(emptyCollectionCase(state, ['x', 'punk']).hasAlbums, true);
  });
});

// What was chosen today survives a reload of the page: the list, and what Artist and Tags were last asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const stored = {};
globalThis.chrome = { storage: { local: { get: async (key) => ({ [key]: stored[key] }), set: async (values) => { Object.assign(stored, structuredClone(values)); } } } };
const { pickedToday, savePicked } = await import('../src/pages/recs/data.js');
const { PICKED_KEY } = await import('../src/lib/storage-keys.js');

const artist = { id: '71', name: 'Someone', url: 'https://someone.bandcamp.com/' };

test('the artist and the tags of today are kept while the page is on another list', async () => {
  await savePicked('best', [], null, { artist, tags: ['rock', 'jazz'] });
  const picked = await pickedToday();
  assert.equal(picked.view, 'best');
  assert.equal(picked.last.artist.name, 'Someone');
  assert.deepEqual(picked.last.tags, ['rock', 'jazz']);
});

test('what an older version saved has none, and what is not ours is dropped', async () => {
  await savePicked('best');
  assert.deepEqual((await pickedToday()).last, { artist: null, tags: [] });
  stored[PICKED_KEY].last = { artist: { id: 'x' }, tags: [1, 'rock'] };
  assert.deepEqual((await pickedToday()).last, { artist: null, tags: ['rock'] });
});

test('on another day nothing is kept', async () => {
  await savePicked('artist', ['71'], artist, { artist, tags: [] });
  stored[PICKED_KEY].date = '2020-01-01';
  assert.equal(await pickedToday(), null);
});

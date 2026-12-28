// The import as the service worker runs it, from one browser to another.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup } from '../src/lib/backup.js';
import { MSG, parseMessage } from '../src/lib/messages.js';
import { emptyState } from '../src/lib/state.js';

function memoryArea() {
  const data = {};
  return {
    data,
    get: async (keys) => Object.fromEntries([].concat(keys).filter((key) => key in data).map((key) => [key, structuredClone(data[key])])),
    set: async (values) => { Object.assign(data, structuredClone(values)); },
    remove: async (key) => { delete data[key]; },
  };
}
const local = memoryArea();
const sync = memoryArea();
globalThis.chrome = { storage: { local, sync, session: memoryArea() } };
const { runImportBackup } = await import('../src/background/jobs.js');

const album = (id) => ({ id, title: 'T', artist: 'A', artistId: '9', url: `https://a.bandcamp.com/album/${id}`, art: '' });
const file = () => {
  const state = { ...emptyState(), votes: { 5: 'd.1' }, shown: ['6'], albumTags: { abc: 'techno' }, pool: { 2: album('2') } };
  const raw = buildBackup({ id: 'bbbbbbbb', version: '1.6.9', state, liked: [{ id: '2', i: 0, title: 'Theirs' }], listening: { since: 1, played: 4, heard: 1, saved: 1, hidden: 1 }, decisions: [{ at: 1, id: '5', action: 'hide' }] });
  return parseMessage({ type: MSG.IMPORT_BACKUP, backup: JSON.parse(JSON.stringify(raw)) }).backup;
};

test('a backup is added to what is stored, and a second time adds nothing', async () => {
  await local.set({ state: { ...emptyState(), shown: ['7'], pool: { 1: album('1') } }, likedSongs: [{ id: '1', i: 0, title: 'Mine' }], listening: { since: 3, played: 2, heard: 0, saved: 0, hidden: 0 } });
  assert.deepEqual(await runImportBackup(file()), { songs: 1, hidden: 1, played: 1, albums: 1 });
  const { state, likedSongs, listening, decisions } = local.data;
  assert.deepEqual(likedSongs.map((song) => song.title), ['Mine', 'Theirs']);
  assert.ok(state.pool[2], 'the album of the new song is known, so the list can show it');
  assert.deepEqual(state.shown, ['7', '6']);
  assert.deepEqual(state.dismissed, ['5']);
  assert.equal(listening.played, 6);
  assert.equal(decisions.length, 1);
  assert.ok(sync.data['taste:0'].includes('5'), 'the hidden album goes to the Google account');

  assert.deepEqual(await runImportBackup(file()), { songs: 0, hidden: 0, played: 0, albums: 0 });
  assert.equal(local.data.listening.played, 6);
  assert.equal(local.data.likedSongs.length, 2);
});

test('it works before the first list was ever made', async () => {
  for (const key of Object.keys(local.data)) delete local.data[key];
  assert.equal((await runImportBackup(file())).songs, 1);
  assert.equal(local.data.likedSongs.length, 1);
});

test('something that is not a backup never reaches the worker', () => {
  assert.equal(parseMessage({ type: MSG.IMPORT_BACKUP }), null);
  assert.equal(parseMessage({ type: MSG.IMPORT_BACKUP, backup: { app: 'x' } }), null);
});

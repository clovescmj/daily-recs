// What the backup buttons say (the About page and the window of the Liked Songs list share this code).
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, readBackup } from '../src/lib/backup.js';
import { MSG } from '../src/lib/messages.js';
import { emptyState } from '../src/lib/state.js';
import { exportBackup, importBackup } from '../src/pages/shared/backup.js';

let stored, files, sent, answer, said;
const say = (text) => said.push(text);
const file = (text) => new Blob([text]);
const valid = () => JSON.stringify(buildBackup({ id: 'bbbbbbbb', version: '1.6.9', state: emptyState(), liked: [{ id: '2', i: 0, title: 'Song' }] }));

beforeEach(() => {
  stored = {}; files = []; sent = []; said = []; answer = async () => ({ ok: true, added: { songs: 0, played: 0, hidden: 0, albums: 0 } });
  globalThis.chrome = {
    runtime: { getManifest: () => ({ version: '1.6.9' }), sendMessage: (message) => { sent.push(message); return answer(); } },
    storage: { local: { get: async () => stored, set: async (values) => { Object.assign(stored, values); } } },
  };
  let blob = null;
  URL.createObjectURL = (made) => { blob = made; return 'blob:x'; };
  URL.revokeObjectURL = () => {};
  globalThis.setTimeout = () => 0;   // (nothing to clean up here)
  globalThis.document = { createElement: () => ({ click() { files.push({ name: this.download, blob }); }, remove() {} }), body: { appendChild() {} } };
});

test('export: the file can be imported, and its name is said', async () => {
  stored.likedSongs = [{ id: '1', i: 0, title: 'Mine' }];
  await exportBackup(say);
  assert.equal(files.length, 1);
  assert.deepEqual(said, [`Exported to ${files[0].name}.`]);
  assert.equal(readBackup(JSON.parse(await files[0].blob.text())).liked[0].title, 'Mine');
});

test('export: with nothing saved there is no file; a failure is said', async () => {
  await exportBackup(say);
  chrome.storage.local.get = async () => { throw new Error('no storage'); };
  await exportBackup(say);
  assert.equal(files.length, 0);
  assert.deepEqual(said, ['There is nothing to export yet.', "Couldn't export the backup. Try again."]);
});

test('import: says what was added', async () => {
  answer = async () => ({ ok: true, added: { songs: 31, played: 1, hidden: 0, albums: 2 } });
  await importBackup(file(valid()), say);
  assert.equal(sent[0].type, MSG.IMPORT_BACKUP);
  assert.deepEqual(said, ['Importing… If a list is being made, this waits for it.', 'Added: 31 liked songs, 1 played or skipped album, the genres of 2 albums.']);
});

test('import: nothing new, or a failure', async () => {
  await importBackup(file(valid()), say);
  assert.equal(said.at(-1), 'Everything in this backup was already here.');
  answer = async () => ({ ok: false });
  await importBackup(file(valid()), say);
  assert.equal(said.at(-1), "Couldn't import the backup. Try again: nothing is added twice.");
});

test('import: another file (a CSV, some other JSON) is refused and never sent', async () => {
  for (const text of ['Artist,Song\r\nA,B', '{"a":1}', '']) await importBackup(file(text), say);
  assert.equal(sent.length, 0);
  assert.deepEqual([...new Set(said)], ["This file isn't a Daily Recs backup, or it comes from a newer version."]);
});

// The backup of the About page: everything goes into a file, and reading it only adds to what is already there.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addToState, backupName, buildBackup, mergeDecisions, mergeListening, mergeSongs, readBackup } from '../src/lib/backup.js';
import { emptyState } from '../src/lib/state.js';
import { hashSource } from '../src/lib/taste-sync.js';

const album = (id, more = {}) => ({ id, title: `T${id}`, artist: 'A', artistId: `9${id}`, url: `https://a.bandcamp.com/album/${id}`, art: 'https://f4.bcbits.com/img/a1_2.jpg', ...more });
const listening = (since, played, more = {}) => ({ since, played, heard: 0, saved: 0, hidden: 0, ...more });
/** What a file gives back: written as text and read again, like the real one. */
const file = (data) => readBackup(JSON.parse(JSON.stringify(buildBackup({ id: 'aaaaaaaa', version: '1.6.9', ...data }))));
const stateWith = (values) => ({ ...emptyState(), ...values });

describe('what the backup keeps', () => {
  test('everything the user built up comes back from the file', () => {
    const state = stateWith({
      votes: { 1: 'd.abc' }, sourceDislikes: { s1: 2 }, shown: ['2'], shownArtists: ['92', '95:band: one'], playedToday: ['3'], playedArtistsToday: ['93:band two', 'x:bad'],
      scoped: { 4: { keys: ['metal'], artistId: '94', near: ['5'] } }, avoid: { 1: { artistId: '91', near: ['6'] } }, wishlisted: ['7'], wishlistedSongs: { 7: '77' },
      albumTags: { abc: 'metal|doom' }, tagLabels: { metal: 'metal' }, rescan: ['abc'], pool: { 7: album('7'), 8: album('8'), 9: album('9') },
    });
    const liked = [{ id: '8', i: 0, title: 'Song', all: true }];
    const read = file({ state, liked, listening: listening(5, 3), decisions: [{ at: 1, id: '1', action: 'hide', view: 'best' }] });
    assert.deepEqual(read.votes, { 1: 'd.abc' });
    assert.deepEqual(read.shown, ['2', '3'], 'what was played today counts too');
    assert.deepEqual(read.shownArtists, ['92', '95:band: one', '93:band two']);
    assert.deepEqual(read.scoped, state.scoped);
    assert.deepEqual(read.avoid, state.avoid);
    assert.deepEqual(read.wishlisted, ['7']);
    assert.deepEqual(read.wishlistedSongs, { 7: '77' });
    assert.deepEqual(read.albumTags, { abc: 'metal|doom' });
    assert.deepEqual(read.rescan, ['abc']);
    assert.deepEqual(read.liked, liked);
    assert.deepEqual(Object.keys(read.albums), ['7', '8'], 'only the albums that something points at');
    assert.equal(read.listening.aaaaaaaa.played, 3);
    assert.equal(read.decisions.length, 1);
  });

  test('another file, or a newer kind of backup, is not read', () => {
    for (const raw of [null, 'x', [], {}, { app: 'other', v: 1 }, { app: 'daily-recs', v: 99 }]) assert.equal(readBackup(raw), null);
  });

  test('entries of a shape we never write are dropped', () => {
    const read = readBackup(JSON.parse(`{"app":"daily-recs","v":1,"votes":{"x":"d.1","2":"zzz","3":"d.1","__proto__":{"4":"d.1"}},"shown":["5","<b>",6],
      "liked":[{"id":"1","i":-1,"title":"a"},{"id":"1","i":0,"title":7},null],"albums":{"1":{"id":"1","title":"T","artist":"A","url":"javascript:1"},"2":{"title":"T","artist":"A","url":"https://a.bandcamp.com/album/t","art":"https://evil.example/x.jpg"}},
      "listening":{"bad id":{"played":3},"aaaaaaaa":{"since":1,"played":-4,"heard":"9"}},"albumTags":{"abc":5,"abd":"metal"}}`));
    assert.deepEqual(read.votes, { 3: 'd.1' });
    assert.deepEqual(read.shown, ['5', '6']);
    assert.deepEqual(read.liked, [{ id: '1', i: 0, title: '' }]);
    assert.deepEqual(Object.keys(read.albums), ['2']);
    assert.equal(read.albums[2].art, '');
    assert.deepEqual(Object.keys(read.listening), ['aaaaaaaa']);
    assert.equal(read.listening.aaaaaaaa.played, 0);
    assert.deepEqual(read.albumTags, { abd: 'metal' });
  });

  test('the file name has the date', () => assert.equal(backupName(new Date(2026, 11, 28)), 'daily-recs-backup-2026-12-28.json'));
});

describe('reading a backup only adds', () => {
  test('what is already here wins, and nothing is taken away', () => {
    const url = 'https://mine.bandcamp.com/album/x';
    const here = stateWith({
      votes: { 1: 'n.zz', 2: 'd.1' }, dismissed: ['2'], shown: ['10'], pool: { 7: album('7', { title: 'Mine', srcs: { s: 1 } }) }, wishlisted: ['7'],
      albumTags: { [hashSource(url)]: 'metal' }, tasteTags: { metal: 1 }, scoped: { 4: { keys: ['doom'], artistId: '', near: [] } },
    });
    const there = stateWith({
      votes: { 1: 'd.zzz', 3: 'd.1' }, shown: ['10', '11'], shownArtists: ['99'], pool: { 7: album('7'), 8: album('8') }, wishlisted: ['7', '8'],
      albumTags: { [hashSource(url)]: 'pop', abc: 'techno' }, scoped: { 4: { keys: ['metal'], artistId: '', near: [] }, 5: { keys: ['metal'], artistId: '', near: [] } },
    });
    const added = addToState(here, file({ state: there }));
    assert.equal(here.votes[1], 'n.zz', 'an album taken back here stays taken back');
    assert.deepEqual([...here.dismissed].sort(), ['2', '3']);
    assert.deepEqual(here.shown, ['10', '11']);
    assert.deepEqual(here.shownArtists, ['99']);
    assert.equal(here.pool[7].title, 'Mine');
    assert.deepEqual(here.pool[8].srcs, {});
    assert.deepEqual(here.wishlisted, ['7', '8']);
    assert.equal(here.albumTags[hashSource(url)], 'metal');
    assert.deepEqual(here.scoped[4].keys, ['doom']);
    assert.ok(here.scoped[5]);
    assert.deepEqual(here.tasteTags, { metal: 1, techno: 1 });
    assert.deepEqual(added, { hidden: 2, played: 1, albums: 1 });
  });

  test('the same file again changes nothing', () => {
    const backup = file({ state: stateWith({ votes: { 3: 'd.1' }, shown: ['11'], albumTags: { abc: 'techno' }, rescan: ['abc'], pool: { 8: album('8') }, wishlisted: ['8'] }) });
    const here = emptyState();
    addToState(here, backup);
    const once = structuredClone(here);
    assert.deepEqual(addToState(here, backup), { hidden: 0, played: 0, albums: 0 });
    assert.deepEqual(here, once);
    assert.deepEqual(here.rescan, ['abc'], 'tags that were cut there are read again here');
  });

  test('songs: only the new ones, after the ones that are here', () => {
    const here = [{ id: '1', i: 0, title: 'Mine', all: true }];
    const next = mergeSongs(here, [{ id: '1', i: 0, title: 'Theirs' }, { id: '2', i: 0, title: 'New' }, { id: '2', i: 0, title: 'Twice' }]);
    assert.deepEqual(next, [...here, { id: '2', i: 0, title: 'New' }]);
  });

  test('decisions: joined by date, each once', () => {
    const one = { at: 1, id: '1', action: 'hide' }; const two = { at: 2, id: '2', action: 'wish' };
    assert.deepEqual(mergeDecisions([two], [one, two]), [one, two]);
  });
});

describe('the numbers of "Your listening"', () => {
  const read = (id, record, imported) => file({ id, state: emptyState(), listening: record, imported }).listening;

  test('are added up, and only once for the same file', () => {
    const theirs = read('bbbbbbbb', listening(5, 10, { saved: 2, genres: { metal: { played: 10, liked: 2 } }, lists: { best: { played: 4, liked: 1 } } }));
    const mine = listening(9, 7, { genres: { metal: { played: 7, liked: 0 } } });
    const once = mergeListening({ id: 'aaaaaaaa', record: mine, imported: {} }, theirs);
    assert.equal(once.record.played, 17);
    assert.equal(once.record.saved, 2);
    assert.equal(once.record.since, 5);
    assert.deepEqual(once.record.genres.metal, { played: 17, liked: 2 });
    assert.deepEqual(once.record.lists.best, { played: 4, liked: 1 });
    assert.deepEqual(mergeListening({ id: 'aaaaaaaa', ...once }, theirs), once);
  });

  test('a later file of the same browser adds only what is new', () => {
    const first = mergeListening({ id: 'aaaaaaaa', record: listening(9, 7), imported: {} }, read('bbbbbbbb', listening(5, 10)));
    const later = mergeListening({ id: 'aaaaaaaa', ...first }, read('bbbbbbbb', listening(5, 12)));
    assert.equal(later.record.played, 19);
  });

  test('a file that goes there and comes back does not count the same songs twice', () => {
    const there = mergeListening({ id: 'bbbbbbbb', record: listening(5, 10), imported: {} }, read('aaaaaaaa', listening(9, 7)));
    assert.equal(there.record.played, 17);
    const back = mergeListening({ id: 'aaaaaaaa', record: listening(9, 7), imported: {} }, read('bbbbbbbb', there.record, there.imported));
    assert.equal(back.record.played, 17);
  });

  test('a browser that counted nothing yet takes the numbers as they are', () => {
    assert.equal(mergeListening({ id: 'aaaaaaaa', record: undefined, imported: undefined }, read('bbbbbbbb', listening(5, 10))).record.played, 10);
    assert.equal(mergeListening({ id: 'aaaaaaaa', record: undefined, imported: undefined }, {}).record, undefined);
  });
});

test('a hidden album keeps its artist in the backup, and one of an older version stays as it was', () => {
  const avoid = { 1: { artistId: '91', artist: '91:name', near: [] }, 2: { artistId: '92', near: [] }, 3: { artistId: '93', artist: '', near: [] } };
  const read = readBackup(JSON.parse(JSON.stringify({ app: 'daily-recs', v: 1, avoid })));
  assert.deepEqual(read.avoid, avoid);
  assert.ok(!('artist' in readBackup({ app: 'daily-recs', v: 1, avoid: { 1: { artistId: '91', artist: { a: 1 }, near: [] } } }).avoid[1]));
});

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSource, countFeedback, countListen, earnsPlayedMark, emptyListening, hitRate, listeningSummary, listenSource, RATE_AFTER_PLAYED } from '../src/lib/listening.js';

describe('the mark "Played" of a card', () => {
  test('ten seconds of the song earn it, less do not', () => {
    for (const seconds of [0, 2, 9.9]) assert.equal(earnsPlayedMark({ seconds, ended: false }), false);
    for (const seconds of [10, 45]) assert.equal(earnsPlayedMark({ seconds, ended: false }), true);
  });

  test('a song shorter than that earns it when it ends', () => {
    assert.equal(earnsPlayedMark({ seconds: 6, ended: true }), true);
  });
});

describe('the counts of the About page', () => {
  test('a first count starts the record at that moment', () => {
    const record = countListen(undefined, 'played', 1000);
    assert.deepEqual(record, { since: 1000, played: 1, heard: 0, saved: 0, hidden: 0 });
  });

  test('songs played and heard are counted; anything else is left as it was', () => {
    let record = emptyListening(5);
    record = countListen(record, 'played', 9);
    record = countListen(record, 'heard', 9);
    assert.equal(countListen(record, 'skipped', 9), record);
    assert.deepEqual(record, { since: 5, played: 1, heard: 1, saved: 0, hidden: 0 });
  });

  test('a song liked from the lists counts once, and unliking it takes it back (never below zero)', () => {
    let record = emptyListening(1);
    for (const kind of ['liked', 'liked', 'unliked', 'unliked', 'unliked']) record = countListen(record, kind);
    assert.equal(record.saved, 0);
    record = countListen(record, 'liked');
    assert.equal(record.saved, 1);
  });

  test('the wishlist and Liked Songs feedback no longer count as liked; a hide counts and its opposite takes it back', () => {
    let record = emptyListening(1);
    for (const kind of ['wish', 'save', 'unwish', 'unsave', 'dislike']) record = countFeedback(record, kind);
    assert.equal(record.saved, 0);
    assert.equal(record.hidden, 1);
    record = countFeedback(record, 'undislike');
    assert.equal(record.hidden, 0);
  });

  test('the hit rate is the share of the songs played that were saved', () => {
    assert.equal(hitRate(emptyListening()), null);
    assert.equal(hitRate({ ...emptyListening(), played: 40, saved: 10 }), 0.25);
    assert.equal(hitRate({ ...emptyListening(), played: 2, saved: 5 }), 1);
  });

  test('a broken record starts again', () => {
    assert.deepEqual(countListen({ played: 'x' }, 'played', 7), { since: 7, played: 1, heard: 0, saved: 0, hidden: 0 });
  });
});

describe('what About shows', () => {
  test('is empty before anything was counted', () => {
    const s = listeningSummary(undefined);
    assert.equal(s.empty, true);
    assert.deepEqual([s.played, s.heard, s.saved, s.hidden], [0, 0, 0, 0]);
    assert.equal(listeningSummary({ since: 1, played: 0, hidden: 1 }).empty, false);
  });
  test('waits for enough songs before showing the share', () => {
    const s = listeningSummary({ since: 1, played: RATE_AFTER_PLAYED - 1, saved: 5 });
    assert.equal(s.rate, '–');
    assert.equal(s.empty, false);
    assert.match(s.detail, new RegExp(`after ${RATE_AFTER_PLAYED} songs played \\(1 to go\\)`));
  });
  test('shows the share as a whole percent once enough played', () => {
    const s = listeningSummary({ since: 1, played: 412, heard: 96, saved: 74, hidden: 31 });
    assert.equal(s.rate, '18%');
    assert.equal(s.detail, 'Out of the songs you played, how many you liked.');
    assert.equal(s.since, 1);
  });
});

describe('where the songs played and liked came from', () => {
  test('a song played or liked is counted under its list and the main genre of its album; the totals stay the same', () => {
    let record = emptyListening(1);
    record = countListen(record, 'played', 2, listenSource('surprise', { tags: ['metal', 'black metal'] }));
    record = countListen(record, 'played', 2, listenSource('best', { tags: ['electronic', 'ebm'] }));
    record = countListen(record, 'liked', 2, listenSource('surprise', { tags: ['metal'] }));
    record = countListen(record, 'heard', 2, listenSource('surprise', { tags: ['metal'] }));   // only played and liked are split
    assert.equal(record.played, 2);
    assert.equal(record.saved, 1);
    assert.deepEqual(record.lists, { surprise: { played: 1, liked: 1 }, best: { played: 1, liked: 0 } });
    assert.deepEqual(record.genres, { metal: { played: 1, liked: 1 }, ebm: { played: 1, liked: 0 } });
  });

  test('unliking takes it back, never below zero, and a count without a source changes only the totals', () => {
    let record = countListen(emptyListening(1), 'unliked', 2, { list: 'best', genre: 'techno' });
    assert.deepEqual(record.lists.best, { played: 0, liked: 0 });
    record = countListen(emptyListening(1), 'played', 2);
    assert.equal(record.lists, undefined);
  });

  test('an unknown list or a strange genre is dropped', () => {
    assert.deepEqual(cleanSource({ list: 'queue', genre: '<b>x</b>' }), { list: '', genre: '' });
    assert.deepEqual(cleanSource({ list: 'tags', genre: 'postpunk' }), { list: 'tags', genre: 'postpunk' });
    assert.deepEqual(listenSource('liked', null), { list: '', genre: '' });
  });
});

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isAbout, isMaking, pendingOutcome } from '../src/lib/pending.js';

test('a run is about a list when it is the same one', () => {
  const best = { view: 'best', keys: [] };
  const tags = { view: 'tags', keys: ['rock', 'jazz'] };
  const artist = { view: 'artist', keys: ['71'] };
  assert.ok(isAbout({ mode: 'best' }, best));
  assert.ok(!isAbout({ mode: 'surprise' }, best));
  assert.ok(isAbout({ mode: 'tags', tags: ['jazz', 'rock'] }, tags), 'in any order');
  assert.ok(!isAbout({ mode: 'tags', tags: ['jazz'] }, tags));
  assert.ok(isAbout({ mode: 'artist', artist: { id: '71' } }, artist));
  assert.ok(!isAbout({ mode: 'artist', artist: { id: '72' } }, artist), 'the run of another artist, that goes on after the user left it');
  assert.ok(isAbout({}, artist), 'one that does not say');
});

test('a list is being made while it was asked for and has no answer, or while the run is about it', () => {
  const artist = { view: 'artist', keys: ['71'] };
  const best = { view: 'best', keys: [] };
  assert.ok(isMaking(null, artist, [artist]), 'it waits for its turn');
  assert.ok(isMaking({ running: true, mode: 'surprise' }, artist, [artist, best]), 'also behind another one');
  assert.ok(isMaking({ running: true, mode: 'artist', artist: { id: '71' } }, artist), 'after a reload only the run says it');
  assert.ok(!isMaking({ running: true, mode: 'artist', artist: { id: '71' } }, { view: 'artist', keys: ['72'] }));
  assert.ok(!isMaking({ running: false, mode: 'artist', artist: { id: '71' } }, artist));
  assert.ok(!isMaking({ running: true }, best), 'a run that does not say what it is about lights no button');
  assert.ok(!isMaking(null, best));
});

describe('pendingOutcome', () => {
  test('a list that exists is ready, whatever the run says', () => {
    assert.equal(pendingOutcome({ sawRunning: false }, { hasList: true, running: false }), 'ready');
    assert.equal(pendingOutcome({ sawRunning: true }, { hasList: true, running: true }), 'ready');
  });

  test('a run that is going on is running; one that has not started yet is waiting', () => {
    assert.equal(pendingOutcome({ sawRunning: false }, { hasList: false, running: true }), 'running');
    assert.equal(pendingOutcome({ sawRunning: false }, { hasList: false, running: false }), 'waiting');
  });

  test('a run that was seen and is over, without a list, has ended', () => {
    assert.equal(pendingOutcome({ sawRunning: true }, { hasList: false, running: false }), 'ended');
  });
});

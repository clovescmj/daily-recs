import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { isAbout, pendingOutcome } from '../src/lib/pending.js';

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

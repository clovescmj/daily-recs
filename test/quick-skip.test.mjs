import test from 'node:test';
import assert from 'node:assert/strict';
import { isQuickSkip } from '../src/lib/listening.js';

const song = { id: '10', nextId: '11', context: 'list', waiting: false, seconds: 1.2, failed: false };

test('leaving a song of the list before two seconds is a quick skip', () => {
  assert.equal(isQuickSkip(song), true);
  assert.equal(isQuickSkip({ ...song, nextId: null }), true, 'the next button');
});

test('what is not a quick skip', () => {
  const not = {
    'it went on for two seconds: it counts as played': { seconds: 2 },
    'it never started': { seconds: 0 },
    'it could not be played': { failed: true },
    'the same album was chosen (a pause)': { nextId: '10' },
    'a song of Liked Songs': { context: 'liked' },
    'the song of the loading box': { waiting: true },
    'an id that is not an album': { id: 'w:https://a.bandcamp.com/album/b' },
    'nothing plays': { id: null },
  };
  for (const [why, change] of Object.entries(not)) assert.equal(isQuickSkip({ ...song, ...change }), false, why);
});

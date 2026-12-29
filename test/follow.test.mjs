import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../src/content/follow.js';

// Window of 800: from 54 (tab bar) to 720 (player bar) is free. Rows of 300 in a frame that starts at 200, page scrolled by 100.
const base = { frameTop: 200, viewHeight: 800, topBar: 54, bottomBar: 80, scrollY: 100, prev: null };
const row = (n) => ({ top: n * 300, bottom: n * 300 + 300 });
const target = (more) => globalThis.DRFollow.target({ ...base, ...more });

test('the row stops 24 px under the fixed bar', () => {
  assert.equal(target({ mode: 'go', row: row(2), prev: row(1) }), 100 + 200 + 600 - 54 - 24);
  assert.equal(target({ mode: 'go', row: row(2), prev: row(1), topBar: 0 }), 100 + 200 + 600 - 24);
});
test('a song that ended moves the page only when its row was still on screen', () => {
  assert.notEqual(target({ mode: 'auto', row: row(2), prev: row(1) }), null);
  assert.equal(target({ mode: 'auto', row: row(9), prev: row(8) }), null);
  assert.equal(target({ mode: 'auto', row: row(2), prev: null }), null);
});
test('a row behind the tab bar or the player bar is not on screen', () => {
  assert.equal(target({ mode: 'auto', row: row(1), prev: row(0), frameTop: -250 }), null);
  assert.equal(target({ mode: 'auto', row: row(1), prev: row(0), frameTop: 725 }), null);
});
test('next and previous always bring the row, and stay when it is the same one and fits', () => {
  assert.notEqual(target({ mode: 'go', row: row(9), prev: row(8) }), null);
  assert.equal(target({ mode: 'go', row: row(0), prev: row(0) }), null);
  assert.notEqual(target({ mode: 'go', row: row(9), prev: row(9) }), null);
  assert.equal(target({ mode: 'auto', row: row(1), prev: row(1) }), null);
});
test('play on a card moves only when its row does not fit on screen', () => {
  assert.equal(target({ mode: 'play', row: row(0) }), null);
  assert.notEqual(target({ mode: 'play', row: row(1) }), null, 'its foot is behind the player bar');
});
test('in a window shorter than a row, a row whose top is on screen stays', () => {
  assert.equal(target({ mode: 'play', row: row(0), viewHeight: 400 }), null);
});
test('in a window shorter than a row, play on a card that shows does not move the page under the pointer', () => {
  assert.equal(target({ mode: 'play', row: row(0), viewHeight: 400, frameTop: 53 }), null, 'its top is just behind the tab bar');
  assert.equal(target({ mode: 'play', row: row(0), viewHeight: 400, frameTop: -100 }), null);
  assert.notEqual(target({ mode: 'play', row: row(0), viewHeight: 400, frameTop: -250 }), null, 'all of it is behind the tab bar');
});
test('never above the top of the page', () => {
  assert.equal(target({ mode: 'go', row: row(0), prev: row(1), frameTop: 60, scrollY: 0 }), 0);
});

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { latestNews, newsAction } from '../src/lib/news.js';

const page = `<h1>What's new</h1><p>You have <strong id="version">–</strong>.</p>
  <!-- one block per release -->
  <h2>1.5 · Songs, not albums</h2>
  <p>Every card is <em>a song</em>.</p>
  <h3>Improvements</h3>
  <ul>
    <li>A card is <strong>one song</strong>, with its "artist" &amp; album.</li>
    <li>The next song is the next card.</li>
  </ul>
  <h2>1.4 · Older</h2><ul><li>Old news.</li></ul>`;

describe('latestNews', () => {
  test('the first block: its title, its text and its items, as plain text', () => {
    assert.deepEqual(latestNews(page), {
      title: '1.5 · Songs, not albums',
      text: 'Every card is a song.',
      items: ['A card is one song, with its "artist" & album.', 'The next song is the next card.'],
      action: null,
    });
  });

  test('a block with only the text: nothing comes from the next one', () => {
    assert.deepEqual(latestNews('<h2>1.6 · A</h2><p>One thing.</p><h2>1.5 · B</h2><p>Two.</p><ul><li>Old</li></ul>'), { title: '1.6 · A', text: 'One thing.', items: [], action: null });
  });

  test('the button to try it: what it opens and its label', () => {
    assert.deepEqual(latestNews('<h2 data-open="artist" data-label="Choose one">1.6 · A</h2><p>One.</p><h2 data-open="x" data-label="y">1.5 · B</h2>'), { title: '1.6 · A', text: 'One.', items: [], action: { open: 'artist', label: 'Choose one' } });
    assert.equal(latestNews('<h2 data-open="artist">1.6 · A</h2><p>One.</p>').action, null, 'without a label there is no button');
  });

  test('null when there is no block', () => {
    assert.equal(latestNews('<p>nothing</p>'), null);
    assert.equal(latestNews(''), null);
  });
});

describe('newsAction', () => {
  test('shown while the user has not closed that block', () => {
    assert.equal(newsAction({ title: '1.5', seen: '1.4', hasLibrary: true }), 'show');
  });
  test('not shown after it was closed', () => {
    assert.equal(newsAction({ title: '1.5', seen: '1.5', hasLibrary: true }), 'none');
  });
  test('a new user: only marked as seen', () => {
    assert.equal(newsAction({ title: '1.5', seen: undefined, hasLibrary: false }), 'mark');
  });
  test('a user of an older version, from before this notice existed: shown', () => {
    assert.equal(newsAction({ title: '1.5', seen: undefined, hasLibrary: true }), 'show');
  });
});

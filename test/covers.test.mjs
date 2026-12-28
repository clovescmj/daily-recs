// Covers: each place of the page asks Bandcamp for the size it shows.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { CARD_COVER, SMALL_COVER, coverUrl } from '../src/lib/covers.js';
import { cardHtml } from '../src/pages/recs/cards.js';

const IMG = 'https://f4.bcbits.com/img/';

describe('coverUrl', () => {
  test('any size Bandcamp gives becomes the size asked for', () => {
    for (const size of ['1x1_120', '1x1_700', '2', '5', '16']) {
      assert.equal(coverUrl(`${IMG}a3190407865_${size}.jpg`, CARD_COVER), `${IMG}a3190407865_16.jpg`);
      assert.equal(coverUrl(`${IMG}a3190407865_${size}.jpg`, SMALL_COVER), `${IMG}a3190407865_7.jpg`);
    }
  });

  test('an id that starts with zero stays as it is', () => {
    assert.equal(coverUrl(`${IMG}a0123456789_2.jpg`, CARD_COVER), `${IMG}a0123456789_16.jpg`);
  });

  test('an address it does not know is left alone, and no cover stays no cover', () => {
    for (const url of [`${IMG}a1.jpg`, `${IMG}0012345_10.jpg`, 'https://evil.example/img/a1_2.jpg', 'https://f4.bcbits.com.evil.example/img/a1_2.jpg', 'data:image/png;base64,x']) {
      assert.equal(coverUrl(url, CARD_COVER), url);
    }
    assert.equal(coverUrl('', CARD_COVER), '');
    assert.equal(coverUrl(undefined, CARD_COVER), '');
  });
});

test('a card shows the 700 px cover, also for an album saved with the thumbnail', () => {
  const album = { id: '1', title: 'T', artist: 'A', url: 'https://x.bandcamp.com/album/a', art: `${IMG}a3190407865_1x1_120.jpg` };
  assert.ok(cardHtml(album, { disliked: false }).includes(`src="${IMG}a3190407865_16.jpg"`));
});

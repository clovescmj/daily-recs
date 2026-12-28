import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { MSG, parseMessage } from '../src/lib/messages.js';
import { createMessageHandler } from '../src/background/messages.js';

const EXT_ID = 'abcdefghijklmnopabcdefghijklmnop';
const EXT_URL = `chrome-extension://${EXT_ID}/`;

describe('parseMessage', () => {
  test('accepts well-formed messages and normalises them', () => {
    assert.deepEqual(parseMessage({ type: MSG.REFRESH, force: true, mode: 'surprise', junk: 1 }), { type: 'refresh', force: true, mode: 'surprise', tags: [] });
    assert.deepEqual(parseMessage({ type: MSG.REFRESH, mode: 'whatever' }), { type: 'refresh', force: false, mode: 'best', tags: [] });
    assert.deepEqual(parseMessage({ type: MSG.REFRESH, mode: 'tags', tags: ['metal', 'post punk!', 42, 'noise'] }), { type: 'refresh', force: false, mode: 'tags', tags: ['metal', 'noise'] });
    assert.deepEqual(parseMessage({ type: MSG.EXTEND_LIST, view: 'tags', tags: ['metal'] }), { type: 'extend-list', view: 'tags', count: 1, tags: ['metal'] });
    assert.equal(parseMessage({ type: MSG.EXTEND_LIST, count: 50 }).count, 50);
    assert.equal(parseMessage({ type: MSG.EXTEND_LIST, count: 500 }).count, 1);
    assert.equal(parseMessage({ type: MSG.EXTEND_LIST, count: 'x' }).count, 1);
    assert.deepEqual(parseMessage({ type: MSG.EXTEND_LIST, view: 'x' }), { type: 'extend-list', view: 'best', count: 1, tags: [] });
    assert.deepEqual(parseMessage({ type: MSG.MORE_DISCOVER, tags: ['metal', 'bad tag!', 5] }), { type: 'more-discover', tags: ['metal'] });
    assert.deepEqual(parseMessage({ type: MSG.MORE_DISCOVER }), { type: 'more-discover', tags: [] });
    assert.deepEqual(parseMessage({ type: MSG.FEEDBACK, id: '123', kind: 'dislike' }), { type: 'feedback', id: '123', kind: 'dislike' });
    assert.deepEqual(parseMessage({ type: MSG.FEEDBACK, id: '9', kind: 'save', index: 2, track: 'Song\nname' }), { type: 'feedback', id: '9', kind: 'save', index: 2, track: 'Song name' });
    assert.equal(parseMessage({ type: MSG.FEEDBACK, id: '9', kind: 'save', index: -1, track: 'x' }), null, 'a track needs its number');
    assert.equal(parseMessage({ type: MSG.FEEDBACK, id: '9', kind: 'unsave', track: 'x' }), null);
    assert.deepEqual(parseMessage({ type: MSG.FEEDBACK, id: '9', kind: 'wish' }), { type: 'feedback', id: '9', kind: 'wish' });
    assert.deepEqual(parseMessage({ type: MSG.WISHLIST_OP, op: 'add', id: 5, bandId: '6' }), { type: 'wishlist-op', op: 'add', id: '5', bandId: '6', itemType: 'a' });
    assert.equal(parseMessage({ type: MSG.WISHLIST_OP, op: 'add', id: 5, bandId: '6', itemType: 't' }).itemType, 't');
    assert.equal(parseMessage({ type: MSG.WISHLIST_OP, op: 'add', id: 5, bandId: '6', itemType: 'x' }).itemType, 'a');
    assert.equal(parseMessage({ type: MSG.FEEDBACK, id: 5, kind: 'wish', trackId: '77' }).trackId, '77');
  });

  test('rejects malformed or hostile payloads', () => {
    const bad = [
      null, 'x', 42, {}, { type: 'unknown' },
      { type: MSG.FEEDBACK, id: '12; drop', kind: 'like' },
      { type: MSG.FEEDBACK, id: '12', kind: 'delete-everything' },
      { type: MSG.WISHLIST_OP, op: 'add', id: '1' },
      { type: MSG.WISHLIST_OP, op: 'nuke', id: '1', bandId: '2' },
      { type: MSG.WISHLIST_QUEUE, op: 'add', id: '<script>', bandId: '2' },
      { type: MSG.MARK_PLAYED },
      { type: MSG.MARK_PLAYED, id: 'x' },
      { type: MSG.MARK_SKIPPED },
      { type: MSG.LISTEN, kind: 'skipped' },
      { type: MSG.LISTEN },
    ];
    for (const message of bad) assert.equal(parseMessage(message), null, JSON.stringify(message));
  });
});

describe('message handler', () => {
  const calls = [];
  const jobs = new Proxy({}, { get: (_, name) => async (...args) => { calls.push([name, ...args]); } });
  const runInPage = async (tabId, op) => ({ ok: true, tabId, op });
  const schemes = [];
  const handle = createMessageHandler({ extensionId: EXT_ID, extensionUrl: EXT_URL, runInPage, jobs, setScheme: async (dark) => { schemes.push(dark); } });

  const fromPage = { id: EXT_ID, url: `${EXT_URL}src/pages/recs/recs.html`, tab: { id: 7 } };
  const fromProfile = { id: EXT_ID, url: 'https://bandcamp.com/someone', tab: { id: 7 } };
  const reset = () => { calls.length = 0; };

  test('dispatches valid messages from extension pages', async () => {
    reset();
    assert.deepEqual(await handle({ type: MSG.FEEDBACK, id: '10', kind: 'like' }, fromPage), { ok: true });
    assert.deepEqual(await handle({ type: MSG.MARK_PLAYED, id: '10' }, fromPage), { ok: true });
    assert.deepEqual(await handle({ type: MSG.LISTEN, kind: 'heard' }, fromPage), { ok: true });
    assert.deepEqual(await handle({ type: MSG.MARK_SKIPPED, id: '11' }, fromPage), { ok: true });
    assert.deepEqual(calls.map((c) => c[0]), ['runFeedback', 'runMarkPlayed', 'runListen', 'runMarkSkipped']);
    assert.deepEqual(calls[2], ['runListen', 'heard', { list: '', genre: '' }]);
    assert.deepEqual(calls[0][1], { type: 'feedback', id: '10', kind: 'like' });
  });

  test('"Load more albums" is answered with the ids that were added, and only for our own pages', async () => {
    reset();
    const reply = await handle({ type: MSG.MORE_DISCOVER, tags: ['metal'] }, fromPage);
    assert.equal(reply.ok, true);
    assert.deepEqual(calls[0], ['runMoreDiscover', { type: 'more-discover', tags: ['metal'] }]);
    assert.equal((await handle({ type: MSG.MORE_DISCOVER, tags: ['metal'] }, fromProfile)).ok, false);
  });

  test('the colour scheme (for the toolbar icon) is accepted from our pages and from the profile tab, only as a boolean', async () => {
    schemes.length = 0;
    assert.deepEqual(await handle({ type: MSG.COLOR_SCHEME, dark: true }, fromProfile), { ok: true });
    assert.deepEqual(await handle({ type: MSG.COLOR_SCHEME, dark: 'yes' }, fromPage), { ok: true });
    assert.deepEqual(schemes, [true, false]);
    const stranger = { id: 'someone-else', url: 'https://bandcamp.com/x', tab: { id: 1 } };
    assert.deepEqual(await handle({ type: MSG.COLOR_SCHEME, dark: true }, stranger), { ok: false, error: 'sender not allowed' });
  });

  test('refuses requests from other extensions or from web pages', async () => {
    reset();
    for (const sender of [
      { id: 'someone-else', url: `${EXT_URL}x.html` },
      { id: EXT_ID, url: 'https://evil.example/', tab: { id: 1 } },
      { id: EXT_ID, url: 'https://bandcamp.com/page', tab: { id: 1 } },   // a content script may not give feedback
      undefined,
    ]) {
      const result = await handle({ type: MSG.FEEDBACK, id: '10', kind: 'like' }, sender);
      assert.equal(result.ok, false);
    }
    assert.equal(calls.length, 0);
  });

  test('running code in a Bandcamp tab is only allowed from the content script on bandcamp.com', async () => {
    reset();
    const message = { type: MSG.WISHLIST_OP, op: 'add', id: '1', bandId: '2' };
    assert.equal((await handle(message, fromPage)).ok, false, 'not from our own page');
    assert.equal((await handle(message, { id: EXT_ID, url: 'https://evil.example/', tab: { id: 1 } })).ok, false);
    assert.equal((await handle(message, { id: EXT_ID, url: 'https://bandcamp.com/me' })).ok, false, 'needs a tab');
    const result = await handle(message, fromProfile);
    assert.equal(result.ok, true);
    assert.equal(result.tabId, 7, 'runs in the tab that asked');
  });

  test('invalid messages are answered, never ignored', async () => {
    assert.deepEqual(await handle({ type: 'bogus' }, fromPage), { ok: false, error: 'invalid message' });
  });
});

describe('tags of a message', () => {
  test('keys with a sign (r&b, rock\'n\'roll) are kept: they can be searched like any other', () => {
    const tags = ['metal', 'r&b', "rock'n'roll", 'c+c'];
    assert.deepEqual(parseMessage({ type: MSG.REFRESH, mode: 'tags', tags }).tags, tags);
    assert.deepEqual(parseMessage({ type: MSG.MORE_DISCOVER, tags }).tags, tags);
  });

  test('anything else is dropped: spaces, markup, slashes, empty or very long keys, and no more than five', () => {
    const bad = ['bad tag', '<b>', 'a/b', '', 'x'.repeat(41), 7, null];
    assert.deepEqual(parseMessage({ type: MSG.MORE_DISCOVER, tags: [...bad, 'a', 'b', 'c', 'd', 'e', 'f'] }).tags, ['a', 'b', 'c', 'd', 'e']);
  });
});

describe('the text typed for a tag', () => {
  test('travels with the refresh, only for the tags of the message, as short lower case text', () => {
    const message = parseMessage({ type: MSG.REFRESH, mode: 'tags', tags: ['postpunk', 'metal'], labels: { postpunk: ' Post-Punk ', metal: 7, doom: 'doom', extra: 'x' } });
    assert.deepEqual(message.labels, { postpunk: 'post-punk' });
  });

  test('is cut to 40 characters and loses control characters', () => {
    const { labels } = parseMessage({ type: MSG.REFRESH, mode: 'tags', tags: ['a'], labels: { a: `x\u0000y${'z'.repeat(80)}` } });
    assert.equal(labels.a.length, 40);
    assert.ok(!/[\u0000-\u001f]/.test(labels.a));
  });

  test('is left out when there is none, or when it is not an object', () => {
    for (const labels of [undefined, null, [], 'x', {}, { other: 'x' }]) {
      assert.equal('labels' in parseMessage({ type: MSG.REFRESH, mode: 'tags', tags: ['metal'], labels }), false, JSON.stringify(labels));
    }
  });
});

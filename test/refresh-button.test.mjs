// "Refresh list" works once for each visit: after the click it stays off until the page is loaded again.
import { afterEach, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { session } from '../src/pages/recs/session.js';
import { refreshButtonHtml, syncRefreshButtons } from '../src/pages/recs/refresh-button.js';

const button = {};
beforeEach(() => { session.refreshed = false; globalThis.document = { querySelectorAll: () => [button] }; });
afterEach(() => { session.refreshed = false; });

test('it rests while a list is made, and comes back when it was not the one pressed', () => {
  syncRefreshButtons(true);
  assert.equal(button.disabled, true);
  syncRefreshButtons(false);
  assert.equal(button.disabled, false);
  assert.ok(!refreshButtonHtml().includes('disabled'));
});

test('once pressed it stays off when the search ends, and says how to bring it back', () => {
  session.refreshed = true;
  syncRefreshButtons(false);
  assert.equal(button.disabled, true);
  assert.match(button.title, /Reload the page/);
  assert.match(refreshButtonHtml(), / disabled>/);   // (the one at the end of the list, drawn later)
});

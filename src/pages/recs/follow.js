// Tells the Bandcamp page where the card that plays is, so it can bring its row into view. This page is as tall as its content and never scrolls:
// whether to move, and how far, is decided there (src/content/follow.js).
import { findCard } from './cards.js';
import { postToHost } from './host-bridge.js';

/** The place of a card from the top of this page, or null when it is not on the page (another list, the opening screen). */
function rowOf(id) {
  const card = id && findCard(id);
  if (!card) return null;
  const { top, bottom } = card.getBoundingClientRect();
  return bottom > top ? { top, bottom } : null;
}

/** Another card plays. `mode`: 'auto' (the song ended), 'go' (next, previous, a row of the queue) or 'play' (a card, the play button of the page); `prevId`: the album that played before. */
export function followCard(mode, id, prevId) {
  const row = mode && rowOf(id);
  if (row) postToHost({ dr: 'scroll', mode, row, prev: rowOf(prevId) });
}

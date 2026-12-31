// The line over the cards: how many songs the list has so far, and the order it is in. The order is the same for every list, and is kept for the next visits.
import { NEWEST, RELEVANCE } from '../../lib/list-places.js';
import { $ } from './dom.js';
import { SONGS_ICON } from './icons.js';
import { session } from './session.js';

const SORT_KEY = 'dr-sort';
const buttons = () => [...$('list-sort').querySelectorAll('[data-sort]')];

function paintSort() {
  for (const button of buttons()) {
    const chosen = button.dataset.sort === session.sort;
    button.classList.toggle('is-active', chosen);
    button.setAttribute('aria-pressed', String(chosen));
  }
}

/** `onSort` runs when the user picks the other order. */
export function initListBar(onSort) {
  try { if (localStorage.getItem(SORT_KEY) === NEWEST) session.sort = NEWEST; } catch { /* storage unavailable */ }
  $('list-count').insertAdjacentHTML('beforebegin', SONGS_ICON);
  paintSort();
  $('list-sort').addEventListener('click', (event) => {
    const button = event.target.closest('[data-sort]');
    if (!button || button.dataset.sort === session.sort) return;
    session.sort = button.dataset.sort === NEWEST ? NEWEST : RELEVANCE;
    try { localStorage.setItem(SORT_KEY, session.sort); } catch { /* storage unavailable */ }
    paintSort();
    onSort();
  });
}

/** `count`: the songs on the page (0 when there is no list). `loading`: the list is being made, and the line is the banner that says so (see status-line.js). */
export function renderListBar(count, loading) {
  const line = $('list-line');
  line.classList.toggle('is-loading', loading);
  line.classList.toggle('is-list', !loading && count > 0);
  line.querySelector('.dr-progress')?.classList.toggle('is-over', !loading);   // (its bar becomes the line of the row)
  if (count) $('list-count').textContent = `${count} song${count === 1 ? '' : 's'} found`;
}

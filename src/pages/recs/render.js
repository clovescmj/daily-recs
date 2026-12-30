// Draws the page from the stored state and the run status.
import { hiddenIn, isSearchView, listFor as listOf, searchLists, tagListKey } from '../../lib/state.js';
import { NEWEST, sortIds } from '../../lib/list-places.js';
import { postToHost } from './host-bridge.js';
import { renderListBar } from './list-bar.js';
import { cardHtml, paintDislike, paintSave, paintWish } from './cards.js';
import { $, esc } from './dom.js';
import { INFO_NOTE_ICON } from './icons.js';
import { emit, maintainRadio, markPlaying, noteArrivals, paintPlayAll } from './player.js';
import { fillMissingSongs } from './songs.js';
import { session } from './session.js';
import { isLoading, renderStatus } from './status-line.js';
import { renderHeading, renderViewSwitch } from './views.js';
import { flushWishlistQueue } from './wishlist-actions.js';

let renderedKey = '';   // signature of the album list currently in the grid
let renderedList = '';  // the list and the order it is of

const SKELETON_ROWS = 2;
const skeletonCard = (index) => `<div class="dr-skeleton" style="--dr-index:${index}" aria-hidden="true"><div class="dr-skeleton-cover"></div><div class="dr-skeleton-line is-wide"></div><div class="dr-skeleton-line"></div><div class="dr-skeleton-line is-short"></div></div>`;

/** As many placeholders as fill whole rows of the grid, whatever the width of the window (no half-empty last row). */
function skeletonCount() {
  const columns = getComputedStyle($('album-grid')).gridTemplateColumns.split(' ').filter(Boolean).length || 4;
  return columns * SKELETON_ROWS;
}

/** While the list is being built: placeholders where the albums will be, so the page does not jump when they arrive. */
function setSkeleton() {
  const count = skeletonCount();
  if (renderedKey === `skeleton:${count}`) return;
  $('album-grid').innerHTML = Array.from({ length: count }, (_, index) => skeletonCard(index)).join('');
  renderedKey = `skeleton:${count}`;
}
addEventListener('resize', () => { if (renderedKey.startsWith('skeleton')) setSkeleton(); }); // a narrower or wider window: whole rows again

/** `note`: a box with an icon instead of plain text. */
function setEmpty(message, { note = false } = {}) {
  $('album-grid').innerHTML = !message ? ''
    : note ? `<div class="dr-box status-box status-box--icon">${INFO_NOTE_ICON}<strong>${message}</strong></div>`
      : `<div class="dr-empty">${message}</div>`;
  renderedKey = '';
}

/** Today's list for a view ('tags' and 'artist' with what they were asked for), or null when it hasn't been built. */
function listFor(state, view, keys = [], { anyDay = false } = {}) {
  if (anyDay && state) return (isSearchView(view) ? searchLists(state, view)[tagListKey(keys)] : view === 'surprise' ? state.surprise : state.today) || null;
  return listOf(state, view, keys);
}

/** The list the page is on, or null while it is not there. */
// (after midnight the list on screen stays until the user asks for the new ones: nothing is taken away from under the music)
const currentList = (state) => {
  const anyDay = session.newDay;
  return listFor(state, session.view, session.tagKeys, { anyDay });
};

/** Albums of the current list that should be on the page: not hidden (unless hidden during this visit). */
function visibleAlbumIds(state, list, ids = list.ids) {
  return ids.filter((id) => state.pool[id] && (!hiddenIn(state, id, list) || session.dislikedThisVisit.has(id)));
}

/** The + of a card: the song of the card is in Liked Songs (an album without a known song: a song of it was added whole). */
const cardSaved = (album) => (album.song ? session.saved.has(`${album.id}:${album.song.i}`) : session.savedAlbums.has(album.id));

const newCard = (album) => { const holder = document.createElement('template'); holder.innerHTML = cardHtml(album, {}); return holder.content.firstElementChild; };

/** Where each card is, from the top of the page: id -> [top, bottom]. */
const cardPlaces = (grid) => new Map([...grid.querySelectorAll('.dr-card')].map((card) => { const { top, bottom } = card.getBoundingClientRect(); return [card.dataset.id, [top, bottom]]; }));

/** Cards came above others: Bandcamp's page, which is the one that scrolls, is told where each card was and is, so what the user is looking at stays in place. */
function keepInPlace(before, grid) {
  const after = cardPlaces(grid);
  const cards = [...before].filter(([id]) => after.has(id)).map(([id, [top, bottom]]) => [top, bottom, after.get(id)[0]]);
  if (cards.some(([top, , now]) => top !== now)) postToHost({ dr: 'moved', h: Math.ceil(document.body.getBoundingClientRect().height), cards });
}

/** Draws `ids` as cards in `grid`: the ones already there stay (they only change place), and their controls are synced. `known` is the signature last drawn. */
function paintCards(grid, ids, state, known) {
  // (the key says which cards know their song: they are drawn again when it arrives)
  const keyOf = (id) => { const { song } = state.pool[id]; return song === undefined || (song && song.url === undefined) ? id : `${id}s`; };
  const key = ids.map(keyOf).join(',');
  if (key !== known) {
    const wanted = new Set(ids.map(keyOf));
    const kept = new Map();
    for (const child of [...grid.children]) if (wanted.has(child.dataset.key)) kept.set(child.dataset.key, child); else child.remove();
    let place = grid.firstElementChild;
    for (const id of ids) {
      let card = kept.get(keyOf(id));
      if (card && card === place) { place = place.nextElementSibling; continue; }
      if (!card) { card = newCard(state.pool[id]); card.dataset.key = keyOf(id); }
      grid.insertBefore(card, place);
    }
  }
  const cards = new Map([...grid.children].map((card) => [card.dataset.id, card]));   // (one pass, not a search of the page for each album)
  for (const id of ids) {
    const card = cards.get(id);
    if (!card) continue;
    paintWish(card, session.wished.has(id));
    paintSave(card, cardSaved(state.pool[id]));
    paintDislike(card, session.dislikedThisVisit.has(id));
  }
  return key;
}

function renderGrid(state, status) {
  const list = currentList(state);
  const ids = list ? sortIds(state, visibleAlbumIds(state, list), session.sort) : [];
  session.hasList = Boolean(list) && list.ids.some((id) => !hiddenIn(state, id, list));
  session.wished = new Set(state ? state.wishlisted || [] : []);
  session.wishedSongs = new Map(Object.entries((state && state.wishlistedSongs) || {}));
  session.saved = new Set((state ? state.saved || [] : []).map((entry) => `${entry.id}:${entry.i}`)); // the Liked list: tracks
  session.savedAlbums = new Set((state ? state.saved || [] : []).filter((entry) => entry.all).map((entry) => entry.id));

  if (list) session.fresh = false;
  const loading = isLoading(status) && !session.landing;
  renderListBar(ids.length, loading);
  if (!list && loading) { setSkeleton(); return; } // a list was asked for: its placeholders, not a message
  if (!list) { setEmpty(status.error ? '' : 'Getting today\'s recommendations ready…'); return; }
  if (!ids.length) {
    if (list.artist && !list.ids.length) { setEmpty(`No related music found for ${esc(list.artist.name)}.`, { note: true }); markPlaying(); return; }
    setEmpty('Nothing new for now. Come back tomorrow.');
    return;
  }

  const grid = $('album-grid');
  const drawn = `${session.view}|${session.tagKeys.join('+')}|${session.sort}`;
  const before = session.sort === NEWEST && drawn === renderedList && renderedKey ? cardPlaces(grid) : null;
  const last = renderedKey;
  renderedKey = paintCards(grid, ids, state, renderedKey);
  renderedList = drawn;
  if (before && renderedKey !== last) keepInPlace(before, grid);
  markPlaying();
}

export function render(state, status) {
  session.state = state;
  session.status = status;
  renderViewSwitch(state);
  renderStatus(status);
  renderGrid(state, status);
  noteArrivals();
  renderHeading(state, { view: session.view, keys: session.tagKeys, artist: session.artist });
  paintPlayAll();
  emit(true);
  maintainRadio();
  fillMissingSongs();
  if (state && state.wishQueue && state.wishQueue.length) flushWishlistQueue();
}

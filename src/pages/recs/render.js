// Draws the page from the stored state and the run status.
import { hiddenIn, isKeptView, listFor as listOf } from '../../lib/state.js';
import { emptyCollectionCase, tagName } from '../../lib/taste-profile.js';
import { cardHtml, paintDislike, paintSave, paintWish } from './cards.js';
import { $, esc, formatNumber } from './dom.js';
import { COLLECTION_SECTION_ICON, DISCOVER_SECTION_ICON, INFO_NOTE_ICON } from './icons.js';
import { emit, maintainRadio, markPlaying, noteListOpened } from './player.js';
import { fillMissingSongs } from './songs.js';
import { session } from './session.js';
import { renderStatus } from './status-line.js';
import { renderHeading, renderViewSwitch } from './views.js';
import { flushWishlistQueue } from './wishlist-actions.js';

let renderedKey = '';   // signature of the album list currently in the grid
let discoverKey = '';   // ...and in the discover grid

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

/** `note`: the message is a note above the section that follows (a box with an icon), not the whole page of a list that came out empty. */
function setEmpty(message, { note = false, aside = '' } = {}) {
  $('album-grid').innerHTML = !message ? ''
    : note ? `<div class="dr-box status-box status-box--icon">${INFO_NOTE_ICON}<strong>${message}</strong>${aside ? `<span class="note-aside">${esc(aside)}</span>` : ''}</div>`
      : `<div class="dr-empty">${message}</div>`;
  renderedKey = '';
}

/**
 * The note of a genre list whose section of the collection came out empty (the discover section below it still shows). Two cases: the user has
 * albums of the tag but nothing new came out of them, or none of the albums read so far has it (then, while the scan goes on, how far it is).
 */
function collectionNote(state, list) {
  const keys = list.tags || [];
  const genres = esc(keys.map((key) => tagName(state, key)).join(' + '));
  const { hasAlbums, scanning, scanned, total } = emptyCollectionCase(state, keys);
  if (hasAlbums) return { message: `Nothing new for ${genres} in your collection yet` };
  return { message: `None of your albums has ${genres}${scanning ? ' yet' : ''}`, aside: scanning ? `${formatNumber(scanned)} of ${formatNumber(total)} scanned` : '' };
}

/** The list for a view ('best' or 'surprise' of today, or 'tags' and 'artist' with what they were asked for, of any day), or null when it hasn't been built. */
function listFor(state, view, keys = [], { anyDay = false } = {}) {
  if (anyDay && state && !isKeptView(view)) return (view === 'surprise' ? state.surprise : state.today) || null;
  return listOf(state, view, keys);
}

/** The list on screen. */
// (after midnight the list on screen stays until the user asks for the new ones: nothing is taken away from under the music)
const currentList = (state) => {
  const anyDay = session.newDay;
  return listFor(state, session.view, session.tagKeys, { anyDay }) || (session.view === 'best' || session.fresh ? null : listFor(state, 'best', [], { anyDay }));
};

/** Albums of the current list that should be on the page: not hidden (unless hidden during this visit). */
function visibleAlbumIds(state, list, ids = list.ids) {
  return ids.filter((id) => state.pool[id] && (!hiddenIn(state, id, list) || session.dislikedThisVisit.has(id)));
}

/** The + of a card: the song of the card is in Liked Songs (an album without a known song: a song of it was added whole). */
const cardSaved = (album) => (album.song ? session.saved.has(`${album.id}:${album.song.i}`) : session.savedAlbums.has(album.id));

/** Draws `ids` as cards in `grid`, rebuilding them only when the list changed (otherwise only the controls are synced). `known` is the signature last drawn. */
function paintCards(grid, ids, state, known) {
  // (the key says which cards know their song: they are drawn again when it arrives)
  const key = ids.map((id) => { const song = state.pool[id].song; return song === undefined || (song && song.url === undefined) ? id : `${id}s`; }).join(',');
  if (key !== known) {
    grid.innerHTML = ids.map((id) => cardHtml(state.pool[id], {
      wished: session.wished.has(id), saved: cardSaved(state.pool[id]), disliked: session.dislikedThisVisit.has(id),
    })).join('');
  } else {
    const cards = new Map([...grid.children].map((card) => [card.dataset.id, card]));   // (one pass, not a search of the page for each album)
    for (const id of ids) {
      const card = cards.get(id);
      if (!card) continue;
      paintWish(card, session.wished.has(id));
      paintSave(card, cardSaved(state.pool[id]));
      paintDislike(card, session.dislikedThisVisit.has(id));
    }
  }
  return key;
}

/** The section of albums from Bandcamp's discover page (genre lists that came out short, and artists with few related ones). It is not shown when the list has none to ask for. */
function renderDiscover(state, list) {
  const artist = list && list.artist;
  const wanted = Boolean(list && list.discover && (!artist || list.discover.length || list.discoverFailed));
  $('collection-title').hidden = !wanted || Boolean(artist);
  $('discover').hidden = !wanted;
  if (!wanted) { discoverKey = ''; $('discover-grid').innerHTML = ''; return; }
  const ids = visibleAlbumIds(state, list, list.discover);
  const title = artist ? 'More in this style' : 'From Bandcamp Discover';
  const styles = artist ? (list.styles || []).slice(0, MAX_NOTED_STYLES) : [];
  $('discover-title').textContent = title;
  $('discover-grid').setAttribute('aria-label', title);
  $('discover-note').hidden = !styles.length;
  $('discover-note').textContent = `Albums on Bandcamp tagged ${styles.join(', ')}`;
  if (!$('collection-icon').firstChild) { $('collection-icon').innerHTML = COLLECTION_SECTION_ICON; $('discover-icon').innerHTML = DISCOVER_SECTION_ICON; }
  $('discover-more').hidden = list.discoverDone === true || Boolean(list.discoverFailed) || !list.discover.length;   // (nothing more to load, or nothing to start from)
  if (!ids.length) {
    $('discover-grid').innerHTML = `<div class="dr-empty">${list.discoverFailed ? "Bandcamp Discover isn't available right now." : 'Nothing new on Bandcamp Discover for this genre.'}</div>`;
    discoverKey = '';
    return;
  }
  discoverKey = paintCards($('discover-grid'), ids, state, discoverKey);
}

const MAX_NOTED_STYLES = 3;   // pairs of tags the section of an artist names

function renderGrid(state, status) {
  const list = currentList(state);
  const ids = list ? visibleAlbumIds(state, list) : [];
  session.hasList = Boolean(list) && [...list.ids, ...(list.discover || [])].some((id) => !hiddenIn(state, id, list));
  session.wished = new Set(state ? state.wishlisted || [] : []);
  session.wishedSongs = new Map(Object.entries((state && state.wishlistedSongs) || {}));
  session.saved = new Set((state ? state.saved || [] : []).map((entry) => `${entry.id}:${entry.i}`)); // the Liked list: tracks
  session.savedAlbums = new Set((state ? state.saved || [] : []).filter((entry) => entry.all).map((entry) => entry.id));

  if (list) session.fresh = false;
  renderDiscover(state, list);
  if (!list && (status.running || session.pending) && !session.landing) { setSkeleton(); return; } // a list was asked for: its placeholders, not a message
  if (!list) { setEmpty(status.error ? '' : 'Getting today\'s recommendations ready…'); return; }
  if (!ids.length) {
    if (list.artist && !list.ids.length) { setEmpty(`No related artists found for ${esc(list.artist.name)}.`, { note: true }); markPlaying(); return; }
    // a genre list with a discover section: the section says what was not found, the other one still shows
    if (list.tags && list.discover) { const { message, aside } = collectionNote(state, list); setEmpty(message, { note: true, aside }); markPlaying(); }
    else setEmpty(list.tags || list.artist ? 'Nothing left in this list. Refresh it to look for more.' : 'Nothing new for now. Come back tomorrow.');
    return;
  }

  renderedKey = paintCards($('album-grid'), ids, state, renderedKey);
  markPlaying();
}

/** The heading follows the list on the page; before there is one, the list that was asked for. */
function paintHeading(state, status) {
  const list = currentList(state);
  const asked = session.pending || { view: session.view, keys: session.tagKeys, artist: session.artist };
  const shown = !list ? asked : list.tags ? { view: 'tags', keys: list.tags } : list.artist ? { view: 'artist', keys: [list.artist.id], artist: list.artist } : { view: list === state.surprise ? 'surprise' : 'best', keys: [] };
  renderHeading(state, shown, { canRefresh: Boolean(list && (list.tags || list.artist)), busy: Boolean(status.running || session.pending || session.refreshing) });
}

export function render(state, status) {
  session.state = state;
  renderViewSwitch(state, status);
  renderStatus(status);
  renderGrid(state, status);
  noteListOpened();
  paintHeading(state, status);
  $('play-all').hidden = !session.hasList;
  emit(true);
  maintainRadio();
  fillMissingSongs();
  if (state && state.wishQueue && state.wishQueue.length) flushWishlistQueue();
}

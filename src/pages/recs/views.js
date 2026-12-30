// The switch between the lists (Best matches, Surprise me, Artist, Tags), the pickers behind the last two, and the heading that says which list is on the page.
import { listTitle, titleTags } from '../../lib/list-places.js';
import { MSG } from '../../lib/messages.js';
import { artistsOfToday } from '../../lib/state.js';
import { createArtistPicker } from './artist-picker.js';
import { tell } from './data.js';
import { $, alignDropdown, esc } from './dom.js';
import { ARTIST_ICON, CHEVRON_DOWN_ICON, SPARKLES_ICON, TAGS_ICON, TARGET_ARROW_ICON } from './icons.js';
import { session } from './session.js';
import { clickedInside, createTagPicker, labelOf } from './tag-picker.js';

export const VIEW_HELP = {
  tags: 'Albums in the genres you choose. New every day.',
  artist: 'Albums by artists related to the one you choose. New every day.',
  best: 'Albums that fans of your collection also own. New every day.',
  surprise: 'Less obvious albums, still in your genres. New every day.',
};

/** What the title of a list is made of: the names of its genres, or of its artist. `shown`: { view, keys, artist }. */
export const titleLabels = (state, { view, keys = [], artist }) => (view === 'artist' ? [artist && artist.name] : keys.map((key) => labelOf(state, key)));

/** The heading of the page: what the list on it is, with the artist or the tags in bold. `shown`: { view, keys, artist }. */
export function renderHeading(state, shown) {
  const labels = titleLabels(state, shown);
  const bold = (text) => `<strong>${esc(text)}</strong>`;
  const title = $('page-title');
  title.innerHTML = shown.view === 'artist' ? `Artists related to ${bold(labels[0])}`
    : shown.view === 'tags' ? `Tags: ${titleTags(labels).map(bold).join(' + ')}` : listTitle({ view: shown.view });
  $('album-grid').setAttribute('aria-label', title.textContent);
}

// This page lives in an iframe as tall as its content: while the menu is open the page is kept tall enough to show all of it.
const MENU_ROOM_PX = 540;
let picker = null;
let artists = null;

function tagsButtonText(state) {
  const { view, tagKeys: keys } = session;
  if (view !== 'tags') return 'Tags';
  const labels = keys.map((key) => labelOf(state, key));
  return labels.length > 2 ? `${labels.slice(0, 2).join(', ')} +${labels.length - 2}` : labels.join(', ');
}

function artistButtonText() {
  const { view, artist } = session;
  return view === 'artist' && artist ? artist.name : 'Artist';
}

/** Draws the four buttons and which one is active. They work while a list is being built too: the user can go back, or to another one. */
export function renderViewSwitch(state) {
  const chosen = session.view;
  const button = (id, view, icon, text, extra = '') => {
    const el = $(id);
    const html = `${icon}<span>${esc(text)}</span>${extra}`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    el.setAttribute('aria-pressed', String(chosen === view));
    el.title = VIEW_HELP[view];
  };
  button('view-best', 'best', TARGET_ARROW_ICON, 'Best matches');
  button('view-surprise', 'surprise', SPARKLES_ICON, 'Surprise me');
  button('view-artist', 'artist', ARTIST_ICON, artistButtonText(), CHEVRON_DOWN_ICON);
  button('view-tags', 'tags', TAGS_ICON, tagsButtonText(state), CHEVRON_DOWN_ICON);
  markButton();
}

const MENUS = { 'view-tags': 'tags-menu', 'view-artist': 'artist-menu' };   // button -> its menu

/** The dark button: the one whose menu is open, as on the opening screen, or else the one of the list on the page. */
function markButton() {
  const open = Object.keys(MENUS).find((button) => !$(MENUS[button]).hidden);
  for (const view of ['best', 'surprise', 'artist', 'tags']) $(`view-${view}`).classList.toggle('is-active', `view-${view}` === (open || `view-${session.view}`));
}

function closeMenus() {
  document.body.style.minHeight = '';
  for (const [button, menu] of Object.entries(MENUS)) {
    $(menu).hidden = true;
    $(button).setAttribute('aria-expanded', 'false');
  }
  markButton();
}

/** The button was pressed: its menu opens (the other one closes), or closes when it was open. */
function toggleMenu(button) {
  const menu = $(MENUS[button]);
  const opens = menu.hidden;
  closeMenus();
  if (!opens) return;
  if (button === 'view-tags') picker.setSelected(session.view === 'tags' ? session.tagKeys : []); else artists.clear();
  document.body.style.minHeight = `${MENU_ROOM_PX}px`;
  menu.hidden = false;
  alignDropdown(menu);
  $(button).setAttribute('aria-expanded', 'true');
  markButton();
  (button === 'view-tags' ? picker : artists).focus();
}

/** The button of the news: opens the search for an artist, on the opening screen or on the list. */
export function openArtistSearch() {
  const [button, menu] = session.landing ? ['landing-artist-option', 'landing-artist'] : ['view-artist', 'artist-menu'];
  if ($(menu).hidden) $(button).click();
}

/** The artists that have a list of today, but not the one on the page. */
const otherArtists = () => artistsOfToday(session.state).filter(({ id }) => session.view !== 'artist' || id !== session.tagKeys[0]);

/** Wires the switch. `onChoose(view, keys, artist)` is called when the user picks a list. */
export function initViewSwitch(onChoose) {
  const choose = (...choice) => { onChoose(...choice); closeMenus(); };   // (in this order: the button of the old list is not marked again in between)
  picker = createTagPicker($('tags-menu'), { withButton: true, onGo: (keys) => choose('tags', keys) });
  artists = createArtistPicker($('artist-menu'), (artist) => choose('artist', [artist.id], artist),
    { recent: otherArtists, onDetails: (artist) => tell({ type: MSG.REFRESH, mode: 'artist', artist }) });   // (their list exists: it only keeps the details)
  $('view-best').addEventListener('click', () => choose('best'));
  $('view-surprise').addEventListener('click', () => choose('surprise'));
  for (const button of Object.keys(MENUS)) $(button).addEventListener('click', () => toggleMenu(button));
  document.addEventListener('click', (event) => { if (!clickedInside(event, '.list-picker')) closeMenus(); });
  document.addEventListener('keydown', (event) => {
    const open = event.key === 'Escape' && Object.keys(MENUS).find((button) => !$(MENUS[button]).hidden);
    if (open) { closeMenus(); $(open).focus(); }
  });
}

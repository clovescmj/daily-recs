// The switch between the lists (Best matches, Surprise me, Artist, Tags), the pickers behind the last two, and the heading that says which list is on the page.
import { listName, listTitle, titleTags } from '../../lib/list-places.js';
import { MSG } from '../../lib/messages.js';
import { isMaking } from '../../lib/pending.js';
import { artistsOfToday, isSearchView, listFor } from '../../lib/state.js';
import { createArtistPicker } from './artist-picker.js';
import { tell } from './data.js';
import { $, alignDropdown, esc } from './dom.js';
import { ARTIST_ICON, CHEVRON_DOWN_ICON, SPARKLES_ICON, SPINNER, TAGS_ICON, TARGET_ARROW_ICON, WAVE, WAVE_STILL } from './icons.js';
import { session } from './session.js';
import { clickedInside, createTagPicker, labelOf } from './tag-picker.js';

export const VIEW_HELP = {
  tags: 'Albums in the genres you choose. New every day.',
  artist: 'Music related to an artist or a label you choose. New every day.',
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
  title.innerHTML = shown.view === 'artist' ? `Music related to ${bold(labels[0])}`
    : shown.view === 'tags' ? `Tags: ${titleTags(labels).map(bold).join(' + ')}` : listTitle({ view: shown.view });
  $('album-grid').setAttribute('aria-label', title.textContent);
}

// This page lives in an iframe as tall as its content: while the menu is open the page is kept tall enough to show all of it.
const MENU_ROOM_PX = 540;
let picker = null;
let artists = null;

/** What Artist or Tags is asked for: the keys of the list on the page, or of the last one asked for today. */
const keysOf = (view) => (view === session.view ? session.tagKeys : view === 'tags' ? session.last.tags : view === 'artist' && session.last.artist ? [session.last.artist.id] : []);

function tagsButtonText(state) {
  const labels = keysOf('tags').map((key) => labelOf(state, key));
  if (!labels.length) return 'Tags';
  return labels.length > 2 ? `${labels.slice(0, 2).join(', ')} +${labels.length - 2}` : labels.join(', ');
}

function artistButtonText() {
  const artist = session.view === 'artist' ? session.artist : session.last.artist;
  return artist ? artist.name : 'Artists & labels';
}

/** What the list of a button is doing: 'playing', 'paused', 'loading' (it is being made, on the page or not) or ''. */
function stateOf(state, view) {
  const keys = keysOf(view);
  if (isSearchView(view) && !keys.length) return '';
  const { name, on } = session.sounding;
  if (name && name === listName({ view, tagKeys: keys, day: session.loadedDay })) return on ? 'playing' : 'paused';
  return isMaking(session.status, { view, keys }, state && listFor(state, view, keys) ? [] : [...session.making]) ? 'loading' : '';
}

const STATE_ICON = { playing: WAVE, paused: WAVE_STILL, loading: SPINNER };
const STATE_HELP = { playing: 'Playing from this list', paused: 'Paused on this list', loading: 'Making this list…' };

/** The tooltip of a button: what its list is doing, or what a click does. */
function helpOf(view, doing) {
  if (doing) return STATE_HELP[doing];
  if (!isSearchView(view) || !keysOf(view).length) return VIEW_HELP[view];
  return session.view !== view ? 'Go to this list' : view === 'artist' ? 'Choose another artist or label' : 'Choose other tags';
}

/** True when a click on Artist or Tags goes back to its list, and not to its menu: the page is on another one. */
const goesBack = (view) => session.view !== view && keysOf(view).length > 0;

/** Makes a label as wide as whole pixels: the buttons end at the right edge, so a text of 73.8px leaves every icon before it between two pixels, and blurred. */
function wholePixels(label) {
  if (label.style.width) return;
  const { width } = label.getBoundingClientRect();
  if (width) label.style.width = `${Math.ceil(width)}px`;   // (0 while the header is hidden: it is measured the next time)
}

/** Draws the four buttons, which one is active, and which one plays or is being made. They work while a list is being built too: the user can go back, or to another one. */
export function renderViewSwitch(state) {
  const button = (view, icon, text, extra = '') => {
    const el = $(`view-${view}`);
    const doing = stateOf(state, view);
    const html = `${STATE_ICON[doing] || icon}<span>${esc(text)}</span>${extra}`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    wholePixels(el.querySelector('span:not(.dr-wave)'));
    el.classList.toggle('is-loading', doing === 'loading');
    el.setAttribute('aria-pressed', String(session.view === view));
    el.title = helpOf(view, doing);
    if (isSearchView(view)) { if (goesBack(view)) el.removeAttribute('aria-haspopup'); else el.setAttribute('aria-haspopup', 'true'); }
  };
  button('best', TARGET_ARROW_ICON, 'Best matches');
  button('surprise', SPARKLES_ICON, 'Surprise me');
  button('artist', ARTIST_ICON, artistButtonText(), CHEVRON_DOWN_ICON);
  button('tags', TAGS_ICON, tagsButtonText(state), CHEVRON_DOWN_ICON);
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

let tagsOpenedFor = null;   // the list the ticks of the Tags menu were made on
/** The menu starts from the tags of the list on the page. Ticks made and not searched for yet are still there when it opens again on the same list. */
function openTags() {
  const keys = session.view === 'tags' ? session.tagKeys : [];
  const name = keys.join('+');
  if (tagsOpenedFor === name && picker.getSelected().length) picker.open(); else picker.setSelected(keys);
  tagsOpenedFor = name;
}

/** The button was pressed: its menu opens (the other one closes), or closes when it was open. */
function toggleMenu(button) {
  const menu = $(MENUS[button]);
  const opens = menu.hidden;
  closeMenus();
  if (!opens) return;
  if (button === 'view-tags') openTags(); else artists.clear();
  document.body.style.minHeight = `${MENU_ROOM_PX}px`;
  menu.hidden = false;
  alignDropdown(menu);
  $(button).setAttribute('aria-expanded', 'true');
  markButton();
  (button === 'view-tags' ? picker : artists).focus();
}

/** The button of the news: opens the search for an artist, on the opening screen or on the list. */
export function openArtistSearch() {
  if (session.landing) { if ($('landing-artist').hidden) $('landing-artist-option').click(); } else if ($('artist-menu').hidden) toggleMenu('view-artist');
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
  const press = (view, back) => { if (goesBack(view) && $(MENUS[`view-${view}`]).hidden) back(); else toggleMenu(`view-${view}`); };
  $('view-artist').addEventListener('click', () => press('artist', () => choose('artist', keysOf('artist'), session.last.artist)));
  $('view-tags').addEventListener('click', () => press('tags', () => choose('tags', session.last.tags)));
  document.addEventListener('click', (event) => { if (!clickedInside(event, '.list-picker')) closeMenus(); });
  document.addEventListener('keydown', (event) => {
    const open = event.key === 'Escape' && Object.keys(MENUS).find((button) => !$(MENUS[button]).hidden);
    if (open) { closeMenus(); $(open).focus(); }
  });
}

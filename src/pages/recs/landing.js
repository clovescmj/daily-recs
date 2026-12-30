// The opening screen, shown the first time the user opens the tab each day: "What do you want to hear today?".
import { createArtistPicker } from './artist-picker.js';
import { $, alignDropdown, esc } from './dom.js';
import { ARTIST_ICON, CHEVRON_DOWN_ICON, SPARKLES_ICON, TAGS_ICON, TARGET_ARROW_ICON } from './icons.js';
import { session } from './session.js';
import { clickedInside, createTagPicker, labelOf } from './tag-picker.js';
import { VIEW_HELP } from './views.js';

const OPTIONS = [
  { id: 'landing-best-option', view: 'best', icon: TARGET_ARROW_ICON, text: 'Best matches' },
  { id: 'landing-surprise-option', view: 'surprise', icon: SPARKLES_ICON, text: 'Surprise me' },
  { id: 'landing-artist-option', view: 'artist', icon: ARTIST_ICON, text: 'Artists & labels' },
  { id: 'landing-tags-option', view: 'tags', icon: TAGS_ICON, text: 'Tags' },
];
const MENUS = { tags: 'landing-tags', artist: 'landing-artist' };   // the options with a drop-down

// The pop-ups of "Artists & labels" and "Tags" work like the ones on the list: the button opens a drop-down with the genres, or with the search. An artist picked here is only chosen: "Start digging" asks for the list.
// The page is an iframe as tall as its content, so the opening screen is always tall enough for the menus: the one of the genres is measured (and
// kept up to date as genres are found), so there is no more room than the list needs, and opening the menu doesn't change the height
// and doesn't push Bandcamp's footer down.
let choice = null; // nothing is chosen until the user picks one
let picker = null;
let artists = null;
let artist = null;   // the artist that was picked, { id, name, url }

const tagsButtonText = () => {
  const keys = picker.getSelected();
  if (!keys.length) return 'Tags';
  const labels = keys.map((key) => labelOf(session.state, key));
  return labels.length > 2 ? `${labels.slice(0, 2).join(', ')} +${labels.length - 2}` : labels.join(', ');
};

function setOptionHtml(option) {
  const el = $(option.id);
  const text = option.view === 'tags' ? tagsButtonText() : option.view === 'artist' && artist ? artist.name : option.text;
  const html = `${option.icon}<span>${esc(text)}</span>${MENUS[option.view] ? CHEVRON_DOWN_ICON : ''}`;
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

const ROOM_BELOW_MENU_PX = 40;
const ARTIST_MENU_PX = 390;   // the field and the rows of artists that show without scrolling (.artist-results)

/** Reserves just the height the menus need: the one of the genres is shown out of sight for a moment to measure it. */
function reserveMenuRoom() {
  const menu = $('landing-tags');
  const wasHidden = menu.hidden;
  if (wasHidden) { picker.render(); menu.style.transition = 'none'; menu.hidden = false; menu.style.visibility = 'hidden'; } // (no fade while measuring)
  const { top, bottom: end } = menu.getBoundingClientRect();
  const bottom = Math.max(end, top + ARTIST_MENU_PX) - $('landing').getBoundingClientRect().top;
  if (wasHidden) { menu.hidden = true; menu.style.visibility = ''; requestAnimationFrame(() => { menu.style.transition = ''; }); }
  if (bottom > 0) $('landing').style.minHeight = `${Math.ceil(bottom + ROOM_BELOW_MENU_PX)}px`;
}

function closeMenus() {
  for (const [view, menu] of Object.entries(MENUS)) {
    $(menu).hidden = true;
    $(`landing-${view}-option`).setAttribute('aria-expanded', 'false');
  }
}

/** The button of `view` was pressed: its menu opens (the other one closes), or closes when it was open. */
function toggleMenu(view) {
  const menu = $(MENUS[view]);
  const opens = menu.hidden;
  closeMenus();
  if (!opens) return;
  if (view === 'tags') picker.open(); else artists.clear();
  menu.hidden = false;
  alignDropdown(menu);
  $(`landing-${view}-option`).setAttribute('aria-expanded', 'true');
  (view === 'tags' ? picker : artists).focus();
}

function renderChoice() {
  for (const option of OPTIONS) {
    const el = $(option.id);
    setOptionHtml(option);
    el.classList.toggle('is-active', option.view === choice);
    el.setAttribute('aria-pressed', String(option.view === choice));
  }
  $('landing-go').disabled = !choice || (choice === 'tags' && !picker.getSelected().length) || (choice === 'artist' && !artist);
  $('landing-hint').textContent = choice ? VIEW_HELP[choice] : ''; // what the chosen list is, under the buttons
}

/** `onStart(view, keys, artist)` runs when the user presses "Start digging". */
export function initLanding(onStart) {
  picker = createTagPicker($('landing-tags'), { onChange: () => { renderChoice(); } });
  artists = createArtistPicker($('landing-artist'), (picked) => { artist = picked; choice = 'artist'; closeMenus(); renderChoice(); $('landing-go').focus({ preventScroll: true }); });
  for (const option of OPTIONS) {
    const el = $(option.id);
    el.title = VIEW_HELP[option.view];
    el.addEventListener('click', () => {
      choice = option.view;
      if (MENUS[choice]) toggleMenu(choice); else closeMenus();
      renderChoice();
    });
  }
  $('landing-go').addEventListener('click', () => {
    if (!choice) return;
    closeMenus();
    if (choice === 'artist') onStart(choice, [artist.id], artist); else onStart(choice, choice === 'tags' ? picker.getSelected() : []);
  });
  document.addEventListener('click', (event) => { if (session.landing && !clickedInside(event, '#landing .list-picker')) closeMenus(); });
  document.addEventListener('keydown', (event) => {
    const open = event.key === 'Escape' && session.landing && Object.keys(MENUS).find((view) => !$(MENUS[view]).hidden);
    if (open) { closeMenus(); $(`landing-${open}-option`).focus(); }
  });
  renderChoice();
}

const FADE_MS = 300; // = --dr-dur-base

/**
 * "Start digging": the opening screen fades out, then the list (its header, the progress and the placeholders) fades in.
 * Resolves when the opening screen is gone; with "reduce motion" on, at once.
 */
export async function leaveLanding() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    $('landing').classList.add('is-leaving');
    await new Promise((resolve) => setTimeout(resolve, FADE_MS));
  }
  setLandingVisible(false);
  if (reduced) return;
  document.body.classList.add('is-revealing');
  setTimeout(() => document.body.classList.remove('is-revealing'), FADE_MS + 50);
}

/** Shows or hides the opening screen (and, with it, the list and its header). */
export function setLandingVisible(visible) {
  session.landing = visible;
  $('landing').classList.remove('is-leaving');
  $('landing').hidden = !visible;
  document.body.classList.toggle('is-landing', visible);
  if (visible) { renderChoice(); reserveMenuRoom(); } else closeMenus();
}

/** Keeps the genre list on the opening screen current while it is open. */
export const refreshLanding = () => {
  if (!session.landing) return;
  if (!$('landing-tags').hidden) picker.render(); else if ($('landing-artist').hidden) reserveMenuRoom(); // genres found in the meantime: the room follows
};

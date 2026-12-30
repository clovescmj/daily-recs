// The switch between the lists (Best matches, Surprise me, Tags), the genre picker behind "Tags", and the heading that says which list is on the page.
import { listTitle } from '../../lib/list-places.js';
import { $, alignDropdown, esc } from './dom.js';
import { CHEVRON_DOWN_ICON, SPARKLES_ICON, TAGS_ICON, TARGET_ARROW_ICON } from './icons.js';
import { syncRefreshButtons } from './refresh-button.js';
import { session } from './session.js';
import { clickedInside, createTagPicker, labelOf } from './tag-picker.js';

export const VIEW_HELP = {
  tags: 'Albums in the genres you choose.',
  best: 'Picked every day from what fans of your albums also own.',
  surprise: 'A step away from what you own, still in your genres.',
};
const TODAYS_TITLE = "Today's recommendations for you";

/** The heading of the page: what the list on it is, and "Refresh list" for a Tags list. `shown`: { view, keys }. */
export function renderHeading(state, shown, { canRefresh, busy }) {
  const isTags = shown.view === 'tags';
  const title = isTags ? listTitle({ view: 'tags', labels: shown.keys.map((key) => labelOf(state, key)) }) : TODAYS_TITLE;
  $('page-title').textContent = title;
  $('page-subtitle').textContent = isTags ? 'Albums in the genres you chose.' : VIEW_HELP[shown.view];
  $('album-grid').setAttribute('aria-label', title);
  $('refresh-list').hidden = !canRefresh;
  syncRefreshButtons(busy);
}

// This page lives in an iframe as tall as its content: while the menu is open the page is kept tall enough to show all of it.
const MENU_ROOM_PX = 540;
let picker = null;

/** What the toggle shows as chosen: the list being built (if the user just asked for one), otherwise the list on screen. */
const shownChoice = () => (session.pending ? { view: session.pending.view, keys: session.pending.keys } : { view: session.view, keys: session.tagKeys });

function tagsButtonText(state) {
  const { view, keys } = shownChoice();
  if (view !== 'tags') return 'Tags';
  const labels = keys.map((key) => labelOf(state, key));
  return labels.length > 2 ? `${labels.slice(0, 2).join(', ')} +${labels.length - 2}` : labels.join(', ');
}

/** Draws the three buttons: which one is active, and that they rest while a list is being built. */
export function renderViewSwitch(state, status) {
  const busy = Boolean(status.running);
  const chosen = shownChoice().view;
  const button = (id, view, icon, text, extra = '') => {
    const el = $(id);
    const html = `${icon}<span>${esc(text)}</span>${extra}`;
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
    el.classList.toggle('is-active', chosen === view);
    el.setAttribute('aria-pressed', String(chosen === view));
    el.title = VIEW_HELP[view];
    el.disabled = busy;
  };
  button('view-best', 'best', TARGET_ARROW_ICON, 'Best matches');
  button('view-surprise', 'surprise', SPARKLES_ICON, 'Surprise me');
  button('view-tags', 'tags', TAGS_ICON, tagsButtonText(state), CHEVRON_DOWN_ICON);
  if (busy) closeTagsMenu();
}

function closeTagsMenu() {
  document.body.style.minHeight = '';
  $('tags-menu').hidden = true;
  $('view-tags').setAttribute('aria-expanded', 'false');
}

function openTagsMenu() {
  picker.setSelected(session.view === 'tags' ? session.tagKeys : []);
  document.body.style.minHeight = `${MENU_ROOM_PX}px`;
  $('tags-menu').hidden = false;
  alignDropdown($('tags-menu'));
  $('view-tags').setAttribute('aria-expanded', 'true');
  picker.focus();
}

/** Wires the switch. `onChoose(view, keys)` is called when the user picks a list. */
export function initViewSwitch(onChoose) {
  picker = createTagPicker($('tags-menu'), { withButton: true, onGo: (keys) => { closeTagsMenu(); onChoose('tags', keys); } });
  $('view-best').addEventListener('click', () => { closeTagsMenu(); onChoose('best'); });
  $('view-surprise').addEventListener('click', () => { closeTagsMenu(); onChoose('surprise'); });
  $('view-tags').addEventListener('click', () => { if ($('tags-menu').hidden) openTagsMenu(); else closeTagsMenu(); });
  document.addEventListener('click', (event) => { if (!clickedInside(event, '.tags-picker')) closeTagsMenu(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !$('tags-menu').hidden) { closeTagsMenu(); $('view-tags').focus(); } });
}

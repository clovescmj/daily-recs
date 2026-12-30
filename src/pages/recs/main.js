// Entry point of the recommendations page. Everything is wired here, in a fixed order.
import { reportBugUrl, supportUrl } from '../../lib/config.js';
import { MSG } from '../../lib/messages.js';
import { runCommand } from './commands.js';
import { askedFor, loadState, loadStatus, pickedToday, savePicked, send, tell, watchStorage } from './data.js';
import { listenToHost, postToHost } from './host-bridge.js';
import { chooseAlbum, initPlayer, toggleList } from './player.js';
import { replaceBrokenCovers } from './cards.js';
import { STYLE_COUNT, lacksStyle } from '../../lib/artist-list.js';
import { needsDiscover } from '../../lib/recommender.js';
import { knowsMore, listFor } from '../../lib/state.js';
import { render } from './render.js';
import { session } from './session.js';
import { initLanding, leaveLanding, refreshLanding, setLandingVisible } from './landing.js';
import { initNewDay, startDay } from './new-day.js';
import { typedLabels } from './tag-picker.js';
import { showNewsIfNew } from './notices.js';
import { noteUse } from './review.js';
import { isAbout, pendingOutcome } from '../../lib/pending.js';
import { $ } from './dom.js';
import { toast } from './toast.js';
import { initViewSwitch, renderViewSwitch } from './views.js';
import { dislikeAlbum, saveAlbumSong, setWish, undoDislike } from './wishlist-actions.js';

/** The list that was asked for is there, or its run ended without one (an error, or no album of that genre: the status box says why). */
function resolvePending(state, status) {
  const pending = session.pending;
  if (!pending) return;
  const outcome = pendingOutcome(pending, { hasList: Boolean(listFor(state, pending.view, pending.keys)), running: Boolean(status.running) && isAbout(status, pending) });
  if (outcome === 'running') pending.sawRunning = true;
  if (outcome === 'ready' || outcome === 'ended') session.pending = null;
  else if (pending.refused && !status.running && status.error !== 'rate_limited') askFor(pending);
}

/** `progressOnly`: only the progress of a run moved (several times a second): the state, which is large, is not read again. The end of a run always reads it. */
async function refreshView({ progressOnly = false } = {}) {
  let status = (await loadStatus()) || {};
  let state = session.state;
  if (!progressOnly || !status.running || !state) { state = await loadState(); status = (await loadStatus()) || {}; }
  resolvePending(state, status);
  render(state, status);
  refreshLanding();
}

/** The message that asks for a list. */
const refreshMessage = ({ view, keys, artist }) => ({ type: MSG.REFRESH, mode: view, ...askedFor({ keys, artist }), labels: typedLabels(keys) });

/** Asks for a pending list. The answer comes when its run is over. */
async function askFor(pending) {
  pending.refused = false;
  session.making.add(pending);
  renderViewSwitch(session.state);
  let reply;
  try { reply = await tell(refreshMessage(pending)); } finally { session.making.delete(pending); renderViewSwitch(session.state); }
  if (session.pending !== pending || !reply || !reply.ok) return;
  if (((await loadStatus()) || {}).error === 'rate_limited') pending.refused = true;   // (nothing was built: it is asked for again when Bandcamp answers)
  else pending.sawRunning = true;
  await refreshView();
}

/** The page goes to a list at once. Until it is known to exist it is pending. */
function goTo(view, keys, artist) {
  if (view === 'artist') session.last.artist = artist; else if (view === 'tags') session.last.tags = keys;
  Object.assign(session, { view, tagKeys: keys, artist, pending: { view, keys, artist, sawRunning: false, refused: false } });
  return session.pending;
}

/** The user picked a list: the page goes to it at once, and it is asked for when today's does not exist yet. The one that was being built, if any, goes on by itself. */
async function chooseView(view, keys = [], artist = null) {
  startDay();
  const pending = goTo(view, keys, artist);
  if (session.state && listFor(session.state, view, keys)) session.pending = null;   // (one that is ready shows without passing by the loading)
  if (session.state) render(session.state, (await loadStatus()) || {});
  const state = await loadState();
  if (session.view !== view || session.tagKeys !== keys) return;   // (another list was picked meanwhile)
  const list = listFor(state, view, keys);
  await savePicked(view, keys, artist, session.last);   // reopening the tab today brings this list back
  if (list) {
    session.pending = null;
    await refreshView();
    if (view === 'tags' && needsDiscover(list)) await tell(refreshMessage({ view, keys })); // adds the discovery section the list lacks
    if (artist && knowsMore(artist, list)) await tell(refreshMessage({ view, keys, artist })); // their photo and details, for the menu
    if (artist && lacksStyle(list)) await tell({ type: MSG.EXTEND_LIST, view, artist, count: STYLE_COUNT }); // the same for "More in this style"
    return;
  }
  session.pending = pending;
  await askFor(pending);
}

/** "Start digging" on the opening screen: remember the choice for today and show the list. */
async function startFromLanding(view, keys, artist = null) {
  goTo(view, keys, artist);
  await leaveLanding();
  await refreshView();   // a run that is already going on now shows its progress
  await chooseView(view, keys, artist);
}

function onGridClick(event) {
  const card = event.target.closest('.dr-card');
  if (!card) return;
  const { id } = card.dataset;
  if (event.target.closest('[data-play]')) {
    chooseAlbum(id);
  } else if (event.target.closest('[data-wish]')) {
    event.preventDefault();
    setWish(id, !session.wished.has(id));
  } else if (event.target.closest('[data-save]')) {
    event.preventDefault();
    saveAlbumSong(id);
  } else if (event.target.closest('[data-dislike]')) {
    event.preventDefault();
    if (session.dislikedThisVisit.has(id)) undoDislike(id); else dislikeAlbum(id);
  }
}

/** "Load more albums" under the discovery section: asks for the next batch, and the cards arrive through the storage change. */
async function loadMoreDiscover() {
  const button = $('discover-more');
  if (button.disabled) return;
  button.disabled = true;
  button.textContent = 'Loading…';
  try {
    const reply = await send({ type: MSG.MORE_DISCOVER, ...askedFor({ keys: session.tagKeys, artist: session.artist }) });
    if (!reply || !reply.ok || !(reply.ids || []).length) toast('No more albums found for now.');
  } catch {
    toast("Couldn't load more albums. Try again.");
  } finally {
    button.disabled = false;
    button.textContent = 'Load more albums';
  }
}

/** This page only works inside the Bandcamp profile (the player bar and wishlist live there): if it was opened on its own, go there. */
async function leaveToProfile() {
  document.body.textContent = 'Opening your Bandcamp profile…';
  await tell({ type: MSG.OPEN_MAIN });
  chrome.tabs.getCurrent((tab) => { if (tab) chrome.tabs.remove(tab.id); });
}

async function init() {
  if (window.parent === window) { leaveToProfile(); return; }
  document.title = 'Daily Recs';
  setTimeout(() => document.documentElement.classList.remove('is-booting'), 3000); // never stays blank, whatever happens below
  $('version').textContent = chrome.runtime.getManifest().version;
  $('feedback-link').href = supportUrl(chrome.runtime.id);
  $('bug-link').href = reportBugUrl(chrome.runtime.getManifest().version, navigator.userAgent);

  initViewSwitch(chooseView);
  initLanding(startFromLanding);
  initNewDay(chooseView);
  $('play-all').addEventListener('click', () => toggleList());
  $('album-grid').addEventListener('click', onGridClick);
  $('discover-grid').addEventListener('click', onGridClick);
  $('discover-more').addEventListener('click', loadMoreDiscover);

  replaceBrokenCovers();
  initPlayer();
  listenToHost(runCommand);
  showNewsIfNew();
  noteUse();

  const picked = await pickedToday();
  if (picked) { session.view = picked.view; session.tagKeys = picked.tags; session.artist = picked.artist; session.last = picked.last; } // the first drawing is already the list of today's choice
  setLandingVisible(!picked);   // once a day: the first time the tab is opened. Nothing is loaded until the user presses the button
  watchStorage(refreshView);
  await refreshView();
  document.documentElement.classList.remove('is-booting');
  if (picked) await chooseView(picked.view, picked.tags, picked.artist);   // already chose today: show that list (build it if it's missing)
}

/**
 * The extension was reloaded or updated while this page was open: every call to the extension now fails with "Extension context
 * invalidated". The page stays as it is (the song that plays keeps playing, nothing is taken from the screen) and a notice at the bottom
 * right says that a reload is needed, with a button for it. Nothing here may call chrome.*, which is what no longer works.
 */
let contextLost = false;
function handleLostContext() {
  if (contextLost) return;
  contextLost = true;
  postToHost({ dr: 'notice', kind: 'reload', title: 'Daily Recs was updated', items: ['Reload this page to keep using it.'] });
}
const isLostContext = (reason) => /Extension context invalidated/i.test(String((reason && reason.message) || reason || ''));
addEventListener('unhandledrejection', (event) => { if (isLostContext(event.reason)) { event.preventDefault(); handleLostContext(); } });
addEventListener('error', (event) => { if (isLostContext(event.error || event.message)) { event.preventDefault(); handleLostContext(); } });

init();

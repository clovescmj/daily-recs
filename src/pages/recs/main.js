// Entry point of the recommendations page. Everything is wired here, in a fixed order.
import { reportBugUrl, supportUrl } from '../../lib/config.js';
import { MSG } from '../../lib/messages.js';
import { runCommand } from './commands.js';
import { askedFor, loadState, loadStatus, pickedToday, savePicked, send, tell, watchStorage } from './data.js';
import { listenToHost, postToHost } from './host-bridge.js';
import { chooseAlbum, initPlayer, keepPlayingList, togglePlay } from './player.js';
import { replaceBrokenCovers } from './cards.js';
import { needsLook } from '../../lib/artist-list.js';
import { needsDiscover } from '../../lib/recommender.js';
import { isKeptView, listFor, todayKey } from '../../lib/state.js';
import { render } from './render.js';
import { session } from './session.js';
import { initLanding, leaveLanding, refreshLanding, setLandingVisible } from './landing.js';
import { initNewDay, startDay } from './new-day.js';
import { typedLabels } from './tag-picker.js';
import { showNewsIfNew } from './notices.js';
import { noteUse } from './review.js';
import { pendingOutcome } from '../../lib/pending.js';
import { $ } from './dom.js';
import { toast } from './toast.js';
import { initViewSwitch } from './views.js';
import { dislikeAlbum, saveAlbumSong, setWish, undoDislike } from './wishlist-actions.js';

/** Switches to a list the moment the run that was asked for has produced it. */
function resolvePending(state, status) {
  if (session.refreshing && status.running) session.refreshing.sawRunning = true;
  const pending = session.pending;
  if (!pending) return;
  const outcome = pendingOutcome(pending, { hasList: Boolean(listFor(state, pending.view, pending.keys)), running: Boolean(status.running) });
  if (outcome === 'running') pending.sawRunning = true;
  if (outcome !== 'ready' && outcome !== 'ended') return;
  // The choice stays the active one in both cases: with a list it is shown, and when the run ended without one (an error, or no album of
  // that genre) the status box says why, while the toggle still shows what the user asked for (not the list that was there before).
  session.view = pending.view;
  session.tagKeys = pending.keys;
  session.artist = pending.artist || null;
  session.pending = null;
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

const REOPENED_COUNT = 20;   // albums asked for when a list of an artist that had ended is opened on another day

/** The message that asks for a list. */
const refreshMessage = ({ view, keys, artist }, more = {}) => ({ type: MSG.REFRESH, mode: view, ...askedFor({ keys, artist }), labels: typedLabels(keys), ...more });

/** The user picked a list: show it if it exists (a Tags or Artist list, of any day), otherwise ask for it and switch when it is ready. */
async function chooseView(view, keys = [], artist = null) {
  startDay();
  const state = await loadState();
  const list = listFor(state, view, keys);
  await savePicked(view, keys, { reopened: Boolean(list) && list.date !== todayKey(), artist });   // reopening the tab today brings this list back
  if (list) {
    session.view = view;
    session.tagKeys = keys;
    session.artist = artist;
    await refreshView();
    if (view === 'tags' && needsDiscover(list)) await tell(refreshMessage({ view, keys })); // adds the discovery section the list lacks
    if (artist && needsLook(list, todayKey())) await tell({ type: MSG.EXTEND_LIST, view, artist, count: REOPENED_COUNT }); // what is new since the list ended, with the list already on the page
    return;
  }
  session.pending = { view, keys, artist, sawRunning: false };
  await refreshView();   // the toggle already shows the new choice
  await keepPlayingList();
  await tell(refreshMessage({ view, keys, artist }));
}

/** "Refresh list": a new search for the Tags or Artist list on screen, which stays (and plays on) until the new one takes its place. */
async function refreshList() {
  if (session.refreshed || session.pending || !isKeptView(session.view)) return;
  const asked = { view: session.view, keys: session.tagKeys, artist: session.artist };
  session.refreshed = true;
  session.refreshing = { ...asked, sawRunning: false };
  try {
    await refreshView();   // the box and the button say at once that it started
    const reply = await tell(refreshMessage(asked, { force: true }));
    const status = await loadStatus();
    if (reply && status && status.nothingNew) toast('Nothing new right now.');
  } finally {
    session.refreshing = null;
    await refreshView();
  }
}

/** "Start digging" on the opening screen: remember the choice for today and show the list. */
async function startFromLanding(view, keys, artist = null) {
  session.pending = { view, keys, artist, sawRunning: false };   // the toggle shows the choice right away, before the list is ready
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
  document.addEventListener('click', (event) => { if (event.target.closest('[data-refresh-list]')) refreshList(); });
  $('play-all').addEventListener('click', () => togglePlay());
  $('album-grid').addEventListener('click', onGridClick);
  $('discover-grid').addEventListener('click', onGridClick);
  $('discover-more').addEventListener('click', loadMoreDiscover);

  replaceBrokenCovers();
  initPlayer();
  listenToHost(runCommand);
  showNewsIfNew();
  noteUse();

  const picked = await pickedToday();
  if (picked) { session.view = picked.view; session.tagKeys = picked.tags; session.artist = picked.artist; } // the first drawing is already the list of today's choice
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

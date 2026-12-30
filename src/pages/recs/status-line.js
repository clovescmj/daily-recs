// The progress box shown while a run is working, and the sign-in / error messages.
import { $, esc, formatNumber, formatTime } from './dom.js';
import { MSG } from '../../lib/messages.js';
import { tell } from './data.js';
import { PHASE } from '../../lib/recommender.js';
import { scanProgress, tagName } from '../../lib/taste-profile.js';
import { session } from './session.js';
import { DAILY_COUNT } from '../../lib/state.js';
import { onWaitingChange, waiting } from './waiting.js';

const SAMPLING_PHASES = new Set([PHASE.SAMPLING]);

/**
 * What the loading box says: a title (what is being done) and, only when there is something worth saying,
 * a detail line (how far it is). `detail` is empty otherwise, and the box shows no second line.
 */
export function progressParts(status) {
  const surprise = status.mode === 'surprise';
  const genres = (status.tagLabels || []).join(' + ');
  const albums = status.total ? `${formatNumber(status.done)} of ${formatNumber(status.total)} albums` : '';
  if (status.mode === 'tags' && status.phase === PHASE.SCANNING) return { title: `Finding your ${genres} albums`, detail: albums };
  if (status.mode === 'tags' && SAMPLING_PHASES.has(status.phase)) return { title: `Digging into ${genres}`, detail: albums };
  const artist = (status.artist || {}).name || 'the artist';
  if (SAMPLING_PHASES.has(status.phase)) {
    if (status.bootstrap) return { title: 'Learning your taste', detail: 'First time only, takes a few minutes' };
    return { title: surprise ? 'Digging for surprises' : 'Sampling your collection', detail: albums };
  }
  switch (status.phase) {
    case PHASE.SIGNING_IN: return { title: 'Signing in', detail: '' };
    case PHASE.LIBRARY: return { title: 'Reading your library', detail: '' };
    case PHASE.TASTE: return { title: 'Checking tags', detail: albums };
    case PHASE.RANKING: return { title: 'Ranking candidates', detail: status.candidates ? `${formatNumber(status.candidates)} found` : '' };
    case PHASE.DISCOVERING: return { title: `Looking on Bandcamp Discover`, detail: '' };
    case PHASE.ARTIST: return { title: `Reading ${artist}`, detail: '' };
    case PHASE.RELATED: return { title: 'Finding related artists', detail: albums };
    case PHASE.STYLE: return { title: 'Looking for more in this style', detail: '' };
    case PHASE.PICKING: return { title: `Picking ${DAILY_COUNT} for you`, detail: '' };
    default: return { title: 'Working', detail: '' };
  }
}

/** Five bars that dance (an equalizer): CSS does the dancing, and stops it for people who asked for less motion. */
const EQUALIZER = '<span class="dr-eq" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';

// Material's play_arrow and pause (18 px optical size)
const WAIT_PLAY = '<svg class="dr-icon wait-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 19.333v-14.667l11.333 7.333 -11.333 7.333Z"/></svg>';
const WAIT_PAUSE = '<svg class="dr-icon wait-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.333 19v-14h4.667v14H14.333Zm-9.333 0v-14h4.667v14H5Z"/></svg>';
const WAIT_IDLE = 'Play a song while waiting';

/** The right side of the loading box: a song of the collection to listen to while the list is built. */
function paintWait(info = waiting.info()) {
  const box = $('status');
  const wait = box && box.querySelector('.loading-wait');
  if (!wait) return;
  wait.hidden = !waiting.can() || !session.fresh; // the song while waiting is for the first load only (no list has been drawn yet), not when switching lists
  const label = wait.querySelector('.wait-label');
  const textEl = label.firstElementChild;
  const text = info.playing ? `${info.artist ? `${info.artist} - ` : ''}${info.song}` : WAIT_IDLE;
  if (textEl.textContent !== text) { // the same fade as the title of the steps
    textEl.textContent = text;
    label.classList.remove('is-new'); void label.offsetWidth; label.classList.add('is-new');
  }
  scrollIfLong(label);
  const button = wait.querySelector('.wait-btn');
  const action = info.playing ? `Pause: ${text}` : 'Play a song from your collection while waiting';
  button.classList.toggle('is-playing', info.playing);
  button.setAttribute('aria-label', action);
  button.title = action;
}
/** A name wider than the button scrolls inside it (to the end and back); one that fits stays still. */
function scrollIfLong(label) {
  const textEl = label.firstElementChild;
  label.classList.remove('is-run');
  const over = textEl.scrollWidth - label.clientWidth;
  if (over > 2) {
    label.style.setProperty('--dr-wait-x', `${-(over + 16)}px`);
    label.style.setProperty('--dr-wait-dur', `${Math.max(6, (over + 16) / 18)}s`); // about 18 px a second
    label.classList.add('is-run');
  }
}
onWaitingChange(paintWait);

let countdownTimer = null;

/** Counts down to `retryAt`, then says it is trying again (the service worker restarts the run by itself). */
function startCountdown(retryAt) {
  const tick = () => {
    const el = $('retry-countdown');
    if (!el) { clearInterval(countdownTimer); return; }
    const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000));
    el.textContent = seconds ? `Trying again in ${formatTime(seconds)}.` : 'Trying again…';
    if (!seconds) clearInterval(countdownTimer);
  };
  clearInterval(countdownTimer);
  tick();
  countdownTimer = setInterval(tick, 1000);
}

/**
 * The loading box is built once and then only updated, so the second line can slide in and out and the bar can grow.
 * The title fades in when it changes; the detail keeps its last text while it collapses.
 */
function paintLoading(box, { title, detail }, progress) {
  if (!box.querySelector('.loading')) {
    box.innerHTML = `<div class="loading" role="status">${EQUALIZER}<div class="loading-text"><strong></strong><div class="loading-sub"><span></span></div></div><div class="loading-wait" hidden><button type="button" class="dr-button wait-btn">${WAIT_PLAY}${WAIT_PAUSE}<span class="wait-label"><span class="wait-text"></span></span></button></div></div><progress class="dr-progress dr-progress--thin"></progress>`;
    box.querySelector('.wait-btn').addEventListener('click', () => waiting.toggle());
  }
  const strong = box.querySelector('.loading-text strong');
  if (strong.textContent !== title) {
    strong.textContent = title;
    strong.classList.remove('is-new'); void strong.offsetWidth; strong.classList.add('is-new');
  }
  const sub = box.querySelector('.loading-sub');
  if (detail) box.querySelector('.loading-sub span').textContent = detail;
  sub.classList.toggle('is-on', !!detail);
  const bar = box.querySelector('progress');
  if (progress) { bar.max = Number(progress.total); bar.value = Number(progress.done) || 0; } else { bar.removeAttribute('max'); bar.removeAttribute('value'); }
}

/** Draws the box for the given status. "Load more" shows its own spinner instead of a box. */
export function renderStatus(status) {
  const box = $('status');
  session.running = Boolean(status.running);
  box.classList.remove('is-loading');
  if (!(status.error === 'rate_limited' && status.retryAt)) clearInterval(countdownTimer);
  // A list was asked for but the worker has not started it yet (it may be busy with something queued before): the box shows at once.
  const pending = session.pending;
  const starting = Boolean(pending && !pending.sawRunning && !status.running && status.error !== 'rate_limited');
  if (status.running || starting) {
    // On the opening screen the day's list is built in the background: nothing to show until the user picks something.
    if (session.landing) { box.hidden = true; return; }
    const shown = starting
      ? pending.artist ? { mode: 'artist', phase: PHASE.ARTIST, artist: pending.artist }
        : { mode: pending.view, phase: PHASE.SAMPLING, tagLabels: pending.keys.map((key) => tagName(session.state, key)) }
      : status;
    const determinate = [PHASE.SAMPLING, PHASE.TASTE, PHASE.RELATED].includes(shown.phase) && shown.total;
    box.hidden = false;
    box.classList.add('is-loading');
    paintLoading(box, progressParts(shown), determinate ? shown : null);
    paintWait();
  } else if (status.error === 'not_logged_in') {
    box.hidden = false;
    box.innerHTML = `<strong>You're not signed in to Bandcamp.</strong><p>Sign in to your account and come back here.</p>
      <button type="button" id="login" class="dr-button dr-button--primary">Sign in to Bandcamp</button>`;
    $('login').addEventListener('click', () => tell({ type: MSG.OPEN_MAIN }));
  } else if (status.error === 'no_seeds') {
    const { scanned, total } = session.state ? scanProgress(session.state) : { scanned: 0, total: 0 };
    box.hidden = false;
    box.innerHTML = `<strong>No albums found for ${esc((status.tagLabels || []).join(' + ') || 'this tag')}.</strong>
      <p>${total ? `None of your albums has it (${formatNumber(scanned)} of ${formatNumber(total)} scanned so far) and Bandcamp has nothing under that name. Check the spelling or pick another tag.` : 'Check the spelling or pick another tag.'}</p>`;
  } else if (status.error === 'no_related') {
    box.hidden = false;
    box.innerHTML = `<strong>No related artists found for ${esc((status.artist || {}).name || 'this artist')}.</strong><p>Try another one.</p>`;
  } else if (status.error === 'all_heard') {
    box.hidden = false;
    box.innerHTML = `<strong>You've heard everything we found related to ${esc((status.artist || {}).name || 'this artist')}.</strong><p>Try another one.</p>`;
  } else if (status.error === 'rate_limited') {
    box.hidden = false;
    box.innerHTML = `<strong>Bandcamp asked us to slow down.</strong><p id="retry-countdown">${status.retryAt ? '' : 'Try again in a few minutes.'}</p>`;
    if (status.retryAt) startCountdown(status.retryAt);
  } else if (status.error) {
    box.hidden = false;
    box.innerHTML = `<strong>Something went wrong.</strong><p>${esc(status.error)}</p>`;
  } else {
    box.hidden = true;
  }
}

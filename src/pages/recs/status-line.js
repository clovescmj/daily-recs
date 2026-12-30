// The loading line of the header, shown while a run is working, and the box with the sign-in / error messages.
import { $, esc, formatNumber, formatTime } from './dom.js';
import { SPINNER } from './icons.js';
import { MSG } from '../../lib/messages.js';
import { tell } from './data.js';
import { isAbout } from '../../lib/pending.js';
import { PHASE } from '../../lib/recommender.js';
import { scanProgress, tagName } from '../../lib/taste-profile.js';
import { session } from './session.js';
import { DAILY_COUNT } from '../../lib/state.js';

const SAMPLING_PHASES = new Set([PHASE.SAMPLING]);

/**
 * What the loading line says: a title (what is being done) and, only when there is something worth saying,
 * a detail after it (how far it is). `detail` is empty otherwise.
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
    case PHASE.RELATED: return { title: 'Finding related music', detail: albums };
    case PHASE.PICKING: return { title: `Picking ${DAILY_COUNT} for you`, detail: '' };
    default: return { title: 'Working', detail: '' };
  }
}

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

/** The loading line, at the foot of the header: built once and then only updated, so the bar can grow. The title fades in when it changes. */
function paintLoading(line, { title, detail }, progress) {
  if (!line.firstChild) {
    line.innerHTML = `${SPINNER}<div class="loading-text" role="status"><strong></strong><span></span></div><progress class="dr-progress dr-progress--thin" aria-label="Progress"></progress>`;
  }
  const strong = line.querySelector('.loading-text strong');
  if (strong.textContent !== title) {
    strong.textContent = title;
    strong.classList.remove('is-new'); void strong.offsetWidth; strong.classList.add('is-new');
  }
  line.querySelector('.loading-text span').textContent = detail;
  const bar = line.querySelector('progress');
  if (progress) { bar.max = Number(progress.total); bar.value = Number(progress.done) || 0; } else { bar.removeAttribute('max'); bar.removeAttribute('value'); }
}

/** The list the page is on, as a run names it. */
const here = () => ({ view: session.view, keys: session.tagKeys });

/** What the loading line is about: the run of the list the page is on, or that list when its run has not started yet (another one may be before it). Null when there is nothing to wait for. */
function loadingStatus(status) {
  if (status.running && isAbout(status, here())) return status;
  const { pending } = session;
  if (!pending || (status.error === 'rate_limited' && !status.running)) return null;
  return pending.artist ? { mode: 'artist', phase: PHASE.ARTIST, artist: pending.artist }
    : { mode: pending.view, phase: PHASE.SAMPLING, tagLabels: pending.keys.map((key) => tagName(session.state, key)) };
}
export const isLoading = (status) => Boolean(loadingStatus(status));

const ERRORS_OF_ALL = ['not_logged_in', 'rate_limited'];   // the others say something of one list, and only show on it

/** Draws the loading line of the header, or the box under it when something went wrong. "Load more" shows its own spinner instead. */
export function renderStatus(status) {
  const box = $('status');
  const line = $('loading');
  session.running = Boolean(status.running);
  if (!(status.error === 'rate_limited' && status.retryAt)) clearInterval(countdownTimer);
  // (on the opening screen the day's list is built in the background: nothing to show until the user picks something)
  const loading = session.landing ? null : loadingStatus(status);
  line.classList.toggle('is-on', Boolean(loading));   // (it closes with the text it had)
  if (loading) {
    const determinate = [PHASE.SAMPLING, PHASE.TASTE, PHASE.RELATED].includes(loading.phase) && loading.total;
    box.hidden = true;
    paintLoading(line, progressParts(loading), determinate ? loading : null);
  } else if (status.running || (!ERRORS_OF_ALL.includes(status.error) && !isAbout(status, here()))) {
    box.hidden = true;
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
    box.innerHTML = `<strong>No related music found for ${esc((status.artist || {}).name || 'this artist')}.</strong><p>Try another one.</p>`;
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

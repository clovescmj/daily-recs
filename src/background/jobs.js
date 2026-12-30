// Everything that reads or writes the state goes through one queue, so a like clicked during a refresh is never lost.
// The service worker can be terminated at any time, so nothing here is kept only in memory in a way that matters:
// the queue and the in-flight map are just coordination for the current worker instance.
import { applyFeedback, extendList, extendListMany, fillSongs, moreDiscover, refresh, refreshTags } from '../lib/recommender.js';
import { extendArtist, moreStyle, refreshArtist } from '../lib/artist-list.js';
import { SCAN_BLOCK, scanSources } from '../lib/scanner.js';
import { addDecision, decisionEntry } from '../lib/decisions.js';
import { addToState, mergeDecisions, mergeListening } from '../lib/backup.js';
import { addLiked } from '../lib/liked.js';
import { dequeueWishlistOp, emptyState, isKeptView, markPlayed, migrateState, queueWishlistOp } from '../lib/state.js';
import { countFeedback, countListen } from '../lib/listening.js';
import { BROWSER_ID_KEY, DECISIONS_KEY, IMPORTED_KEY, LISTENING_KEY, PLACES_KEY } from '../lib/storage-keys.js';
import { openedLists } from '../lib/list-places.js';
import { tagFit } from '../lib/taste-profile.js';
import { syncState } from '../lib/taste-sync.js';
import { loadStatus, store } from './storage.js';
import { pendingWhatsNew } from './icon.js';

let chain = Promise.resolve();

const KEEP_AWAKE_MS = 25_000;

/**
 * Chrome turns the worker off after 30 seconds without an event or a call to its APIs, and requests do not count: a long read (the radio looking
 * for more albums) would stop half way. A light call now and then, only while a task runs, keeps it on.
 */
async function keepAwake(task) {
  const timer = setInterval(() => { chrome.runtime.getPlatformInfo(); }, KEEP_AWAKE_MS);
  try { return await task(); } finally { clearInterval(timer); }
}

/** Runs `task` after everything queued before it. A failing task doesn't block the ones after it. */
export function enqueue(task) {
  const result = chain.then(() => keepAwake(task));
  chain = result.catch(() => {});
  return result;
}

/**
 * The toolbar icon carries no number (versions before 1.5.16 had one: this clears it); its tooltip says when there are news.
 */
export async function updateToolbarTitle() {
  await chrome.action.setBadgeText({ text: '' });
  const news = await pendingWhatsNew();
  await chrome.action.setTitle({ title: `Daily Recs${news ? `\nNew in ${news.version}: right-click the icon, What's new` : ''}` });
}

/** Syncs taste with the user's Google account. Never throws: without sync (signed out, quota…) taste stays local. */
export async function syncNow() {
  try {
    const existing = await store.load();
    const state = existing || emptyState();
    const { changed } = await syncState(chrome.storage.sync, state);
    if (existing || changed) await store.save(state); // don't create an empty state just because sync ran first
  } catch (error) {
    console.warn('[daily-recs] sync failed:', error && error.message);
  }
}

// ---- Bandcamp asked us to slow down (HTTP 429): wait, then try again by itself ----

export const RETRY_ALARM = 'retry-after-rate-limit';
const ATTEMPT_KEY = 'retryAttempt';
const RETRY_STEP_MS = 5 * 60 * 1000;   // 5, 10, then 15 minutes
const MAX_RETRY_ATTEMPTS = 3;

/** True while we are waiting out a rate limit: nothing should hit Bandcamp again yet. */
async function isCoolingDown() {
  const status = await loadStatus();
  return Boolean(status && status.error === 'rate_limited' && status.retryAt > Date.now());
}

/** After a run: if it was rate limited, publish when we'll retry and set an alarm for it; otherwise forget the attempts. */
export async function planRetry() {
  const status = await loadStatus();
  if (!status || status.running || status.error !== 'rate_limited') {
    await chrome.storage.session.remove(ATTEMPT_KEY);
    return;
  }
  if (status.retryAt > Date.now()) return; // already planned
  const attempt = ((await chrome.storage.session.get(ATTEMPT_KEY))[ATTEMPT_KEY] || 0) + 1;
  if (attempt > MAX_RETRY_ATTEMPTS) { await chrome.storage.session.remove(ATTEMPT_KEY); return; } // give up; the user can retry later
  const retryAt = Date.now() + attempt * RETRY_STEP_MS;
  await chrome.storage.session.set({ [ATTEMPT_KEY]: attempt });
  await store.setStatus({ ...status, retryAt });
  await chrome.alarms.create(RETRY_ALARM, { when: retryAt });
}

/** True when no other try comes after this one: better a shorter list than none. */
const isLastTry = async () => ((await chrome.storage.session.get(ATTEMPT_KEY))[ATTEMPT_KEY] || 0) >= MAX_RETRY_ATTEMPTS;

/** The retry alarm went off: repeat what was rate limited. */
export async function retryAfterRateLimit() {
  const status = await loadStatus();
  if (!status || status.error !== 'rate_limited') return;
  const mode = ['surprise', 'tags', 'artist'].includes(status.mode) ? status.mode : 'best';
  await runRefresh({ mode, tags: status.tags || [], artist: status.artist, force: isKeptView(mode) && status.force === true });
}

const inFlight = new Map();
const waitingPlayed = new Set();   // albums that played while a run was going on, not yet in the state

/** Identical refresh requests share one run; different ones (e.g. forced + surprise) run one after the other. */
export function runRefresh({ force = false, mode = 'best', tags = [], labels = {}, artist = null } = {}) {
  const key = `${force}:${mode}:${artist ? artist.id : tags.join('+')}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const job = enqueue(async () => {
    if (await isCoolingDown()) return;
    await syncNow();
    const kept = isKeptView(mode) && { fetch: (...args) => fetch(...args), store, force, playedMeanwhile: waitingPlayed, opened: openedLists((await chrome.storage.local.get(PLACES_KEY))[PLACES_KEY], mode) };
    if (mode === 'tags') await refreshTags({ ...kept, tags, labels });
    else if (mode === 'artist') await refreshArtist({ ...kept, artist });
    else await refresh({ fetch: (...args) => fetch(...args), store, force, mode, waits: !(await isLastTry()) });
    await planRetry();
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

const SCAN_BLOCKS = 4;   // of SCAN_BLOCK albums each: 20 in all

/** One block of the background scan. Resolves with true when there may be more to read now. */
const scanBlock = (tuning) => enqueue(async () => {
  const status = await loadStatus();
  if ((status && status.running) || (await isCoolingDown())) return false;
  const state = await store.load();
  if (!state || !state.owned) return false;
  migrateState(state);   // (after an update the scan may come before any list: it must know which tags an older version cut)
  const { read, paused } = await scanSources({ fetch: (...args) => fetch(...args), state, count: SCAN_BLOCK, tuning });
  if (!paused) await store.save(state);
  return read > 0;
});

/**
 * Background scan of the user's albums for genre tags, never while a run is in progress or cooling down. Each block is saved on its own (the
 * browser may end an idle worker after 30 seconds, and the whole scan takes longer) and is a task of its own, so a click waits for one at most.
 */
export async function runScan(tuning) {
  for (let block = 0; block < SCAN_BLOCKS; block++) if (!(await scanBlock(tuning))) return;
}

/** One more album for the end of a list. Resolves with the ids, or null while Bandcamp asked to slow down. Never shown as progress: it happens in the background. */
export const runExtend = ({ view, tags, artist, count = 1 }) => enqueue(async () => {
  if (await isCoolingDown()) return null;
  const fetchFn = (...args) => fetch(...args);
  if (view === 'artist') return extendArtist({ fetch: fetchFn, store, id: artist.id, count });
  if (count > 1) return extendListMany({ fetch: fetchFn, store, view, tags, count });
  const id = await extendList({ fetch: fetchFn, store, view, tags });
  return id ? [id] : [];
});

/** More albums for the last section of a genre list, or of an artist's ("Load more albums"). Resolves with the ids that were added. */
export const runMoreDiscover = ({ tags, artist }) => enqueue(async () => {
  if (await isCoolingDown()) return [];
  const fetchFn = (...args) => fetch(...args);
  return artist ? moreStyle({ fetch: fetchFn, store, id: artist.id }) : moreDiscover({ fetch: fetchFn, store, tags });
});

/** The song of some cards that do not have one (a list made by an older version): their pages are read, at a polite pace. */
export const runFillSongs = ({ ids }) => enqueue(async () => {
  if (await isCoolingDown()) return 0;
  return fillSongs({ fetch: (...args) => fetch(...args), store, ids });
});

export const runFeedback = ({ id, kind, tags, index, track, trackId }) => enqueue(async () => {
  const state = await applyFeedback({ fetch: (...args) => fetch(...args), store, id, kind, tags, index, track, trackId });
  await recordDecision(state, { id, kind, tags });
  await updateListening((record) => countFeedback(record, kind));
  await syncNow();
});

/** Remembers, on this computer, what was done with the album and what the album looked like (see lib/decisions.js). */
async function recordDecision(state, { id, kind, tags = [] }) {
  try {
    const candidate = state && state.pool && state.pool[id];
    const entry = decisionEntry({
      id, kind, view: tags.length ? 'tags' : 'best', candidate, fit: candidate ? tagFit(state, candidate.tags) : null,
    });
    if (!entry) return;
    const stored = (await chrome.storage.local.get(DECISIONS_KEY))[DECISIONS_KEY];
    await chrome.storage.local.set({ [DECISIONS_KEY]: addDecision(stored, entry) });
  } catch { /* the record is a help for tuning: it never gets in the way */ }
}

/** Changes the counts of the About page (see lib/listening.js). Like the record of decisions, it never gets in the way. */
async function updateListening(change) {
  try {
    const stored = (await chrome.storage.local.get(LISTENING_KEY))[LISTENING_KEY];
    const next = change(stored);
    if (next !== stored) await chrome.storage.local.set({ [LISTENING_KEY]: next });
  } catch { /* storage unavailable */ }
}

/** A song of the lists played for a while ('played') or to the end ('heard'). In the queue, so two counts never overwrite each other. */
export const runListen = (kind, source = null) => enqueue(() => updateListening((record) => countListen(record, kind, Date.now(), source)));

/**
 * Adds a backup to what this browser has (see lib/backup.js). In the queue, so it waits for a run and no run overwrites it. If it stops half
 * way, importing the same file again finishes it: every step only adds what is missing. Resolves with how much was new.
 */
export const runImportBackup = (backup) => enqueue(async () => {
  const area = chrome.storage.local;
  const state = migrateState((await store.load()) || emptyState());
  const songsBefore = state.saved.length;
  const added = addToState(state, backup);
  state.saved = await addLiked(area, backup.liked, () => state.saved);
  await store.save(state);
  const stored = await area.get([BROWSER_ID_KEY, LISTENING_KEY, IMPORTED_KEY, DECISIONS_KEY]);
  const { record, imported } = mergeListening({ id: stored[BROWSER_ID_KEY], record: stored[LISTENING_KEY], imported: stored[IMPORTED_KEY] }, backup.listening);
  await area.set({ ...(record ? { [LISTENING_KEY]: record } : {}), [IMPORTED_KEY]: imported, [DECISIONS_KEY]: mergeDecisions(stored[DECISIONS_KEY], backup.decisions) });
  await syncNow();   // (the hidden albums go to the user's Google account, like the ones hidden here)
  return { songs: state.saved.length - songsBefore, ...added };
});

export const runWishlistQueue = (op) => enqueue(async () => {
  const state = await store.load();
  if (!state) return;
  queueWishlistOp(state, op);
  await store.save(state);
});

export const runWishlistDone = (id) => enqueue(async () => {
  const state = await store.load();
  if (!state) return;
  dequeueWishlistOp(state, id);
  await store.save(state);
});

export const runMarkPlayed = (id) => {
  waitingPlayed.add(id);   // (a run in progress loaded its state before this: it is told on the side)
  return enqueue(async () => {
    const state = await store.load();
    if (state && markPlayed(state, id)) await store.save(state);
  }).finally(() => waitingPlayed.delete(id));
};


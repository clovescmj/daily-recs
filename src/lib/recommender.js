// Orchestration: a "run" reads some of the user's albums from Bandcamp, ranks what they recommend, and builds today's list.
// Pure ES module: all browser APIs arrive through the `store` object and a `fetch` function, so it runs in the service
// worker and in Node tests.
//
//   store = {
//     load():                  Promise<state | null>
//     save(state):             Promise<void>      – persists the (large) state
//     setStatus(status):       Promise<void>      – publishes progress (small, frequent, not part of the state)
//   }
import {
  NotLoggedInError, RateLimitedError, HttpError, featuredSong, fetchDiscoverPage, fetchText, getFan, isBandcampUrl, loadLibrary, normalizeTag, parseRecommendations, parseTagLabels, parseTags, sleep,
} from './bandcamp.js';
import { artistKey } from './artist-key.js';
import { addTasteTags, createSourceWeigher, recordSourceRead, savedAlbumIds, tagName, tagsOfAlbum } from './taste-profile.js';
import { genreSpellings } from './genres.js';
import { hashSource, recordVote, rebuildVoteLists, VOTE } from './taste-sync.js';
import { DAILY_COUNT, emptyState, forgetOldLists, idsOfKeptLists, idsOfTodaysLists, listFor, migrateState, reconcileWishlist, rollShownOver, tagListKey, todayKey } from './state.js';
import { carriesGenre, groupBy, isTurnedDown, listGate, listGenres, markShown, pickBest, pickDiscover, pickFocused, pickSources, pickSurprise, rankedCandidates, shuffle, takeTurns } from './ranking.js';
import { scanSources } from './scanner.js';

const SAMPLES_PER_RUN = 60;
const FIRST_RUN_EXTRA_SAMPLES = 20;   // the very first run reads more albums so it can fill the list right away
const TASTE_BOOTSTRAP_SOURCES = 100;  // the first run reads many more albums, to learn the genre profile properly at once
const TOP_UP_SAMPLES = 40;
const MAX_TOP_UPS = 2;
const SAMPLE_CONCURRENCY = 2;
const SAMPLE_DELAY_MS = 800;          // politeness delay between requests (plus up to 50% random, so it doesn't look like a clock)
const MAX_CONSECUTIVE_FAILURES = 6;   // circuit breaker: stop hammering Bandcamp when it keeps failing
const TASTE_CHECK_BEST = 120;          // candidates whose genre tags are read before picking "best matches"
const TASTE_CHECK_SURPRISE = 150;     // surprise picks from deeper in the ranking, so it looks further
const PROGRESS_INTERVAL_MS = 400;
const STAGE_PAUSE_MS = 500;           // lets the user read a quick stage

/** Phases published in the status. */
export const PHASE = Object.freeze({
  SIGNING_IN: 'signing-in',
  LIBRARY: 'library',
  SAMPLING: 'sampling',
  RANKING: 'ranking',
  TASTE: 'taste',
  SCANNING: 'scanning',   // reading more of the user's albums to find the ones of a genre
  DISCOVERING: 'discovering', // looking for the genre on Bandcamp's discover page
  PICKING: 'picking',
  ARTIST: 'artist',       // reading the albums of the artist the user chose
  RELATED: 'related',     // following the albums that Bandcamp pairs with theirs
  STYLE: 'style',         // few of them: looking for more in the same style on the discover page
});

/** Pacing knobs. Tests pass smaller values; production uses these defaults. */
export const withDefaults = (tuning = {}) => ({
  delayMs: SAMPLE_DELAY_MS, stagePauseMs: STAGE_PAUSE_MS, retryDelayMs: undefined, pageDelayMs: undefined, ...tuning,
});
export const httpOptions = (pacing) => ({ baseDelayMs: pacing.retryDelayMs, pageDelayMs: pacing.pageDelayMs });

const artistsOf = (state, ids) => ids.map((id) => state.pool[id] && state.pool[id].artistId).filter(Boolean);

/**
 * New albums first: what another list showed today (and was not played, see exclusions in ranking.js) only completes a list, at its end.
 * `pick(count, exclude)` chooses albums, as ids or as candidates.
 */
function freshFirst(state, pick, count, { ids = [], artists = [] } = {}) {
  const fresh = pick(count, { ids: [...ids, ...(state.shownToday || [])], artists });
  if (fresh.length >= count) return fresh;
  const albums = fresh.map((item) => (typeof item === 'object' ? item : state.pool[item]));
  return [...fresh, ...pick(count - fresh.length, { ids: [...ids, ...albums.map((album) => album.id)], artists: [...artists, ...albums.map((album) => album.artistId)] })];
}

/**
 * Up to `count` albums for a Tags list, only ones whose genre was checked. Those that merely touch the genre (see genreTies) come in only while the
 * list is under MIN_GENRE_LIST, at its end. `listed`: how many albums it has already.
 */
function pickForTags(state, keys, count, { ids = [], artists = [] } = {}, listed = 0) {
  const take = (n, have, tied) => freshFirst(state, (m, exclude) => pickFocused(state, m, keys, exclude, { allowUnknown: false, tied }), n, have);
  const picks = take(count, { ids, artists }, true);
  const missing = Math.min(count, MIN_GENRE_LIST - listed) - picks.length;
  return missing > 0 ? [...picks, ...take(missing, { ids: [...ids, ...picks], artists: [...artists, ...artistsOf(state, picks)] }, false)] : picks;
}

const chooser = (mode) => (mode === 'surprise' ? pickSurprise : pickBest);

export function errorCode(error) {
  if (error instanceof NotLoggedInError) return 'not_logged_in';
  if (error instanceof RateLimitedError) return 'rate_limited';
  return String((error && error.message) || error);
}

/** Waits `ms` plus up to 50% at random. */
export const politePause = (ms) => sleep(ms ? ms + Math.random() * ms * 0.5 : 0);

/** Publishes progress. `report(patch)` always writes; `report.throttled(patch)` skips writes that come too soon. */
export function createReporter(store, base) {
  let lastWrite = 0;
  const report = (patch) => { lastWrite = Date.now(); return store.setStatus({ running: true, ...base, ...patch }); };
  report.throttled = (patch) => (Date.now() - lastWrite < PROGRESS_INTERVAL_MS ? undefined : report(patch));
  return report;
}

// ---------------------------------------------------------------------------------------------------------------------
// Reading sources
// ---------------------------------------------------------------------------------------------------------------------

function addCandidates(state, source, recommendations, own) {
  for (const rec of recommendations) {
    if (!rec.artist) continue;
    const kept = state.pool[rec.id];   // only there for a Tags or Artist list of another day (see keepPool): it is a candidate again, from what points at it now
    if (kept && kept.kept) state.pool[rec.id] = { ...rec, srcs: {}, ...(kept.tags ? { tags: kept.tags } : {}), ...(kept.song !== undefined ? { song: kept.song } : {}) };
    const candidate = (state.pool[rec.id] ||= { ...rec, srcs: {} });
    candidate.srcs[source.url] = rec.fans || 1;
    delete candidate.related;   // it came from an artist's list only: now it is a candidate like the others
    if (own) delete candidate.hop;   // found one step beyond before, but an album of the user's recommends it too
    candidate.via = rec.ownedTitle || candidate.via || source.title;
  }
}

/**
 * Empties the pool before a run: no stockpile, every run fetches a fresh batch. Liked albums stay (they keep acting as sources), and so do the
 * albums of the lists made today. Those of the Tags and Artist lists of other days stay for their cards only, marked `kept`: they are no candidates, or a
 * genre picked once would steer every list after it.
 */
function keepPool(state, today) {
  const pool = {};
  for (const id of new Set([...state.liked, ...state.wishlisted, ...savedAlbumIds(state), ...idsOfTodaysLists(state, today)])) if (state.pool[id]) pool[id] = state.pool[id];
  for (const id of idsOfKeptLists(state)) if (state.pool[id] && !pool[id]) pool[id] = { ...state.pool[id], kept: true };
  state.pool = pool;
}

/** Reads the "you may also like" section of each source into the candidate pool. Throws if Bandcamp keeps failing. */
async function readSources(fetchFn, state, sources, onProgress = () => {}, pacing = withDefaults(), { learn = true } = {}) {
  const queue = [...sources];
  const weigh = createSourceWeigher(state);
  let done = 0;
  let consecutiveFailures = 0;
  let lastError = null;

  async function worker() {
    while (queue.length && consecutiveFailures < MAX_CONSECUTIVE_FAILURES) {
      const source = queue.shift();
      try {
        const html = await fetchText(fetchFn, source.url, httpOptions(pacing));
        addCandidates(state, source, parseRecommendations(html), learn);
        if (learn) recordSourceRead(state, source.url, parseTagLabels(html), weigh(source.url)); // tags of this album, and (once) its share of the profile
        state.sampled[source.url] = Date.now();
        consecutiveFailures = 0;
      } catch (error) {
        if (error instanceof HttpError && error.status < 500) {
          state.sampled[source.url] = Date.now(); // e.g. 404: the album is gone, don't pick it again
        } else {
          consecutiveFailures++;
          lastError = error;
        }
      }
      onProgress(++done, sources.length);
      await politePause(pacing.delayMs);
    }
  }
  await Promise.all(Array.from({ length: SAMPLE_CONCURRENCY }, worker));
  if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
    throw lastError instanceof RateLimitedError ? lastError : new Error("Bandcamp isn't responding right now. Try again in a few minutes.");
  }
}

const TAG_CACHE_MAX = 1500;                     // entries kept (about 80 KB)
const TAG_CACHE_DAYS = 30;                      // an album's tags are read again after this long, in case the artist edited them

/** A card needs its song read when it was never looked for, or when it was saved before songs had the address of their page. */
const needsSong = (candidate) => candidate.song === undefined || (candidate.song !== null && candidate.song.url === undefined);

/** Gives the candidates whose tags were read in an earlier run their tags back, without a request. */
function applyCachedTags(state, candidates = Object.values(state.pool)) {
  const cutoff = Date.now() - TAG_CACHE_DAYS * 86_400_000;
  for (const candidate of candidates) {
    const entry = !candidate.tags && state.tagCache[candidate.id];
    if (entry && entry.at >= cutoff) {
      candidate.tags = entry.t ? entry.t.split('|') : [];
      if (candidate.song === undefined && 's' in entry) candidate.song = entry.s ? { title: entry.s, i: entry.i, trackId: entry.k || '', url: entry.u || '' } : null;
    }
  }
}

function rememberTags(state, candidate) {
  state.tagCache[candidate.id] = { t: candidate.tags.join('|'), at: Date.now(), s: candidate.song ? candidate.song.title : '', i: candidate.song ? candidate.song.i : -1, k: candidate.song ? candidate.song.trackId : '', u: candidate.song ? candidate.song.url || '' : '' };
  const ids = Object.keys(state.tagCache);
  if (ids.length <= TAG_CACHE_MAX) return;
  const oldest = ids.sort((a, b) => state.tagCache[a].at - state.tagCache[b].at).slice(0, ids.length - TAG_CACHE_MAX);
  for (const id of oldest) delete state.tagCache[id];
}

/**
 * Reads the genre tags of the best-ranked candidates so the final order can take the user's taste into account. `exclude` is what
 * the list being built cannot take (see rankedCandidates): those do not use up the `limit`, or a long list would leave the next one
 * with nothing checked.
 * Tags are optional: a page that fails to load just keeps its score without them (but see `strict` and `waits` in readTagsOf).
 */
async function readCandidateTags(fetchFn, state, limit, onProgress, pacing, exclude) {
  applyCachedTags(state);
  // (a candidate whose genres are known from an older run, but not its song, is read again: the cards show the song)
  // The `limit` counts only candidates still to read: the ones already read (and turned down for their genres) stay high in the ranking,
  // and would otherwise fill the window, so the new candidates further down were never read and the radio brought fewer albums each time.
  const queue = rankedCandidates(state, exclude).filter((candidate) => (!candidate.tags || needsSong(candidate)) && isBandcampUrl(candidate.url)).slice(0, limit);
  return readTagsOf(fetchFn, state, queue, onProgress, pacing);
}

/**
 * Reads the page of each candidate of `queue`: its genre tags and the song its card shows. Returns how many there were. With `pacing.waits`
 * it throws when Bandcamp asks to slow down, so that the run is tried again later, instead of going on without them; with `pacing.strict` (a
 * refresh, which has a list to lose) also when Bandcamp keeps failing.
 */
async function readTagsOf(fetchFn, state, queue, onProgress, pacing) {
  const total = queue.length;
  let done = 0;
  let consecutiveFailures = 0;
  let lastError = null;
  async function worker() {
    while (queue.length && consecutiveFailures < MAX_CONSECUTIVE_FAILURES) {
      const candidate = queue.shift();
      try {
        const html = await fetchText(fetchFn, candidate.url, httpOptions(pacing));
        candidate.tags = parseTags(html);
        candidate.song = featuredSong(html, candidate.url);   // (null when no song of the page streams)
        rememberTags(state, candidate);
        consecutiveFailures = 0;
      } catch (error) {
        consecutiveFailures++;
        lastError = error;
        if (pacing.waits && error instanceof RateLimitedError) queue.length = 0;
      }
      onProgress(++done, total);
      await politePause(pacing.delayMs);
    }
  }
  await Promise.all(Array.from({ length: SAMPLE_CONCURRENCY }, worker));
  if (pacing.waits && lastError instanceof RateLimitedError) throw lastError;
  if (pacing.strict && consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) throw new Error("Bandcamp isn't responding right now. Try again in a few minutes.");
  return total;
}

/** Tag check with progress, then the choice itself: the order depends on the tags, so they come first. */
async function pickWithTaste({ fetchFn, state, mode, count, report, pacing, avoidIds = [] }) {
  const limit = mode === 'surprise' ? TASTE_CHECK_SURPRISE : TASTE_CHECK_BEST;
  const total = await readCandidateTags(fetchFn, state, limit, (done, of) => report.throttled({ phase: PHASE.TASTE, done, total: of }), pacing, { ids: avoidIds });
  if (total) await report({ phase: PHASE.TASTE, done: total, total });
  return chooser(mode)(state, count, { ids: avoidIds });
}

/** Reads `sources`, publishing progress; `extra` is merged into every status update. */
async function readWithProgress(fetchFn, state, sources, report, extra, pacing, options) {
  const total = sources.length;
  await report({ phase: PHASE.SAMPLING, done: 0, total, ...extra });
  await readSources(fetchFn, state, sources, (done) => {
    const patch = { phase: PHASE.SAMPLING, done, total, ...extra };
    return done === total ? report(patch) : report.throttled(patch);
  }, pacing, options);
}

// ---------------------------------------------------------------------------------------------------------------------
// A full run (new day, or "Surprise me")
// ---------------------------------------------------------------------------------------------------------------------

/** The pages read before Bandcamp asked to slow down are not read again by the next try. Nothing else of a run that stopped half way is kept. */
async function keepTagsRead(store, { tagCache }) {
  const saved = await store.load();
  if (saved) await store.save({ ...saved, tagCache });
}

/**
 * Builds a list for today. Two lists can exist side by side: `state.today` (best matches, built first) and
 * `state.surprise` (deeper in the ranking, built only when asked). Without `force` this is a no-op when the list for
 * `mode` already exists. What another list showed today only completes the list (see freshFirst).
 * mode: 'best' (top matches) or 'surprise'.
 * `waits`: when Bandcamp asks to slow down, no list is made and the status says so (the run is tried again later); false on the last try, which
 * makes the list with what it could read.
 */
export async function refresh({ fetch: fetchFn, store, force = false, mode = 'best', waits = true, sampleCount = SAMPLES_PER_RUN, now = new Date(), tuning }) {
  const pacing = { ...withDefaults(tuning), waits };
  const state = migrateState((await store.load()) || emptyState());
  const today = todayKey(now);
  rollShownOver(state, today);

  const existing = mode === 'surprise' ? state.surprise : state.today;
  // A best list built before the taste profile existed is rebuilt once, so the new ranking applies right away.
  const outdated = mode === 'best' && !state.tasteBootstrapped;
  if (!force && !outdated && existing && existing.date === today) {
    if (!state.profileUrl) await rememberProfileUrl(fetchFn, state, store); // state saved by an older version
    return state;
  }

  const report = createReporter(store, { mode, scope: 'list' });
  await report({ phase: PHASE.SIGNING_IN });
  try {
    const fan = await getFan(fetchFn);
    keepPool(state, today);
    await report({ phase: PHASE.LIBRARY });
    state.owned = await loadLibrary(fetchFn, fan.profileUrl, httpOptions(pacing), state.owned, now.getTime());
    reconcileWishlist(state); // (the record of what was wishlisted from here follows the real wishlist)
    state.fanId = fan.fanId;
    state.profileUrl = fan.profileUrl;

    const firstRun = Object.keys(state.sampled).length === 0;
    const bootstrap = !state.tasteBootstrapped;
    const wanted = bootstrap ? Math.max(sampleCount, TASTE_BOOTSTRAP_SOURCES) : firstRun ? sampleCount + FIRST_RUN_EXTRA_SAMPLES : sampleCount;
    const startedAt = Date.now();
    const sources = pickSources(state, wanted);
    const likedUrls = new Set(state.liked.map((id) => state.pool[id] && state.pool[id].url).filter(Boolean));
    const info = {
      library: state.owned.sources.length,
      picked: sources.length,
      likedPicked: sources.filter((source) => likedUrls.has(source.url)).length,
      bootstrap,
    };
    await readWithProgress(fetchFn, state, sources, report, info, pacing);
    await store.save(state); // checkpoint: the candidates survive even if the rest of the run is interrupted

    await report({ phase: PHASE.RANKING, candidates: Object.keys(state.pool).length });
    await sleep(pacing.stagePauseMs);
    const avoidIds = [...(state.shownToday || [])];   // (new albums first: these only complete the list, below)
    let ids = await pickWithTaste({ fetchFn, state, mode, count: DAILY_COUNT, report, pacing, avoidIds });
    await report({ phase: PHASE.PICKING });
    for (let top = 0; top < MAX_TOP_UPS && ids.length < DAILY_COUNT; top++) { // make sure the list is full
      const more = pickSources(state, TOP_UP_SAMPLES, { notSince: startedAt });   // (none left in a small collection: more of the candidates found are checked)
      if (more.length) await readWithProgress(fetchFn, state, more, report, { ...info, picked: more.length }, pacing);
      ids = await pickWithTaste({ fetchFn, state, mode, count: DAILY_COUNT, report, pacing, avoidIds });
    }
    // Still short: what the user's albums recommend has been heard. One step further: what the albums close to the taste recommend.
    for (let hop = 0; hop < WIDEN_HOP_ROUNDS && ids.length < DAILY_COUNT; hop++) {
      const seeds = tasteHopSeeds(state, mode, WIDEN_HOP_BATCH, ids);
      if (!seeds.length) break;
      await readHop(fetchFn, state, seeds, report, { ...info, picked: seeds.length }, pacing);
      ids = await pickWithTaste({ fetchFn, state, mode, count: DAILY_COUNT, report, pacing, avoidIds });
    }
    // Below the minimum, and only then, up to it: Bandcamp's discover page in the genres of the collection (no one of the user's points at
    // those albums, so they never fill a list that has enough of its own).
    if (ids.length < MIN_LIST) {
      await report({ phase: PHASE.DISCOVERING });
      ids = [...ids, ...(await discoverForList(fetchFn, state, mode, ids, MIN_LIST - ids.length, pacing))];
    }
    if (ids.length < DAILY_COUNT) ids = [...ids, ...chooser(mode)(state, DAILY_COUNT - ids.length, { ids, artists: artistsOf(state, ids) })];
    markShown(state, ids);
    if (mode === 'surprise') state.surprise = { date: today, ids };
    else state.today = { date: today, ids };
    state.tasteBootstrapped = true;
    await store.save(state);
    await store.setStatus({ running: false, finishedAt: Date.now(), scope: 'list' });
  } catch (error) {
    if (error instanceof RateLimitedError) await keepTagsRead(store, state);
    await store.setStatus({ running: false, error: errorCode(error), scope: 'list', mode });   // (`mode`: what a retry after "slow down" builds)
  }
  return state;
}

// ---------------------------------------------------------------------------------------------------------------------
// A list built around genres the user picked ("what do I want to hear today?")
// ---------------------------------------------------------------------------------------------------------------------

/** What was bought or saved since the last list must not be recommended (one request when nothing changed). */
export async function updateLibrary(fetchFn, state, report, pacing, now) {
  try {
    const fan = await getFan(fetchFn);
    await report({ phase: PHASE.LIBRARY });
    state.owned = await loadLibrary(fetchFn, fan.profileUrl, httpOptions(pacing), state.owned, now.getTime());
    reconcileWishlist(state);
    state.fanId = fan.fanId;
    state.profileUrl = fan.profileUrl;
  } catch (error) { // the library of the last time is good enough, unless nobody is signed in or Bandcamp asked to slow down
    if (!state.owned || error instanceof NotLoggedInError || error instanceof RateLimitedError) throw error;
  }
}

const MIN_SEEDS = 12;               // fewer albums of the genre than this: look for more of them first
const SCAN_FOR_SEEDS = 60;          // how many unread albums are read to find them
const SEED_READS = 60;              // albums of the genre whose "you may also like" is read
const TASTE_CHECK_FOCUSED = 150;
const STRICT_TAG_CHECK = 300;       // a list that came out short: the genre tags of up to this many candidates are read (never more than that)
const MIN_GENRE_LIST = 20;          // a list shorter than this looks further: at the albums of the genre that Bandcamp recommended
const HOP_BATCH = 40;               // ...reading this many of them at a time
const MAX_HOP_BATCHES = 3;          // ...at most three times (one step beyond the user's albums, never further)
const STRICT_TAG_STEP = 50;         // ...in steps of this many, and it stops after two steps that found nothing new
const MAX_TAGS_PER_LIST = 5;
/** A genre list that lacks its discovery section: it is short, and discovery was never asked for (a list of an older version) or did not answer. */
export const needsDiscover = (list) => Boolean(list && list.ids.length < MIN_GENRE_LIST && (list.discover === undefined || list.discoverFailed));
const DISCOVER_COUNT = 20;          // albums of Bandcamp's discover page added to a genre list that came out short (fewer than MIN_GENRE_LIST)

/**
 * The user's albums that carry any of the tags, in the order they are read: the ones with more of them first (wherever they are among
 * the album's tags: Bandcamp gives them in alphabetical order). Among equals, those not read yet come first and then those read longest ago:
 * a big genre has far more albums than a list reads, and in a fixed order every list would start from the same ones. With several genres
 * they take turns, or the bigger one would leave no room for the albums of the others.
 */
function seedsFor(state, keys) {
  const wanted = new Set(keys);
  const own = new Set((state.owned.sources || []).map((source) => source.url));
  const liked = savedAlbumIds(state).map((id) => state.pool[id]).filter((album) => album && !own.has(album.url)) // the Liked list counts as the user's own albums
    .map((album) => ({ url: album.url, title: album.title, artist: album.artist }));
  const seeds = shuffle([...(state.owned.sources || []), ...liked])
    .filter((source) => isBandcampUrl(source.url))
    .map((source) => {
      const tags = tagsOfAlbum(state, source.url).map(normalizeTag);
      const matching = tags.filter((tag) => wanted.has(tag));
      return { source, genre: matching[0], matches: matching.length, readAt: state.sampled[source.url] || 0 };
    })
    .filter(({ matches }) => matches > 0)
    .sort((a, b) => b.matches - a.matches || a.readAt - b.readAt);
  return groupBy(seeds, ({ matches }) => matches)
    .flatMap((group) => takeTurns(groupBy(group, ({ genre }) => genre), group.length))
    .map(({ source }) => source);
}

/**
 * Recommended albums that carry the genre and were not read yet, the ones more of the user's albums point at first: they stand in
 * for the user's own albums. The ones already heard count too, as in tasteHopSeeds; the ones the user turned down do not.
 */
function hopSeeds(state, keys, count) {
  const wanted = new Set(keys);
  const own = new Set((state.owned && state.owned.urls) || []);
  const turnedDown = isTurnedDown(state, keys);
  const supporters = (candidate) => Object.keys(candidate.srcs || {}).length;
  return Object.values(state.pool)
    .filter((c) => !c.discover && !c.related && !c.kept && !c.hop && isBandcampUrl(c.url) && !state.sampled[c.url] && !own.has(c.url) && !turnedDown(c)
      && (c.tags || []).some((tag) => wanted.has(normalizeTag(tag))))
    .sort((a, b) => supporters(b) - supporters(a))
    .slice(0, count)
    .map((c) => ({ url: c.url, title: c.title }));
}

/**
 * Reads the recommendations of genre albums that are not the user's, without learning their tags into the taste profile. What
 * comes only from them is marked `hop`, so a list shows it after what comes straight from the user's own albums.
 */
async function readHop(fetchFn, state, sources, report, extra, pacing) {
  await readWithProgress(fetchFn, state, sources, report, extra, pacing, { learn: false });
  const via = new Set(sources.map((source) => source.url));
  for (const candidate of Object.values(state.pool)) {
    const urls = Object.keys(candidate.srcs);
    if (candidate.hop === undefined && urls.length && urls.every((url) => via.has(url))) candidate.hop = true;
  }
}

/**
 * How Bandcamp's discover page spells a genre: lower case, words joined with hyphens ("post-punk"). For Bandcamp each spelling is
 * another tag (the hyphenated one often has many times the albums of the joined one), and two tags in one request bring only the albums that have both: so each one is asked for.
 */
export function discoverTags(key, label) {
  const spelled = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return [...new Set([key, ...[...genreSpellings(key), label].map(spelled)].filter(Boolean))];
}

/**
 * The text the user typed for a tag that none of their albums has: kept as its name, so that the discover page is asked with Bandcamp's own spelling
 * ("post-punk") and not only with the key ("postpunk", which has far fewer albums). A name that already came from their albums stays.
 */
function rememberTypedLabels(state, keys, typed) {
  const names = (state.tagLabels ||= {});
  for (const key of keys) {
    const text = typed && typeof typed[key] === 'string' ? typed[key].trim().toLowerCase() : '';
    if (text && !names[key]) names[key] = text;
  }
}

/**
 * Albums of Bandcamp's discover page for each genre spelling, as { found: { tag: [candidates] }, next: [{ tag, slice, cursor }] } (`next`: where
 * the following page of each one starts). A spelling whose page does not answer is left out; `failed` is true when none did. Rate limiting stops
 * everything (Bandcamp asked us to slow down).
 */
async function readDiscover(fetchFn, state, keys, pacing, options = {}) {
  const found = {};
  const next = [];
  let answered = 0;
  for (const key of keys) {
    for (const tag of discoverTags(key, (state.tagLabels || {})[key])) {
      try {
        const page = await fetchDiscoverPage(fetchFn, tag, { ...httpOptions(pacing), ...options });
        found[tag] = page.albums;
        if (page.cursor) next.push({ tag, slice: page.slice, cursor: page.cursor });
        answered++;
      } catch (error) {
        if (pacing.waits && error instanceof RateLimitedError) throw error;
        if (error instanceof RateLimitedError) return { found, next, failed: !answered };
      }
      await politePause(pacing.delayMs);
    }
  }
  if (pacing.strict && !answered) throw new Error("Bandcamp's discover page did not answer. Try again in a few minutes.");
  return { found, next, failed: !answered };
}

const DISCOVER_READS = 3;            // pages read for each album wanted, at most, to find the ones that are really of the genre

/**
 * pickDiscover, with the genres of each album checked on its own page: `fits(candidate)` says if it gets in (one whose page could not be read
 * does not). Not for the section of a genre list: those albums carry the genre already, and Bandcamp gives an artist's tags in alphabetical
 * order, so how far down the page the genre is says nothing about the album.
 */
async function pickCheckedDiscover(fetchFn, state, found, keys, count, exclude, fits, pacing) {
  const picks = [];
  const rejected = new Set();
  for (let left = count * DISCOVER_READS; picks.length < count && left > 0;) {
    const round = pickDiscover(state, found, keys, Math.min(count - picks.length, left), {
      ids: [...(exclude.ids || []), ...rejected, ...picks.map((pick) => pick.id)], artists: [...(exclude.artists || []), ...picks.map((pick) => pick.artistId)],
    });
    if (!round.length) break;
    left -= round.length;
    applyCachedTags(state, round);
    await readTagsOf(fetchFn, state, round.filter((candidate) => (!candidate.tags || needsSong(candidate)) && isBandcampUrl(candidate.url)), () => {}, pacing);
    for (const candidate of round) {
      if (candidate.tags && candidate.tags.length && fits(candidate)) picks.push(candidate);
      else rejected.add(candidate.id);
    }
  }
  return picks;
}

const DISCOVER_LEFTOVER_MAX = 150;   // albums of the discover page that were read but not shown yet, kept for "Load more albums"

const byTag = (items) => {
  const groups = {};
  for (const item of items) (groups[item.discoverTag] ||= []).push(item);
  return groups;
};

/**
 * The discovery section for a genre list: up to DISCOVER_COUNT albums of Bandcamp's discover page that the list may show, put in the pool.
 * Returns { discover: ids, failed, more }: `more` is what "Load more albums" starts from (what was read and not shown, and where the next pages start).
 */
async function addDiscover(fetchFn, state, keys, ids, pacing) {
  const { found, next, failed } = await readDiscover(fetchFn, state, keys, pacing);
  const picks = failed ? [] : freshFirst(state, (n, exclude) => pickDiscover(state, found, keys, n, exclude), DISCOVER_COUNT, { ids, artists: artistsOf(state, ids) });
  for (const pick of picks) state.pool[pick.id] ||= pick;
  const shown = new Set(picks.map((pick) => pick.id));
  const items = shuffle(Object.values(found).flat().filter((item) => !shown.has(item.id))).slice(0, DISCOVER_LEFTOVER_MAX);
  return { discover: picks.map((pick) => pick.id), failed, more: { items, next } };
}

/**
 * "Load more albums": up to DISCOVER_COUNT more albums for the discovery section of the list for `tags`. It uses what was read and not shown;
 * when that is not enough it reads the next pages of the discover page. Returns the ids it added (none when there is nothing more: the list is then
 * marked `discoverDone`).
 */
export async function moreDiscover({ fetch: fetchFn, store, tags = [], now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const state = migrateState((await store.load()) || emptyState());
  const keys = [...new Set((tags || []).map(normalizeTag).filter(Boolean))].sort();
  const list = state.tagLists[tagListKey(keys)];
  if (!list || !list.discover || !state.owned) return [];
  rollShownOver(state, todayKey(now));
  const more = list.discoverMore || { items: [], next: [] };
  const added = [];
  let slowDown = false;   // Bandcamp asked for it: nothing else is read, and what is missing waits for the next click
  const exclude = () => {
    const ids = [...list.ids, ...list.discover, ...added.map((pick) => pick.id)];
    return { ids, artists: [...artistsOf(state, ids), ...added.map((pick) => pick.artistId)] };
  };
  try {
    for (let round = 0; round < 3 && added.length < DISCOVER_COUNT; round++) {
      const picks = freshFirst(state, (n, without) => pickDiscover(state, byTag(more.items), keys, n, without), DISCOVER_COUNT - added.length, exclude());
      added.push(...picks);
      const taken = new Set(picks.map((pick) => pick.id));
      more.items = more.items.filter((item) => !taken.has(item.id));
      if (added.length >= DISCOVER_COUNT || !more.next.length || slowDown) break;
      const following = [];   // not enough left: the next page of each one is read
      for (const entry of more.next) {
        if (slowDown) { following.push(entry); continue; }
        try {
          const page = await fetchDiscoverPage(fetchFn, entry.tag, { ...httpOptions(pacing), slice: entry.slice, cursor: entry.cursor });
          const known = new Set(more.items.map((item) => item.id));
          more.items.push(...page.albums.filter((item) => !known.has(item.id)));
          if (page.cursor) following.push({ ...entry, cursor: page.cursor });
        } catch (error) {
          following.push(entry);   // (it is tried again the next time)
          if (error instanceof RateLimitedError) slowDown = true;
        }
        await politePause(pacing.delayMs);
      }
      more.next = following;
      more.items = more.items.slice(0, DISCOVER_LEFTOVER_MAX);
    }
    for (const pick of added) state.pool[pick.id] ||= pick;
    const ids = added.map((pick) => pick.id);
    list.discover.push(...ids);
    list.discoverMore = more;
    if (!ids.length && !more.next.length) list.discoverDone = true;
    markShown(state, ids);
    await store.save(state);
    return ids;
  } catch {
    return [];
  }
}

/**
 * Builds the list for a set of genres. It is kept on any day: asked for again, it is the same one. `force` is "Refresh list": a new search takes its
 * place, with only what did not play (what was seen in the old one comes last); when nothing is left or the run fails, the old one stays.
 * `playedMeanwhile`: albums that play while this runs (the state it loaded does not know them).
 * `opened` ({ list key: ms }) says when each Tags list was last opened: past MAX_KEPT_LISTS the oldest goes. It starts from the user's own albums with those tags (bought or saved): their
 * "you may also like" sections are read, and what comes out keeps only albums of the genre. If the user has few albums
 * of that genre scanned so far, more of their albums are read first. Without a single one, no list is made.
 */
export async function refreshTags({ fetch: fetchFn, store, tags, labels: typed = {}, force = false, opened = {}, playedMeanwhile = new Set(), now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const keys = [...new Set((tags || []).map(normalizeTag).filter(Boolean))].slice(0, MAX_TAGS_PER_LIST).sort();
  const state = migrateState((await store.load()) || emptyState());
  if (!keys.length) return state;
  rememberTypedLabels(state, keys, typed);
  const today = todayKey(now);
  rollShownOver(state, today);
  const listKey = tagListKey(keys);
  const labels = keys.map((key) => tagName(state, key));
  const current = state.tagLists[listKey];
  const reopened = !force && current;
  // A short list built before discovery existed (or while the page was not answering): only the discovery section is added to it.
  const onlyDiscover = Boolean(reopened && state.owned && needsDiscover(current));
  if (reopened && !onlyDiscover) return state;
  const refreshing = Boolean(force && current);
  pacing.strict = pacing.waits = refreshing;
  if (refreshing) markShown(state, [...current.ids, ...(current.discover || [])].filter((id) => state.pool[id]));   // (what it showed only completes the new one)

  const report = createReporter(store, { mode: 'tags', scope: 'list', tagLabels: labels, tags: keys });
  await report({ phase: onlyDiscover ? PHASE.DISCOVERING : PHASE.SIGNING_IN });
  try {
    if (onlyDiscover) {
      const { discover, failed, more } = await addDiscover(fetchFn, state, keys, current.ids, pacing);
      current.discover = discover;
      current.discoverMore = more;
      delete current.discoverDone;
      if (failed) current.discoverFailed = true; else delete current.discoverFailed;
      markShown(state, discover);
      await store.save(state);
      await store.setStatus({ running: false, finishedAt: Date.now(), scope: 'list', mode: 'tags', tagLabels: labels });
      return state;
    }
    await updateLibrary(fetchFn, state, report, pacing, now);
    let seeds = seedsFor(state, keys);
    if (seeds.length < MIN_SEEDS) { // not enough albums of this genre known yet: read more of the user's albums
      await report({ phase: PHASE.SCANNING, done: 0, total: SCAN_FOR_SEEDS });
      await scanSources({ fetch: fetchFn, state, count: SCAN_FOR_SEEDS, tuning: pacing, now: now.getTime(), onProgress: (done, total) => report.throttled({ phase: PHASE.SCANNING, done, total }) });
      await store.save(state); // what was learned is kept even if nothing comes out of this list
      seeds = seedsFor(state, keys);
    }
    let ids = [];
    if (seeds.length) { // (without a single album of the genre the list of the user's own is empty)
      keepPool(state, today);
      const read = new Set();
      const nextSeeds = (count) => {
        const fresh = seeds.filter((source) => !read.has(source.url)).slice(0, count);
        fresh.forEach((source) => read.add(source.url));
        return fresh;
      };
      const first = nextSeeds(SEED_READS);
      const info = { library: state.owned.sources.length, picked: first.length, likedPicked: 0 };
      await readWithProgress(fetchFn, state, first, report, info, pacing);
      await store.save(state);

      await report({ phase: PHASE.RANKING, candidates: Object.keys(state.pool).length });
      const pick = async (depth = TASTE_CHECK_FOCUSED) => {
        await readCandidateTags(fetchFn, state, depth, (done, total) => report.throttled({ phase: PHASE.TASTE, done, total }), pacing);
        return pickForTags(state, keys, DAILY_COUNT);
      };
      ids = await pick();
      await report({ phase: PHASE.PICKING });
      for (let top = 0; top < MAX_TOP_UPS && ids.length < DAILY_COUNT; top++) { // more seeds if the list came out short
        const more = nextSeeds(TOP_UP_SAMPLES);
        if (!more.length) break;
        await readWithProgress(fetchFn, state, more, report, { ...info, picked: more.length }, pacing);
        ids = await pick();
      }
      // Short: the genre of more candidates is checked, a few at a time, but the list is never filled with albums that don't match.
      for (let depth = TASTE_CHECK_FOCUSED + STRICT_TAG_STEP, idle = 0; depth <= STRICT_TAG_CHECK && ids.length < DAILY_COUNT && idle < 2; depth += STRICT_TAG_STEP) {
        const before = ids.length;
        ids = await pick(depth);
        idle = ids.length > before ? 0 : idle + 1;
      }
      // Still very short: look at the genre albums Bandcamp recommended (one step beyond the user's own), and only up to a small minimum.
      for (let hops = 0; hops < MAX_HOP_BATCHES && ids.length < MIN_GENRE_LIST; hops++) {
        const more = hopSeeds(state, keys, HOP_BATCH);
        if (!more.length) break;
        await readHop(fetchFn, state, more, report, { ...info, picked: more.length }, pacing);
        ids = await pick(STRICT_TAG_CHECK);
      }
    }
    ids = ids.filter((id) => !playedMeanwhile.has(id));
    // Few albums of the user's own: the albums of that genre on Bandcamp's discover page come next, in a section of their own.
    let discover;
    let discoverMore;
    let discoverFailed = false;
    if (ids.length < MIN_GENRE_LIST) {
      await report({ phase: PHASE.DISCOVERING });
      const result = await addDiscover(fetchFn, state, keys, ids, pacing);
      const { failed } = result;
      discover = result.discover.filter((id) => !playedMeanwhile.has(id));
      discoverMore = result.more;
      discoverFailed = failed;
      if (refreshing && !failed && !ids.length && !discover.length) {
        await store.setStatus({ running: false, finishedAt: Date.now(), scope: 'list', mode: 'tags', tagLabels: labels, nothingNew: true });
        return state;
      }
      if ((!seeds.length || refreshing) && !ids.length && !discover.length) { // not an album of the genre in the collection, and nothing on discovery: the message says so, and no list is saved
        await store.setStatus({ running: false, error: failed ? "Bandcamp's discover page did not answer. Try again in a few minutes." : 'no_seeds', scope: 'list', mode: 'tags', tagLabels: labels });
        return state;
      }
    }
    markShown(state, [...ids, ...(discover || [])]);
    delete state.tagLists[listKey];   // (at the end of the others)
    state.tagLists[listKey] = { date: today, made: Math.max(now.getTime(), current && current.made ? current.made + 1 : 0), ids, tags: keys, ...(discover ? { discover, discoverMore } : {}), ...(discoverFailed ? { discoverFailed } : {}) };
    forgetOldLists(state.tagLists, listKey, opened);
    await store.save(state);
    await store.setStatus({ running: false, finishedAt: Date.now(), scope: 'list', mode: 'tags', tagLabels: labels });
  } catch (error) {
    await store.setStatus({ running: false, error: errorCode(error), scope: 'list', mode: 'tags', tagLabels: labels, tags: keys, ...(refreshing ? { force: true } : {}) });
  }
  return state;
}

// ---------------------------------------------------------------------------------------------------------------------
// Beyond the collection: when what the user's albums recommend has all been heard
// ---------------------------------------------------------------------------------------------------------------------

const WIDEN_HOP_BATCH = 30;        // albums close to the taste whose "you may also like" is read, one step beyond the user's own...
const WIDEN_HOP_ROUNDS = 2;        // ...at most this many times in a run
const MIN_LIST = 20;               // Bandcamp's discover page is asked only for a list shorter than this, and only up to it (as for genre lists)
const WIDEN_DISCOVER_GENRES = 6;   // genres of the user's asked for on Bandcamp's discover page when that is not enough either (the least present first)

/**
 * Albums that pass the list's genre test, are not the user's and were not read yet. Albums already heard count too: they are no longer shown,
 * but they still say where the taste goes (not the ones the user turned down). They are taken genre by genre in turn, the genres least present in `ids` first, so the biggest genres
 * of the collection do not decide where the list looks. Albums that came from a step beyond are never read in turn (one step, never further).
 */
function tasteHopSeeds(state, mode, count, ids = []) {
  const passes = listGate(state, mode);
  const own = new Set((state.owned && state.owned.urls) || []);
  const turnedDown = isTurnedDown(state);
  const supporters = (candidate) => Object.keys(candidate.srcs || {}).length;
  const usable = Object.values(state.pool)
    .filter((c) => !c.discover && !c.related && !c.kept && !c.hop && isBandcampUrl(c.url) && !state.sampled[c.url] && !own.has(c.url) && !turnedDown(c) && passes(c))
    .sort((a, b) => supporters(b) - supporters(a));
  const queues = listGenres(state, mode, ids).map((genre) => usable.filter((c) => carriesGenre(c, genre)));
  const taken = new Set();   // (an album is in the queue of each of its genres)
  const seeds = takeTurns(queues, count, (c) => !taken.has(c), (c) => taken.add(c));
  return seeds.map((c) => ({ url: c.url, title: c.title }));
}

/**
 * Up to `count` albums of Bandcamp's discover page in the user's own genres (see listGenres), with the rules of every list: nothing owned, heard or
 * hidden, nothing in `ids` or shown today in another list, one album per artist, and the list's own genre test (see listGate) on the album's page.
 * Only the best sellers are asked for: no album of the user's vouches for these, and the newest ones have nobody who does. They are put in the pool; returns their ids (none when the page does not answer).
 */
async function discoverForList(fetchFn, state, mode, ids, count, pacing) {
  const keys = listGenres(state, mode, ids).slice(0, WIDEN_DISCOVER_GENRES);
  if (!keys.length || count <= 0) return [];
  const { found, failed } = await readDiscover(fetchFn, state, keys, pacing, { slice: 'top' });
  if (failed) return [];
  // One queue per genre, whatever its spellings ("post-punk", "postpunk"): pickDiscover takes them in turn, so each genre gets the same share.
  const byGenre = {};
  for (const key of keys) byGenre[key] = discoverTags(key, (state.tagLabels || {})[key]).flatMap((tag) => found[tag] || []);
  const taken = [...new Set([...ids, ...(state.shownToday || [])])];   // (nor what another list showed today: the same page answers them all)
  const artists = artistsOf(state, taken);
  const picks = await pickCheckedDiscover(fetchFn, state, byGenre, keys, count, { ids: taken, artists }, listGate(state, mode), pacing);
  for (const pick of picks) state.pool[pick.id] ||= pick;
  return picks.map((pick) => pick.id);
}

// ---------------------------------------------------------------------------------------------------------------------
// One more album for a list (when the user hides one, a new one takes its place at the end)
// ---------------------------------------------------------------------------------------------------------------------

const EXTEND_TAG_CHECK = 400;   // how deep into the leftovers the tags are read when none of the checked ones is left
const EXTEND_READS = 25;        // when the candidates left over from the run are used up: read this many more albums, quietly
const EXTEND_SCAN = 40;         // for a genre list: how many more of the user's albums are scanned to find albums of that genre

/** The user's albums of these genres that were not read today (each day starts a new pool: the ones read before give candidates again). */
function seedsUnreadToday(state, keys, now) {
  const startOfDay = new Date(now).setHours(0, 0, 0, 0);
  return seedsFor(state, keys).filter((source) => (state.sampled[source.url] || 0) < startOfDay).slice(0, EXTEND_READS);
}
const quiet = Object.assign(() => Promise.resolve(), { throttled: () => undefined });

/**
 * How a list that grows chooses: `pick(n)` new albums, `repeats(n)` for when there are none left (what another list showed today and was not
 * played), and `exclude()`, what is not worth checking. A Tags list has far fewer albums to choose from: its `pick` already completes with repeats.
 * For a genre list the new album must really be of that genre: albums whose tags were never read are not taken on trust.
 */
function growing(state, view, list, keys) {
  const own = () => ({ ids: list.ids, artists: artistsOf(state, list.ids) });
  if (view === 'tags') {
    return { exclude: own, pick: (n) => pickForTags(state, keys, n, own(), list.ids.length), repeats: () => [] };
  }
  const exclude = () => ({ ...own(), ids: [...list.ids, ...(state.shownToday || [])] });
  return { exclude, pick: (n) => chooser(view)(state, n, exclude()), repeats: (n) => chooser(view)(state, n, own()) };
}

/** Best matches and Surprise me: reads the user's albums not read today, or, once they all are, one step further. False when there is nothing to read. */
async function readFurther(fetchFn, state, view, list, now, pacing) {
  const startOfDay = new Date(now).setHours(0, 0, 0, 0);   // (the albums read on other days give candidates again: each day starts a new pool)
  const own = pickSources(state, EXTEND_READS, { notSince: startOfDay });
  const sources = own.length ? own : tasteHopSeeds(state, view, EXTEND_READS, list.ids);
  if (!sources.length) return false;
  if (own.length) await readWithProgress(fetchFn, state, sources, quiet, {}, pacing);
  else await readHop(fetchFn, state, sources, quiet, {}, pacing);
  return true;
}

/**
 * Adds one new album to the end of today's list for `view` ('best', 'surprise' or 'tags'), chosen like the others (same rules,
 * nothing that is already in that list). It uses what the run left over; if nothing is left it reads a few more of the user's
 * albums, without touching the progress status. Returns the id of the new album, or null.
 */
export async function extendList({ fetch: fetchFn, store, view = 'best', tags = [], now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const state = migrateState((await store.load()) || emptyState());
  const today = todayKey(now);
  const keys = [...new Set((tags || []).map(normalizeTag).filter(Boolean))].sort();
  const list = listFor(state, view, keys, today);
  if (!list || !state.owned) return null;
  rollShownOver(state, today);
  const { exclude, pick, repeats } = growing(state, view, list, keys);

  try {
    let [id] = pick(1);
    if (!id && view === 'tags') { // read the tags of more of the leftovers, and check them against the genre
      await readCandidateTags(fetchFn, state, EXTEND_TAG_CHECK, () => {}, pacing, exclude());
      [id] = pick(1);
    }
    if (!id) { // nothing left from the run: read a few more albums
      const unreadSeeds = () => seedsUnreadToday(state, keys, now);
      let sources = view === 'tags' ? unreadSeeds() : [];
      if (view === 'tags' && !sources.length) { // every known album of the genre was used: look for more of them among the user's albums
        await scanSources({ fetch: fetchFn, state, count: EXTEND_SCAN, tuning: pacing, now: now.getTime() });
        sources = unreadSeeds();
      }
      if (sources.length) await readWithProgress(fetchFn, state, sources, quiet, {}, pacing);
      if (view !== 'tags') await readFurther(fetchFn, state, view, list, now, pacing);
      await readCandidateTags(fetchFn, state, TASTE_CHECK_FOCUSED, () => {}, pacing, exclude());
      [id] = pick(1);
      if (!id) [id] = repeats(1);
    }
    if (!id) { await store.save(state); return null; }
    list.ids.push(id);
    markShown(state, [id]);
    await store.save(state);
    return id;
  } catch {
    return null;
  }
}

const MANY_ROUNDS = 6;        // extendListMany: how many times it reads more albums before it gives up
const MANY_TAG_CHECK = 160;   // how many leftovers get their genres checked in one round

/**
 * The radio: up to `count` new albums at the end of today's list for `view`, chosen by the same rules as the list itself (an album
 * must fit the taste, a genre does not take over, one album per artist). The genres of the leftovers of the run are checked first; if
 * that is not enough, more of the user's albums are read and the genres of what they recommend are checked, up to MANY_ROUNDS times.
 * The albums of each round are saved as soon as they are found, so the page can show them before the batch is over.
 * Returns the ids it added (fewer than `count`, or none, when there is nothing more that fits).
 */
export async function extendListMany({ fetch: fetchFn, store, view = 'best', tags = [], count = 50, now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const state = migrateState((await store.load()) || emptyState());
  const today = todayKey(now);
  const keys = [...new Set((tags || []).map(normalizeTag).filter(Boolean))].sort();
  const list = listFor(state, view, keys, today);
  if (!list || !state.owned) return [];
  rollShownOver(state, today);
  const added = [];
  const { exclude, pick, repeats } = growing(state, view, list, keys);

  // What a round finds goes into the list and is saved at once: the page shows those albums while the next round is still reading.
  const checkAndPick = async () => {
    await readCandidateTags(fetchFn, state, view === 'tags' ? EXTEND_TAG_CHECK : MANY_TAG_CHECK, () => {}, pacing, exclude());
    const found = pick(count - added.length).filter((id) => !list.ids.includes(id));
    if (!found.length) return;
    list.ids.push(...found);
    added.push(...found);
    markShown(state, found);
    await store.save(state);
  };

  try {
    await checkAndPick();
    // Each round reads more of the user's albums and then checks the genres of what they recommend: what is read is always checked.
    for (let round = 0; round < MANY_ROUNDS && added.length < count; round++) {
      const unreadSeeds = () => seedsUnreadToday(state, keys, now);
      if (view === 'tags') {
        let sources = unreadSeeds();
        if (!sources.length) {
          await scanSources({ fetch: fetchFn, state, count: EXTEND_SCAN, tuning: pacing, now: now.getTime() });
          sources = unreadSeeds();
        }
        if (!sources.length) break;
        await readWithProgress(fetchFn, state, sources, quiet, {}, pacing);
      } else if (!(await readFurther(fetchFn, state, view, list, now, pacing))) break;
      await checkAndPick();
    }
    if (view !== 'tags' && list.ids.length < MIN_LIST) { // still below the minimum: Bandcamp's discover page up to it, in the genres of the collection
      const found = await discoverForList(fetchFn, state, view, list.ids, Math.min(MIN_LIST - list.ids.length, count - added.length), pacing);
      if (found.length) {
        list.ids.push(...found);
        added.push(...found);
        markShown(state, found);
      }
    }
    const again = added.length < count ? repeats(count - added.length) : [];
    list.ids.push(...again);
    added.push(...again);
    await store.save(state);   // (what was read is kept even when nothing new fits)
  } catch { /* the albums of the rounds before stay in the list */ }
  return added;
}

/**
 * Reads the song of the cards that do not have one (their lists were made by an older version): one request each, two at a time, with the
 * pause of the other reads. It also fills their genres when those are missing. Returns how many cards were filled.
 */
export async function fillSongs({ fetch: fetchFn, store, ids, tuning }) {
  const pacing = withDefaults(tuning);
  const state = await store.load();
  if (!state || !state.pool) return 0;
  migrateState(state);
  const queue = [...new Set(ids)].map((id) => state.pool[id]).filter((candidate) => candidate && needsSong(candidate) && isBandcampUrl(candidate.url));
  let filled = 0;
  async function worker() {
    while (queue.length) {
      const candidate = queue.shift();
      try {
        const html = await fetchText(fetchFn, candidate.url, httpOptions(pacing));
        candidate.song = featuredSong(html, candidate.url);
        if (!candidate.tags) candidate.tags = parseTags(html);
        rememberTags(state, candidate);
        filled += 1;
      } catch { /* the card keeps showing the album; it is asked for again next time */ }
      await politePause(pacing.delayMs);
    }
  }
  await Promise.all(Array.from({ length: SAMPLE_CONCURRENCY }, worker));
  if (filled) await store.save(state);
  return filled;
}

async function rememberProfileUrl(fetchFn, state, store) {
  try {
    state.profileUrl = (await getFan(fetchFn)).profileUrl;
    await store.save(state);
  } catch { /* the toolbar button opens Bandcamp's home until the next run */ }
}

// ---------------------------------------------------------------------------------------------------------------------
// Feedback: like / unlike / dislike / undislike
// ---------------------------------------------------------------------------------------------------------------------

const scopeKeys = (tags) => [...new Set((tags || []).map(normalizeTag).filter(Boolean))];
const AVOID_MAX = 300;      // hidden albums whose neighbours are remembered (the oldest are forgotten first)

/**
 * The albums Bandcamp itself pairs with an album (its "you may also like"): what is closely tied to a hidden album. One request,
 * and only when the album was hidden; if it fails the artist is still avoided.
 */
async function neighboursOf(fetchFn, candidate, tuning) {
  if (!isBandcampUrl(candidate.url)) return [];
  try {
    return parseRecommendations(await fetchText(fetchFn, candidate.url, httpOptions(withDefaults(tuning)))).map((rec) => rec.id);
  } catch {
    return [];
  }
}

/**
 * Applies a vote. Votes move the thermometer points of the album's sources; a like also reads the liked album's own
 * recommendations right away, so the taste becomes new candidates without waiting for the next day. Putting an album in the
 * wishlist (the heart) is remembered apart from the like, and it is read the same way.
 * kind: 'like' | 'unlike' | 'dislike' | 'undislike' | 'wish' | 'unwish'
 */
export async function applyFeedback({ fetch: fetchFn, store, id, kind, tags = [], index = 0, track = '', trackId = '', tuning }) {
  const state = await store.load();
  const candidate = state && state.pool[id];
  if (!candidate) return state;
  migrateState(state);

  const sourceUrls = [...Object.keys(candidate.srcs || {}), candidate.url];
  // The album's own URL counts double for likes; everything else counts once. Scores never go below zero.
  const adjust = (scores, delta, ownWeight = 1) => {
    for (const url of sourceUrls) {
      const key = hashSource(url);
      scores[key] = Math.max(0, (scores[key] || 0) + delta * (url === candidate.url ? ownWeight : 1));
    }
  };

  const readOwnRecommendations = async () => {
    if (!state.sampled[candidate.url] && isBandcampUrl(candidate.url)) {
      try { await readSources(fetchFn, state, [{ url: candidate.url, title: candidate.title }], undefined, withDefaults(tuning)); } catch { /* the vote itself is already recorded */ }
    }
  };

  if (kind === 'like' && !state.liked.includes(id)) {
    if (state.dismissed.includes(id)) { // a like replaces the dislike
      adjust(state.sourceDislikes, -1);
      delete state.avoid[id];
    }
    recordVote(state, id, VOTE.LIKE);
    adjust(state.sourceLikes, +1, 2);
    rebuildVoteLists(state);
    await store.save(state);
    await readOwnRecommendations();
  } else if (kind === 'wish' && !state.wishlisted.includes(id)) {
    state.wishlisted.push(id);
    if (trackId) (state.wishlistedSongs ||= {})[id] = trackId;
    await store.save(state);
    await readOwnRecommendations();
  } else if (kind === 'save') { // the Liked list: a track is added, and its album starts to feed the search like the library does
    state.saved = [...state.saved.filter((entry) => !(entry.id === id && entry.i === index)), { id, i: index, title: track }];
    await store.save(state);
    await readOwnRecommendations();
  } else if (kind === 'unsave') {
    state.saved = state.saved.filter((entry) => !(entry.id === id && entry.i === index));
  } else if (kind === 'unwish') {
    state.wishlisted = state.wishlisted.filter((other) => other !== id);
    if (state.wishlistedSongs) delete state.wishlistedSongs[id];
  } else if (kind === 'unlike' && state.liked.includes(id)) {
    recordVote(state, id, VOTE.UNLIKE); // tombstone, so the removal also spreads to other devices
    adjust(state.sourceLikes, -1, 2);
    rebuildVoteLists(state);
  } else if (kind === 'dislike' && !state.dismissed.includes(id) && scopeKeys(tags).length) {
    // Hidden from a genre list: it holds only for lists of those genres. The album stays out of the votes (so it can show up elsewhere).
    const before = state.scoped[id];
    const entry = { keys: scopeKeys([...(before ? before.keys : []), ...tags]), artistId: candidate.artistId || '', artist: artistKey(candidate), near: before ? before.near : [], at: Date.now() };
    state.scoped[id] = entry;
    await store.save(state);
    if (!before) entry.near = await neighboursOf(fetchFn, candidate, tuning);
  } else if (kind === 'dislike' && !state.dismissed.includes(id)) {
    delete state.scoped[id]; // hidden everywhere now: that includes what was hidden from one genre only
    if (state.liked.includes(id)) adjust(state.sourceLikes, -1, 2); // a dislike replaces the like
    recordVote(state, id, VOTE.DISLIKE);
    adjust(state.sourceDislikes, +1);
    rebuildVoteLists(state);
    state.avoid[id] = { artistId: candidate.artistId || '', artist: artistKey(candidate), near: [], at: Date.now() }; // the artist stops coming at once; the neighbours are found next
    await store.save(state);
    state.avoid[id].near = await neighboursOf(fetchFn, candidate, tuning);
  } else if (kind === 'undislike' && state.scoped[id]) {
    delete state.scoped[id];
  } else if (kind === 'undislike' && state.dismissed.includes(id)) {
    recordVote(state, id, VOTE.UNDISLIKE); // back to neutral: only undoes the points the dislike gave
    adjust(state.sourceDislikes, -1);
    delete state.avoid[id];
    rebuildVoteLists(state);
  }
  for (const book of [state.avoid, state.scoped]) {
    const hidden = Object.keys(book).sort((a, b) => (book[a].at || 0) - (book[b].at || 0));   // (the ones of older versions have no date: they are the oldest)
    for (const old of hidden.slice(0, Math.max(0, hidden.length - AVOID_MAX))) delete book[old];
  }
  await store.save(state);
  return state;
}

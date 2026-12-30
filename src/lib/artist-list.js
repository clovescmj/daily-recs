// The list "Related to {artist}": reads what related.js needs from Bandcamp, two pages at a time, and keeps the result in the state.
// Pure ES module like recommender.js: `store` and `fetch` come from outside.

import {
  RateLimitedError, HttpError, albumArtist, cleanArtist, featuredSong, fetchDiscoverPage, fetchPage, fetchText, isBandcampUrl, parseMusicLinks, parseRecommendations, parseTagLabels, parseTags, searchAlbums,
} from './bandcamp.js';
import { BATCH_SIZE, MIN_RELATED, createRelated, discoverSlug, isBy, onePerArtist, plainName, sharesPreciseGenre, styleMatches } from './related.js';
import { PHASE, createReporter, errorCode, httpOptions, politePause, updateLibrary, withDefaults } from './recommender.js';
import { emptyState, forgetOldLists, knowsMore, listFor, migrateState, rollShownOver, todayKey } from './state.js';
import { markShown, mayShow } from './ranking.js';

const READERS = 2;
const MAX_FAILURES = 6;          // in a row: Bandcamp is not answering, nothing else is asked
const OWN_PAGE_ALBUMS = 5;       // albums read from the artist's own page...
const OWN_PAGE_MORE = 4;         // ...and these many more when fewer than OWN_ENOUGH of them were usable
const OWN_ENOUGH = 3;
const OWN_ALBUMS = 7;            // albums of the artist in all, with those on other pages
const FIRST_BATCHES = 2;         // a new list reads this many batches...
const FIRST_ENOUGH = 12;         // ...and goes on while it has fewer albums than this...
const FIRST_MAX_BATCHES = 3;     // ...up to this many, or, with none at all yet...
const FIRST_LAST_BATCH = 6;      // ...this many
const NEXT_DAY_READS = 10;       // pages read before the list of the next day shows, when enough was left from the one before
const GROW_BATCHES = 4;          // batches read each time a list grows
const STYLE_FEW = 5;             // fewer albums than this left in that section on a new day: more are looked for
export const STYLE_COUNT = 20;   // albums of "More in this style" added at a time
const STYLE_ROUNDS = 4;          // reads of candidates for them: not all have enough genres in common
const STYLE_QUEUE_MAX = 60;      // albums of the discover page kept for each pair of tags
const STYLE_READ_MAX = 400;      // ids remembered as read and refused

/** Runs `read` on each item, READERS at a time and at a polite pace. Returns the error that stopped it (Bandcamp asked to slow down, or keeps failing), or null. */
async function readEach(items, pacing, read) {
  const queue = [...items];
  let failures = 0;
  let stopped = null;
  async function worker() {
    while (queue.length && !stopped) {
      const item = queue.shift();
      try {
        await read(item);
        failures = 0;
      } catch (error) {
        const gone = error instanceof HttpError && error.status < 500;   // (that page only: Bandcamp answers)
        failures = gone ? 0 : failures + 1;
        if (error instanceof RateLimitedError || failures >= MAX_FAILURES) stopped = error;
      }
      if (queue.length) await politePause(pacing.delayMs);
    }
  }
  await Promise.all(Array.from({ length: READERS }, worker));
  return stopped;
}

/**
 * The albums of the artist, OWN_ALBUMS at most, as [{ labels, recs }]: those of their page, and those the search finds under the same name on other
 * pages (labels, a second page). One on another page counts only when that page says it is theirs, since the page of an artist also links to albums of
 * others, and when it shares a precise genre with their own, or a namesake would get in.
 */
async function readOwnAlbums(fetchFn, artist, pacing) {
  const options = httpOptions(pacing);
  const own = [];
  const home = new URL(artist.url).host;
  const read = (accepts = () => true) => async (url) => {
    const html = await fetchText(fetchFn, url, options);
    const labels = parseTagLabels(html);
    if (new URL(url).host !== home && !isBy(artist, { artistId: '', artist: albumArtist(html) })) return;
    if (accepts(labels)) own.push({ labels, recs: parseRecommendations(html) });
  };
  const titles = new Set();   // (the same album on two pages counts once)
  const titleOf = (url) => url.split('/').pop().replace(/-\d+$/, '');
  const firstOfTitle = (urls) => urls.filter((url) => !titles.has(titleOf(url)) && titles.add(titleOf(url)));
  const orSlowDown = (error) => { if (error instanceof RateLimitedError) throw error; return []; };

  const onPage = await fetchPage(fetchFn, new URL('/music', artist.url).href, options).then(parseMusicLinks).catch(orSlowDown);
  await politePause(pacing.delayMs);
  const elsewhere = (await searchAlbums(fetchFn, artist.name, options).catch(orSlowDown))
    .filter((album) => plainName(album.name) === plainName(artist.name) && !onPage.includes(album.url)).map((album) => album.url);
  await politePause(pacing.delayMs);
  const isHome = (url) => new URL(url).host === home;
  const mine = firstOfTitle([...onPage.filter(isHome), ...onPage.filter((url) => !isHome(url))]);
  let stopped = await readEach(mine.slice(0, OWN_PAGE_ALBUMS), pacing, read());
  if (!stopped && own.length < OWN_ENOUGH) stopped = await readEach(mine.slice(OWN_PAGE_ALBUMS, OWN_PAGE_ALBUMS + OWN_PAGE_MORE), pacing, read());
  const theirs = own.map(({ labels }) => labels);
  if (!stopped && own.length < OWN_ALBUMS) {
    // Nothing to compare with: only when their own page gave no album at all are the others taken by the name alone.
    stopped = await readEach(firstOfTitle(elsewhere).slice(0, OWN_ALBUMS - own.length), pacing, read((labels) => !theirs.length || sharesPreciseGenre(theirs, labels)));
  }
  if (stopped && !own.length) throw stopped;
  return own;
}

/** Reads the next batch of `related`. Returns { got: the albums that got in, stopped: the error that cut it short, or null }. */
async function readBatch(fetchFn, related, pacing, onRead = () => {}, size = BATCH_SIZE) {
  const stopped = await readEach(related.toRead().slice(0, size), pacing, async (album) => {
    try {
      const html = await fetchText(fetchFn, album.url, httpOptions(pacing));
      related.take(album.id, { tags: parseTags(html), recs: parseRecommendations(html), song: featuredSong(html, album.url) });
    } catch (error) {
      if (!(error instanceof RateLimitedError)) related.take(album.id, null);   // (one page that fails is not worth another try)
      throw error;
    } finally {
      onRead();
    }
  });
  return { got: related.settle(), stopped };
}

const listed = (state, list) => [...list.ids, ...(list.discover || [])].map((id) => state.pool[id]).filter(Boolean);

/** Puts albums in the pool, marked as of this list only (`related`: the other lists do not take them), and returns their ids. */
function addToPool(state, albums, extra) {
  for (const { id, title, artist, artistId, url, art, fans, tags, song } of albums) {
    state.pool[id] ||= { id, title, artist, artistId, url, art, fans, srcs: {}, tags, song: song || null, ...extra };
  }
  return albums.map((album) => album.id);
}
const addRelated = (state, albums) => addToPool(state, albums, { related: true });

// ---------------------------------------------------------------------------------------------------------------------
// "More in this style": the discover page, for an artist with few related albums
// ---------------------------------------------------------------------------------------------------------------------

/** True when the related albums ended and were too few, and the section is missing (it was never made, or the discover page did not answer). */
export const lacksStyle = (list) => Boolean(list.done && list.ids.length < MIN_RELATED && (list.discover === undefined || list.discoverFailed));

/**
 * Adds up to STYLE_COUNT albums to the section of `list`. The pairs of tags take turns, and the page of each album is read first: it must share
 * enough genres with the list (see styleMatches). Returns their ids; `list.discoverDone` when there is nothing more, `list.discoverFailed` when the
 * discover page did not answer.
 */
async function addStyle(fetchFn, state, list, related, pacing) {
  const allowed = mayShow(state);
  const profile = related.profile();
  if (!list.discoverMore) {
    const styles = related.styles();
    list.styles = styles.map((tags) => tags.join(' + '));
    list.discoverMore = { styles: styles.map((tags) => ({ tags: tags.map(discoverSlug), cursor: '*', queue: [] })), read: [] };
  }
  const { styles } = list.discoverMore;
  const read = new Set(list.discoverMore.read);
  const found = [];
  const titles = new Set(listed(state, list).map((album) => album.title.toLowerCase()));
  let answered = !styles.length;
  let stopped = null;

  /** The next albums worth reading, one of each pair in turn. */
  async function candidates(count) {
    const picks = [];
    const taken = [...listed(state, list), ...found];
    const usable = (album) => !read.has(album.id) && isBandcampUrl(album.url) && !isBy(list.artist, album) && !titles.has(album.title.toLowerCase()) && allowed(album);
    for (let any = true; any && picks.length < count && !stopped;) {
      any = false;
      for (const style of styles) {
        if (!style.queue.length && style.cursor && !stopped) {
          try {
            const page = await fetchDiscoverPage(fetchFn, style.tags, { ...httpOptions(pacing), slice: 'top', cursor: style.cursor });
            style.queue = page.albums.slice(0, STYLE_QUEUE_MAX);
            style.cursor = page.cursor === style.cursor ? null : page.cursor;
            answered = true;
          } catch (error) {
            stopped = error;
            break;
          }
          await politePause(pacing.delayMs);
        }
        while (style.queue.length && picks.length < count) {
          any = true;
          const album = style.queue.shift();
          if (!onePerArtist([album], [...taken, ...picks], usable).length) continue;
          read.add(album.id);
          titles.add(album.title.toLowerCase());
          picks.push(album);
          break;
        }
        any ||= Boolean(style.cursor);
      }
    }
    return picks;
  }

  for (let round = 0; round < STYLE_ROUNDS && found.length < STYLE_COUNT && !stopped; round++) {
    const next = await candidates(Math.max(STYLE_COUNT / 2, STYLE_COUNT - found.length));
    if (!next.length) break;
    const slow = await readEach(next, pacing, async (album) => {
      const html = await fetchText(fetchFn, album.url, httpOptions(pacing));
      const tags = parseTags(html);
      const matches = styleMatches(profile, tags);
      if (matches) found.push({ ...album, tags, song: featuredSong(html, album.url), matches });
    });
    stopped ||= slow;
  }
  const ids = addToPool(state, found.sort((a, b) => b.matches - a.matches), { discover: true });
  list.discover = [...(list.discover || []), ...ids];
  list.discoverMore.read = [...read].slice(-STYLE_READ_MAX);
  if (!answered || (stopped && !list.discover.length)) list.discoverFailed = true; else delete list.discoverFailed;
  if (!stopped && !styles.some((style) => style.queue.length || style.cursor)) list.discoverDone = true;
  markShown(state, ids);
  return ids;
}

// ---------------------------------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Builds today's list of an artist, { id, name, url }. When there is a list of another day, the search goes on from where that one stopped: what is
 * found now comes first, then what did not play from it. Once everything was found, the artist's own albums are read again, for what is new.
 */
export async function refreshArtist({ fetch: fetchFn, store, artist, now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const state = migrateState((await store.load()) || emptyState());
  const wanted = cleanArtist(artist);
  if (!wanted) return state;
  const today = todayKey(now);
  const before = state.artistLists[wanted.id];
  if (before && before.date === today) {
    if (knowsMore(wanted, before)) { before.artist = { ...before.artist, ...wanted }; await store.save(state); }
    return state;
  }
  rollShownOver(state, today);
  const status = { scope: 'list', mode: 'artist', artist: wanted };
  const finish = (patch) => store.setStatus({ running: false, ...status, ...patch });
  const report = createReporter(store, status);
  await report({ phase: PHASE.SIGNING_IN });
  try {
    await updateLibrary(fetchFn, state, report, pacing, now);
    await report({ phase: PHASE.ARTIST });
    const allowed = mayShow(state);
    const unheard = (ids = []) => ids.map((id) => state.pool[id]).filter((album) => album && allowed(album));
    const left = before ? unheard(before.ids) : [];
    const counts = (albums) => onePerArtist(albums, [], allowed).length;
    const related = createRelated(wanted, before && before.search);
    let stopped = null;
    if (!related.toRead().length) {
      try {
        const own = await readOwnAlbums(fetchFn, wanted, pacing);
        if (own.length || !before) related.setOwn(own);
      } catch (error) {
        if (!left.length) throw error;
        stopped = error;   // (what is left of the other day is a list too)
      }
    }

    const size = counts(left) >= FIRST_ENOUGH ? NEXT_DAY_READS : BATCH_SIZE;
    const got = [];
    const counted = () => counts([...got, ...left]);
    let done = 0;
    for (let batch = 0; !stopped && related.toRead().length; batch++) {
      if (batch >= (before ? 1 : FIRST_BATCHES) && counted() >= FIRST_ENOUGH) break;
      if (batch >= FIRST_MAX_BATCHES && counted()) break;
      if (batch >= FIRST_LAST_BATCH) break;
      const total = done + Math.min(size, related.toRead().length) + (batch || before ? 0 : BATCH_SIZE);
      const result = await readBatch(fetchFn, related, pacing, () => { done += 1; report.throttled({ phase: PHASE.RELATED, done, total }); }, size);
      got.push(...result.got);
      stopped = result.stopped;
    }
    const albums = onePerArtist([...related.order(got), ...left], [], allowed);
    if (stopped && !albums.length) throw stopped;   // (with something to show, the list is made and goes on from there later)

    const list = { date: today, made: now.getTime(), artist: wanted, ids: addRelated(state, albums), ...(!stopped && !related.toRead().length ? { done: true } : {}) };
    if (before && before.discover) {
      const section = onePerArtist(unheard(before.discover), albums).map((album) => album.id);
      const { styles, discoverMore, discoverDone, discoverFailed } = before;
      Object.assign(list, { styles, discoverMore, discover: section, ...(discoverDone ? { discoverDone } : {}), ...(discoverFailed ? { discoverFailed } : {}) });
    }
    const ranOut = list.done && list.ids.length < MIN_RELATED && list.discover && list.discover.length < STYLE_FEW && !list.discoverDone;
    if (lacksStyle(list) || ranOut) {
      await report({ phase: PHASE.STYLE });
      await addStyle(fetchFn, state, list, related, pacing);
    }
    if (!list.ids.length && !list.discover.length) {
      await finish({ error: before ? 'all_heard' : 'no_related' });
      return state;
    }
    list.search = related.dump();
    markShown(state, [...list.ids, ...(list.discover || [])]);
    state.artistLists[wanted.id] = list;
    forgetOldLists(state, today);
    await store.save(state);
    await finish({ finishedAt: Date.now() });
  } catch (error) {
    await finish({ error: errorCode(error) });
  }
  return state;
}

/**
 * More albums for the list of the artist `id`, without progress: up to `count`, at the end, from where the search stopped. What each batch finds is
 * saved at once. When the related albums end and are few, "More in this style" is made.
 * Returns the ids it added (none when there is nothing more, or Bandcamp asked to slow down).
 */
export async function extendArtist({ fetch: fetchFn, store, id, count = 1, now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const state = migrateState((await store.load()) || emptyState());
  const today = todayKey(now);
  const list = listFor(state, 'artist', [id], today);
  if (!list || !list.search || !state.owned) return [];
  rollShownOver(state, today);
  const added = [];
  const related = createRelated(list.artist, list.search);
  const keep = () => { list.search = related.dump(); return store.save(state); };
  try {
    let stopped = null;
    for (let batch = 0; batch < GROW_BATCHES && added.length < count && !stopped && related.toRead().length; batch++) {
      const result = await readBatch(fetchFn, related, pacing);
      stopped = result.stopped;
      const albums = onePerArtist(related.order(result.got), listed(state, list), mayShow(state, { ids: list.ids }));
      const ids = addRelated(state, albums);
      list.ids.push(...ids);
      added.push(...ids);
      markShown(state, ids);
      await keep();
    }
    if (!stopped && !related.toRead().length) list.done = true;
    if (!stopped && lacksStyle(list)) added.push(...await addStyle(fetchFn, state, list, related, pacing));
    await keep();
  } catch { /* what was found before stays in the list */ }
  return added;
}

/** "Load more albums" in "More in this style". Returns the ids it added. */
export async function moreStyle({ fetch: fetchFn, store, id, now = new Date(), tuning }) {
  const state = migrateState((await store.load()) || emptyState());
  const list = listFor(state, 'artist', [id], todayKey(now));
  if (!list || !list.search || !list.discover || !state.owned) return [];
  rollShownOver(state, todayKey(now));
  const ids = await addStyle(fetchFn, state, list, createRelated(list.artist, list.search), withDefaults(tuning));
  await store.save(state);
  return ids;
}

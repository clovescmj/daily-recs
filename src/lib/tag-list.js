// The list of a set of tags. It starts from two places at once, the user's own albums with the tags and the ones of Bandcamp's discover page, and
// follows the "you may also like" of every album that gets in. What the user likes only orders the list, it leaves nothing out. Like artist-list.js,
// it reads two pages at a time and keeps the search with the list, so that it goes on from where it stopped.
// Pure ES module like recommender.js: `store` and `fetch` come from outside.

import { DISCOVER_SLICES, RateLimitedError, featuredSong, fetchDiscoverPage, fetchText, isBandcampUrl, normalizeTag, parseRecommendations, parseTagLabels, parseTags } from './bandcamp.js';
import { PHASE, createReporter, discoverTags, errorCode, httpOptions, keepPool, politePause, rememberTags, updateLibrary, withDefaults } from './recommender.js';
import { readEach } from './artist-list.js';
import { onePerArtist } from './related.js';
import { createSourceWeigher, recordSourceRead, savedAlbumIds, tagName, tagsOfAlbum } from './taste-profile.js';
import { emptyState, forgetOldLists, listFor, migrateState, rollShownOver, tagListKey, todayKey } from './state.js';
import { groupBy, isTurnedDown, markShown, mayShow, shuffle, tagJudge, takeTurns } from './ranking.js';

const MAX_TAGS_PER_LIST = 5;
const BATCH_SIZE = 20;           // pages read at a time
const FIRST_SEEDS = 12;          // the user's albums with the tags read for a new list...
const GROW_SEEDS = 4;            // ...and with each batch after that
const FIRST_BATCHES = 2;         // a new list reads this many batches...
const FIRST_ENOUGH = 20;         // ...and goes on while it has fewer albums than this...
const FIRST_MAX_BATCHES = 5;     // ...up to this many
const GROW_BATCHES = 4;          // batches read each time a list grows...
const GROW_EMPTY_BATCHES = 10;   // ...or up to this many while nothing came
const FOUND_LOW = 10;            // fewer albums of the discover page than this waiting to be read: its next page is asked for...
const FOUND_PAGES = 3;           // ...up to this many pages at a time, since what is on them may be known already
const DISCOVER_TRIES = 2;        // a tag whose discover page does not answer this many times in a row is given up
const MAX_LINKED = 200;          // kept with a list: the albums not read yet, the most linked first...
const MAX_FOUND = 300;           // ...the ones of the discover page...
const MAX_LOOSE = 100;           // ...and the ones that only touch the tags: they are judged again as more albums are known

const slim = ({ id, title, artist, artistId, url, art, fans }) => ({ id, title, artist, artistId, url, art, fans });

/** Where Bandcamp's discover page is read from: each spelling of each tag, first in one order (best sellers or newest, at random) and then in the other. */
function discoverStarts(state, keys) {
  const spellings = keys.flatMap((key) => discoverTags(key, (state.tagLabels || {})[key]).map((tag) => ({ key, tag })));
  return shuffle([...DISCOVER_SLICES]).flatMap((slice) => spellings.map((start) => ({ ...start, slice, cursor: '*' })));
}

/**
 * The search for a set of tags. `saved` is what `dump()` gave before. An album goes through: linked or found (not read yet), read (`take`, with its
 * page), and then in, or loose (it has the tag as a detail among others). One without any of the tags is dropped, and nothing follows from it.
 */
export function createTagSearch(state, keys, saved) {
  const linked = new Map(((saved && saved.linked) || []).map((entry) => [entry.id, entry]));   // { ...album, srcs: the user's albums that point at it, by: how many of the list do }
  const found = new Map(((saved && saved.found) || []).map((entry) => [entry.id, entry]));     // { ...album, srcs, by, key: the tag it was found with }
  const loose = new Map(((saved && saved.loose) || []).map((entry) => [entry.id, entry]));
  const read = new Set((saved && saved.read) || []);
  const own = new Set((saved && saved.own) || []);           // addresses of the user's albums that were read
  const artists = new Set((saved && saved.artists) || []);   // of the albums that got in: one of each is enough
  const next = saved ? [...saved.next] : discoverStarts(state, keys);
  const judge = tagJudge(state, keys);
  const turnedDown = isTurnedDown(state, keys);

  /** False for an album there is no use in reading. One whose tags were read for another list, and are none of these, is not read again. */
  const worthReading = (album) => {
    if (!album.artist || !album.artistId || read.has(album.id) || artists.has(album.artistId) || !isBandcampUrl(album.url)) return false;
    const known = (state.tagCache || {})[album.id];
    return !known || judge.carries({ tags: known.t.split('|') });
  };

  /** An album that another one points at: one of the user's (`source`, its address) or one of the list. */
  function link(album, source = '') {
    if (!worthReading(album)) return;
    const entry = found.get(album.id) || linked.get(album.id) || { ...slim(album), srcs: {}, by: 0 };
    if (source) entry.srcs[source] = album.fans || 1; else entry.by += 1;
    if (!found.has(album.id)) linked.set(album.id, entry);
  }

  /** The albums of a page of the discover page, of the tag `key`. */
  function add(albums, key) {
    for (const album of shuffle([...albums])) {
      if (!worthReading(album) || found.has(album.id)) continue;
      found.set(album.id, { ...(linked.get(album.id) || { ...slim(album), srcs: {}, by: 0 }), key });
      linked.delete(album.id);
    }
  }

  const weight = (album) => Object.keys(album.srcs).length * 2 + album.by;
  const byWeight = () => [...linked.values()].filter(worthReading).sort((a, b) => weight(b) - weight(a));
  const inTurns = () => { const albums = [...found.values()].filter(worthReading); return takeTurns(groupBy(albums, ({ key }) => key), albums.length); };
  /** The albums to read next: one that others point at, the most linked first, and one of the discover page, in turn. */
  const toRead = () => { const queues = [byWeight(), inTurns()]; return takeTurns(queues, queues[0].length + queues[1].length); };

  /** An album that was read: { tags, recs, song } of its page (nothing when the page is gone). */
  function take(id, page) {
    const album = linked.get(id) || found.get(id);
    linked.delete(id);
    found.delete(id);
    read.add(id);
    if (album && page && judge.carries(page) && !turnedDown(album)) loose.set(id, { ...slim(album), srcs: album.srcs, tags: page.tags, song: page.song, recs: page.recs });
  }

  /** After a batch was read: the albums that get in now. What they point at is to be read. */
  function settle() {
    const { fits } = tagJudge(state, keys);   // (how tags go together is known better now)
    const got = [...loose.values()].filter(fits);
    for (const album of got) { loose.delete(album.id); artists.add(album.artistId); }
    for (const { recs = [] } of got) for (const rec of recs) link(rec);
    return got;
  }

  /** What is kept with the list. */
  const dump = () => ({
    linked: byWeight().slice(0, MAX_LINKED), found: inTurns().slice(0, MAX_FOUND), loose: [...loose.values()].slice(-MAX_LOOSE).map(({ recs, ...album }) => album),
    read: [...read], own: [...own], artists: [...artists], next,
  });

  return { link, add, toRead, take, settle, dump, next, own, waiting: () => inTurns().length };
}

/**
 * The user's albums that carry any of the tags, in the order they are read: the ones with more of them first (wherever they are among
 * the album's tags: Bandcamp gives them in alphabetical order). Among equals, those not read yet come first and then those read longest ago:
 * a big genre has far more albums than a list reads, and in a fixed order every list would start from the same ones. With several tags
 * they take turns, or the bigger one would leave no room for the albums of the others. `read`: the ones this list read already.
 */
function seedsFor(state, keys, read) {
  const wanted = new Set(keys);
  const own = new Set((state.owned.sources || []).map((source) => source.url));
  const liked = savedAlbumIds(state).map((id) => state.pool[id]).filter((album) => album && !own.has(album.url)) // the Liked list counts as the user's own albums
    .map((album) => ({ url: album.url, title: album.title, artist: album.artist }));
  const seeds = shuffle([...(state.owned.sources || []), ...liked])
    .filter((source) => isBandcampUrl(source.url) && !read.has(source.url))
    .map((source) => {
      const matching = tagsOfAlbum(state, source.url).map(normalizeTag).filter((tag) => wanted.has(tag));
      return { source, genre: matching[0], matches: matching.length, readAt: state.sampled[source.url] || 0 };
    })
    .filter(({ matches }) => matches > 0)
    .sort((a, b) => b.matches - a.matches || a.readAt - b.readAt);
  return groupBy(seeds, ({ matches }) => matches)
    .flatMap((group) => takeTurns(groupBy(group, ({ genre }) => genre), group.length))
    .map(({ source }) => source);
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

// ---------------------------------------------------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------------------------------------------------

/** Reads what the next `count` albums of the user with the tags point at. Returns the error that cut it short, or null. */
function readOwn(fetchFn, state, keys, search, pacing, now, count, onRead) {
  const weigh = createSourceWeigher(state);
  return readEach(seedsFor(state, keys, search.own).slice(0, count), pacing, async (source) => {
    try {
      const html = await fetchText(fetchFn, source.url, httpOptions(pacing));
      recordSourceRead(state, source.url, parseTagLabels(html), weigh(source.url));   // (its tags, and once its share of the taste profile)
      state.sampled[source.url] = now;
      for (const rec of parseRecommendations(html)) search.link(rec, source.url);
    } catch (error) {
      if (!(error instanceof RateLimitedError)) search.own.add(source.url);   // (a page that fails is not worth another try today)
      throw error;
    } finally {
      onRead();
    }
    search.own.add(source.url);
  });
}

/** Asks for the next `count` pages of the discover page, each tag in turn. Returns the error when Bandcamp asked to slow down, or null. */
async function readDiscoverPages(fetchFn, search, pacing, count) {
  for (let i = 0; i < count && search.next.length; i += 1) {
    const place = search.next[0];
    try {
      const page = await fetchDiscoverPage(fetchFn, place.tag, { ...httpOptions(pacing), slice: place.slice, cursor: place.cursor });
      search.next.shift();
      if (page.cursor && page.cursor !== place.cursor) search.next.push({ key: place.key, tag: place.tag, slice: place.slice, cursor: page.cursor });
      search.add(page.albums, place.key);
    } catch (error) {
      if (error instanceof RateLimitedError) return error;
      search.next.shift();
      const tries = (place.tries || 0) + 1;
      if (tries < DISCOVER_TRIES) search.next.push({ ...place, tries });
    }
    await politePause(pacing.delayMs);
  }
  return null;
}

/** Reads the next batch of albums, asking the discover page for more when few of its albums are left. Returns { got: the albums that got in, stopped }. */
async function readBatch(fetchFn, state, search, pacing, onRead = () => {}) {
  for (let page = 0; page < FOUND_PAGES && search.next.length && search.waiting() < FOUND_LOW; page += 1) {
    const stopped = await readDiscoverPages(fetchFn, search, pacing, 1);
    if (stopped) return { got: [], stopped };
  }
  const stopped = await readEach(search.toRead().slice(0, BATCH_SIZE), pacing, async (album) => {
    try {
      const html = await fetchText(fetchFn, album.url, httpOptions(pacing));
      const page = { tags: parseTags(html), recs: parseRecommendations(html), song: featuredSong(html, album.url) };
      rememberTags(state, { id: album.id, ...page });
      search.take(album.id, page);
    } catch (error) {
      if (!(error instanceof RateLimitedError)) search.take(album.id, null);
      throw error;
    } finally {
      onRead();
    }
  });
  return { got: search.settle(), stopped };
}

const canGoOn = (state, keys, search) => search.next.length > 0 || search.toRead().length > 0 || seedsFor(state, keys, search.own).length > 0;

/**
 * The albums of `got` that the list may show, in the order they go in: best first, and at the end what another list showed today. They are put in the
 * pool, marked as of this list only (`related`: the other lists do not take them). Returns their ids.
 */
function choose(state, keys, got, ids = []) {
  const seen = new Set(state.shownToday || []);
  const allowed = mayShow(state, { ids, keys });
  const order = tagJudge(state, keys).order(got.filter(allowed));   // (what the list may not show would take the turns of its tag)
  const albums = onePerArtist([...order.filter(({ id }) => !seen.has(id)), ...order.filter(({ id }) => seen.has(id))],
    ids.map((id) => state.pool[id]).filter(Boolean), allowed);
  for (const { srcs, tags, song, ...album } of albums) {
    const card = (state.pool[album.id] ||= { ...slim(album), srcs, related: true });
    card.tags ||= tags;
    if (card.song === undefined) card.song = song || null;
  }
  return albums.map(({ id }) => id);
}

const cleanKeys = (tags) => [...new Set((tags || []).map(normalizeTag).filter(Boolean))].slice(0, MAX_TAGS_PER_LIST).sort();

// ---------------------------------------------------------------------------------------------------------------------
// The list
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Builds today's list for a set of tags. `labels`: what the user typed for each; `force`: again, when there is one of today already. When Bandcamp asks
 * to slow down the list is made with what was found, and grows later; with nothing found the status says so, and the run is tried again.
 */
export async function refreshTags({ fetch: fetchFn, store, tags, labels: typed = {}, force = false, now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const keys = cleanKeys(tags);
  const state = migrateState((await store.load()) || emptyState());
  if (!keys.length) return state;
  rememberTypedLabels(state, keys, typed);
  const today = todayKey(now);
  rollShownOver(state, today);
  if (!force && listFor(state, 'tags', keys, today)) return state;

  const status = { scope: 'list', mode: 'tags', tagLabels: keys.map((key) => tagName(state, key)), tags: keys };
  const finish = (patch) => store.setStatus({ running: false, ...status, ...patch });
  const report = createReporter(store, status);
  await report({ phase: PHASE.SIGNING_IN });
  try {
    await updateLibrary(fetchFn, state, report, pacing, now);
    if (!listFor(state, 'best', [], today) && !listFor(state, 'surprise', [], today)) keepPool(state, today);   // (their leftovers are what those lists grow from)
    const search = createTagSearch(state, keys);
    await report({ phase: PHASE.DISCOVERING });
    let stopped = await readDiscoverPages(fetchFn, search, pacing, search.next.length / DISCOVER_SLICES.length);
    const answered = search.waiting() > 0 || search.next.every(({ tries }) => !tries);

    const got = [];
    const counted = () => onePerArtist(got, [], mayShow(state, { keys })).length;
    const seeds = Math.min(FIRST_SEEDS, seedsFor(state, keys, search.own).length);
    let done = 0;
    const onRead = (total) => () => { done += 1; report.throttled({ phase: PHASE.SAMPLING, done: Math.min(done, total), total }); };
    if (!stopped && seeds) stopped = await readOwn(fetchFn, state, keys, search, pacing, now.getTime(), seeds, onRead(seeds + FIRST_BATCHES * BATCH_SIZE));
    for (let batch = 0; !stopped && batch < FIRST_MAX_BATCHES && canGoOn(state, keys, search); batch += 1) {
      if (batch >= FIRST_BATCHES && counted() >= FIRST_ENOUGH) break;
      const result = await readBatch(fetchFn, state, search, pacing, onRead(done + Math.max(1, FIRST_BATCHES - batch) * BATCH_SIZE));
      got.push(...result.got);
      stopped = result.stopped;
    }
    await store.save(state);   // (what was learned is kept even if nothing comes out of this list)

    const ids = choose(state, keys, got);
    if (stopped && !ids.length) throw stopped;
    if (!ids.length) {
      await finish({ error: answered ? 'no_seeds' : "Bandcamp's discover page did not answer. Try again in a few minutes." });
      return state;
    }
    markShown(state, ids);
    state.tagLists[tagListKey(keys)] = { date: today, ids, tags: keys, search: search.dump(), ...(!stopped && !canGoOn(state, keys, search) ? { done: true } : {}) };
    forgetOldLists(state, today);
    await store.save(state);
    await finish({ finishedAt: Date.now() });
  } catch (error) {
    await finish({ error: errorCode(error) });
  }
  return state;
}

/**
 * More albums for the list of `tags`, without progress: up to about `count`, at the end, from where the search stopped. What each batch finds is saved
 * at once, so the page can show it. When there is nothing left to read, neither from the links nor on the discover page, the list is `done`.
 * Returns the ids it added (none when there is nothing more, or Bandcamp asked to slow down).
 */
export async function extendTags({ fetch: fetchFn, store, tags, count = 1, now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const keys = cleanKeys(tags);
  const state = migrateState((await store.load()) || emptyState());
  const today = todayKey(now);
  const list = listFor(state, 'tags', keys, today);
  if (!list || !state.owned || list.done) return [];
  rollShownOver(state, today);
  const search = createTagSearch(state, keys, list.search);
  const added = [];
  try {
    let stopped = null;
    for (let batch = 0; batch < (added.length ? GROW_BATCHES : GROW_EMPTY_BATCHES) && added.length < count && !stopped && canGoOn(state, keys, search); batch += 1) {
      stopped = await readOwn(fetchFn, state, keys, search, pacing, now.getTime(), GROW_SEEDS, () => {});
      if (!stopped) {
        const result = await readBatch(fetchFn, state, search, pacing);
        stopped = result.stopped;
        const ids = choose(state, keys, result.got, list.ids);
        list.ids.push(...ids);
        added.push(...ids);
        markShown(state, ids);
      }
      list.search = search.dump();
      await store.save(state);
    }
    if (!stopped && !canGoOn(state, keys, search)) { list.done = true; await store.save(state); }
  } catch { /* what was found before stays in the list */ }
  return added;
}

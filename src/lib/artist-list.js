// The list "Related to {artist}": reads what related.js needs from Bandcamp, two pages at a time, and keeps the result in the state.
// Pure ES module like recommender.js: `store` and `fetch` come from outside.

import {
  RateLimitedError, HttpError, albumArtist, cleanArtist, featuredSong, fetchPage, fetchText, parseCatalog, parseMusicLinks, parseRecommendations, parseTagLabels, parseTags, searchAlbums,
} from './bandcamp.js';
import { BATCH_SIZE, SOURCE_BATCH, createRelated, isBy, isNobody, onePerArtist, plainName, sharesPreciseGenre } from './related.js';
import { PHASE, createReporter, errorCode, httpOptions, politePause, updateLibrary, withDefaults } from './recommender.js';
import { emptyState, forgetOldLists, isFinished, knowsMore, listFor, migrateState, rollShownOver, todayKey } from './state.js';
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
const GROW_EMPTY_BATCHES = 10;   // ...or up to this many while nothing came: far from the artist many are read for each one that gets in
const OTHER_ALBUMS = 3;          // other albums read of each related artist...
const OTHER_OWN_ALBUMS = 10;     // ...and of the artist
const LABEL_NAMES = 3;           // a page whose albums are mostly by others, this many at least, is of a label
const LABEL_FIRST = 12;          // albums of a label read for a new list...
const LABEL_OUTSIDE = 6;         // ...and the albums from outside it needs to have, or it would open with the label alone
const LABEL_BATCH = 8;           // ...and each time it grows
const MAX_CATALOG = 200;         // albums of a label kept to be read

/** Runs `read` on each item, READERS at a time and at a polite pace. Returns the error that stopped it (Bandcamp asked to slow down, or keeps failing), or null. */
export async function readEach(items, pacing, read) {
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

const titleOf = (url) => url.split('/').pop().replace(/-\d+$/, '');
/** One address for each album: the same one is on two pages at times. `titles`: the ones seen so far. */
const firstOfTitle = (urls, titles) => urls.filter((url) => !titles.has(titleOf(url)) && titles.add(titleOf(url)));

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
  const orSlowDown = (error) => { if (error instanceof RateLimitedError) throw error; return []; };

  const page = await fetchPage(fetchFn, new URL('/music', artist.url).href, options).catch((error) => { orSlowDown(error); return null; });
  const catalog = page ? parseCatalog(page) : [];
  if (isLabelPage(artist, catalog)) return { own: [], ofLabel: catalog };
  const onPage = page ? parseMusicLinks(page) : [];
  await politePause(pacing.delayMs);
  const elsewhere = (await searchAlbums(fetchFn, artist.name, options).catch(orSlowDown))
    .filter((album) => plainName(album.name) === plainName(artist.name) && !onPage.includes(album.url)).map((album) => album.url);
  await politePause(pacing.delayMs);
  const isHome = (url) => new URL(url).host === home;
  const mine = firstOfTitle([...onPage.filter(isHome), ...onPage.filter((url) => !isHome(url))], titles);
  let stopped = await readEach(mine.slice(0, OWN_PAGE_ALBUMS), pacing, read());
  if (!stopped && own.length < OWN_ENOUGH) stopped = await readEach(mine.slice(OWN_PAGE_ALBUMS, OWN_PAGE_ALBUMS + OWN_PAGE_MORE), pacing, read());
  const theirs = own.map(({ labels }) => labels);
  if (!stopped && own.length < OWN_ALBUMS) {
    // Nothing to compare with: only when their own page gave no album at all are the others taken by the name alone.
    stopped = await readEach(firstOfTitle(elsewhere, titles).slice(0, OWN_ALBUMS - own.length), pacing, read((labels) => !theirs.length || sharesPreciseGenre(theirs, labels)));
  }
  if (stopped && !own.length) throw stopped;
  return { own, ofLabel: null };
}

/** True for the page of a label: most of its albums are of others, and of several. Many labels have the account of an artist, so the search does not say it. */
function isLabelPage(owner, albums) {
  const others = albums.map(({ artist }) => artist).filter((artist) => artist && !isNobody(artist) && !isBy(owner, { artistId: '', artist }));
  return new Set(others.map(plainName)).size >= LABEL_NAMES && others.length * 2 > albums.length;
}

/** One album of each artist of a label, as far as the page names them, in an order whose start already goes over the whole catalog (the page has the newest first). */
function catalogOf(label, albums, usable) {
  const names = new Set([plainName(label.name)]);
  const mates = albums.filter((album) => {
    const name = plainName(album.artist);
    if (isNobody(name) || names.has(name) || (name && !usable(album))) return false;
    if (name) names.add(name);
    return true;
  });
  const step = Math.max(1, Math.ceil(mates.length / LABEL_FIRST));
  return Array.from({ length: step }, (_, start) => mates.filter((_album, i) => i % step === start)).flat().slice(0, MAX_CATALOG);
}

const readCatalog = async (fetchFn, label, pacing, usable) => catalogOf(label, parseCatalog(await fetchPage(fetchFn, new URL('/music', label.url).href, httpOptions(pacing))), usable);

/**
 * Reads the next `size` albums of `catalog`, and takes them out of it. Returns { mates: the albums of its artists, for the list, read: [{ labels, recs }],
 * stopped }. The ones of the label itself and the compilations only say what it is like.
 */
async function readMates(fetchFn, label, catalog, pacing, size) {
  const mates = [];
  const read = [];
  const taken = (album) => catalog.splice(catalog.indexOf(album), 1);
  const stopped = await readEach(catalog.slice(0, size), pacing, async (album) => {
    let html;
    try {
      html = await fetchText(fetchFn, album.url, httpOptions(pacing));
    } catch (error) {
      if (!(error instanceof RateLimitedError)) taken(album);
      throw error;
    }
    taken(album);
    read.push({ labels: parseTagLabels(html), recs: parseRecommendations(html) });
    const artist = album.artist || albumArtist(html);
    if (artist && !isNobody(artist) && plainName(artist) !== plainName(label.name)) mates.push({ ...album, artist, fans: 0, tags: parseTags(html), song: featuredSong(html, album.url) });
  });
  return { mates, read, stopped };
}

/** One of each in turn, the first of `a` first; when one ends, the rest of the other. */
const alternate = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [a[i], b[i]]).flat().filter(Boolean);
const homeOf = (artist) => (artist.label ? artist.id : '');
/** The albums of a label's artists and the ones from outside, in turns. What the list may not show leaves first, or it would take the turn of another. */
const inTurns = (mates, albums, ...rules) => alternate(onePerArtist(mates, ...rules), onePerArtist(albums, ...rules));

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

/**
 * The links ended: the other albums of the closest artists of the list (and those of the artist that were left out) are read, only for what they
 * link to. Each one is of who it should be: the page of a label has albums of others. Returns the same as readBatch.
 */
async function readSources(fetchFn, artist, related, pacing) {
  const options = httpOptions(pacing);
  const stopped = await readEach(related.nextSources().slice(0, SOURCE_BATCH), pacing, async (source) => {
    try {
      const own = source.id === artist.id;
      const links = parseMusicLinks(await fetchPage(fetchFn, new URL('/music', source.url).href, options));
      const albums = firstOfTitle(links, new Set([titleOf(source.url)])).slice(own ? OWN_PAGE_ALBUMS : 0);
      for (const url of albums.slice(0, own ? OTHER_OWN_ALBUMS : OTHER_ALBUMS)) {
        await politePause(pacing.delayMs);
        const html = await fetchText(fetchFn, url, options);
        if (isBy(source, { artistId: '', artist: albumArtist(html) })) for (const rec of parseRecommendations(html)) related.link(rec, source.id);
      }
    } catch (error) {
      if (!(error instanceof RateLimitedError)) related.sourceRead(source.id);
      throw error;
    }
    related.sourceRead(source.id);
  });
  return { got: related.settle(), stopped };
}

/** Whether there is still something to read. */
const canGoOn = (related) => related.toRead().length > 0 || related.nextSources().length > 0;

/** One step of the search: the links first, then the other albums of who is on the list. */
const readNext = (fetchFn, artist, related, pacing, onRead, size) => (related.toRead().length
  ? readBatch(fetchFn, related, pacing, onRead, size) : readSources(fetchFn, artist, related, pacing));

/** The search of a list goes on. One made before the other albums of the artists were read has none of them noted: they come from its albums. */
function resume(state, artist, saved, ids) {
  const related = createRelated(artist, saved);
  if (saved && !saved.sources) {
    related.addSource(ownSource(artist));
    for (const id of ids) if (state.pool[id]) related.addSource(state.pool[id]);
  }
  return related;
}
const ownSource = (artist) => ({ artistId: artist.id, artist: artist.name, url: artist.url, points: 1000 });   // (before any other)

const listed = (state, list) => list.ids.map((id) => state.pool[id]).filter(Boolean);

/** Puts albums in the pool, marked as of this list only (`related`: the other lists do not take them), and returns their ids. */
function addRelated(state, albums) {
  for (const { id, title, artist, artistId, url, art, fans, tags, song } of albums) {
    state.pool[id] ||= { id, title, artist, artistId, url, art, fans, srcs: {}, tags, song: song || null, related: true };
  }
  return albums.map((album) => album.id);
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
  if (before && before.date === today && before.ids.length) {   // (one of an older version may have had only its second section, now gone)
    if (knowsMore(wanted, before)) { before.artist = { ...before.artist, ...wanted }; await store.save(state); }
    return state;
  }
  rollShownOver(state, today);
  if (before && before.artist && before.artist.label) wanted.label = true;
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
    const counts = (albums) => onePerArtist(albums, [], allowed, homeOf(wanted)).length;
    const related = before ? resume(state, wanted, before.search, before.ids) : createRelated(wanted);
    const catalog = [...((before && before.search && before.search.catalog) || [])];
    const mates = [];   // of a label: the albums of its own artists
    let stopped = null;
    if (!canGoOn(related) && !catalog.length) {
      try {
        if (!wanted.label) {
          const { own, ofLabel } = await readOwnAlbums(fetchFn, wanted, pacing);
          if (ofLabel) { wanted.label = true; catalog.push(...catalogOf(wanted, ofLabel, allowed)); } else if (own.length || !before) { related.setOwn(own); related.addSource(ownSource(wanted)); }
        }
        else catalog.push(...await readCatalog(fetchFn, wanted, pacing, allowed));
      } catch (error) {
        if (!left.length) throw error;
        stopped = error;   // (what is left of the other day is a list too)
      }
    } else if (before && !wanted.label) {   // (the page of a small label was once taken for an artist's: the list becomes one of a label)
      const page = await fetchPage(fetchFn, new URL('/music', wanted.url).href, httpOptions(pacing)).catch(() => null);
      const albums = page ? parseCatalog(page) : [];
      if (isLabelPage(wanted, albums)) { wanted.label = true; catalog.push(...catalogOf(wanted, albums, allowed)); }
    }

    if (wanted.label && !stopped) {
      const result = await readMates(fetchFn, wanted, catalog, pacing, before ? LABEL_BATCH : LABEL_FIRST);
      mates.push(...result.mates);
      if (before && before.search && before.search.own.length) related.follow(result.read); else related.setOwn(result.read);
      stopped = result.stopped;
    }

    const size = counts(left) >= FIRST_ENOUGH ? NEXT_DAY_READS : BATCH_SIZE;
    const got = [];
    // (of a label, only the albums from outside count here: its own would be enough by themselves)
    const inside = wanted.label ? [...mates, ...left.filter((album) => album.artistId === wanted.id)] : [];
    const counted = () => counts([...inside, ...got, ...left]) - counts(inside);
    const enough = wanted.label ? LABEL_OUTSIDE : FIRST_ENOUGH;
    let done = 0;
    for (let batch = 0; !stopped && canGoOn(related); batch++) {
      if (batch >= (before ? 1 : FIRST_BATCHES) && counted() >= enough) break;
      if (batch >= FIRST_MAX_BATCHES && counted()) break;
      if (batch >= FIRST_LAST_BATCH) break;
      const total = done + Math.min(size, related.toRead().length) + (batch || before ? 0 : BATCH_SIZE);
      const result = await readNext(fetchFn, wanted, related, pacing, () => { done += 1; report.throttled({ phase: PHASE.RELATED, done, total }); }, size);
      got.push(...result.got);
      stopped = result.stopped;
    }
    const over = !stopped && !canGoOn(related) && !catalog.length;
    const albums = onePerArtist([...inTurns(mates, related.order(got), [], allowed, homeOf(wanted)), ...left, ...(over ? related.order(related.nearly()) : [])], [], allowed, homeOf(wanted));
    if (stopped && !albums.length) throw stopped;   // (with something to show, the list is made and goes on from there later)

    const list = { date: today, made: now.getTime(), artist: wanted, ids: addRelated(state, albums), ...(over ? { done: true } : {}) };
    if (!list.ids.length) {
      await finish({ error: before ? 'all_heard' : 'no_related' });
      return state;
    }
    list.search = { ...related.dump(), ...(wanted.label ? { catalog } : {}) };
    markShown(state, list.ids);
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
 * saved at once. When there is nothing left to read, the ones that almost got in come last, and the list is `done`.
 * Returns the ids it added (none when there is nothing more, or Bandcamp asked to slow down).
 */
export async function extendArtist({ fetch: fetchFn, store, id, count = 1, now = new Date(), tuning }) {
  const pacing = withDefaults(tuning);
  const state = migrateState((await store.load()) || emptyState());
  const today = todayKey(now);
  const list = listFor(state, 'artist', [id], today);
  if (!list || !list.search || !state.owned) return [];
  rollShownOver(state, today);
  if (isFinished(list)) return [];
  const added = [];
  const related = resume(state, list.artist, list.search, list.ids);
  for (const key of ['done', 'styles', 'discover', 'discoverMore', 'discoverDone', 'discoverFailed']) delete list[key];   // (a list that an older version ended)
  const catalog = [...(list.search.catalog || [])];
  const keep = () => { list.search = { ...related.dump(), ...(list.artist.label ? { catalog } : {}) }; return store.save(state); };
  const add = (albums, mates = []) => {
    const rules = [listed(state, list), mayShow(state, { ids: list.ids }), homeOf(list.artist)];
    const ids = addRelated(state, onePerArtist(inTurns(mates, related.order(albums), ...rules), ...rules));
    list.ids.push(...ids);
    added.push(...ids);
    markShown(state, ids);
  };
  try {
    let stopped = null;
    for (let batch = 0; batch < (added.length ? GROW_BATCHES : GROW_EMPTY_BATCHES) && added.length < count && !stopped && (canGoOn(related) || catalog.length); batch++) {
      const ofLabel = catalog.length ? await readMates(fetchFn, list.artist, catalog, pacing, LABEL_BATCH) : { mates: [], read: [], stopped: null };
      related.follow(ofLabel.read);
      const result = !ofLabel.stopped && canGoOn(related) ? await readNext(fetchFn, list.artist, related, pacing) : { got: [], stopped: null };
      stopped = ofLabel.stopped || result.stopped;
      add(result.got, ofLabel.mates);
      await keep();
    }
    if (!stopped && !canGoOn(related) && !catalog.length) { add(related.nearly()); list.done = true; }
    await keep();
  } catch { /* what was found before stays in the list */ }
  return added;
}

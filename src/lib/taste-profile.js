import { isBandcampUrl, normalizeTag } from './bandcamp.js';
import { genreName, isKnownGenre } from './genres.js';
import { isPlace } from './places.js';
import { hashSource } from './taste-sync.js';

// What the user's library says about their taste: how much each of their albums counts, and a weighted profile of the
// genre tags found on them. Pure functions over the persisted state.

// Buying and saving both show interest; saving is a little lower (many saved albums are never bought), and recent
// items say more about the current taste than old ones.
const KIND_WEIGHT = Object.freeze({ collection: 1, wishlist: 0.85 });
const LIKED_BONUS = 1.5;        // albums liked in the extension are the strongest signal
const WISHLISTED_BONUS = 1.2;   // ...and so, a little less, are the ones the user put in the wishlist from there
const OTHER_SOURCE = 0.5;       // an album that is not the user's (read one step beyond their own, see recommender.js) counts half
const RECENCY_FLOOR = 0.75;            // the oldest item still counts 75% as much as the newest
const MAX_TASTE_TAGS = 300;

/** Ids of the albums that have a track in the Liked list. */
export const savedAlbumIds = (state) => [...new Set((state.saved || []).map((entry) => entry.id))];

/** Returns `weigh(url)`: how much a source album counts (1 = a recent purchase). Built once per run/ranking. */
export function createSourceWeigher(state) {
  const base = new Map();
  for (const source of (state.owned && state.owned.sources) || []) {
    const kindWeight = KIND_WEIGHT[source.kind] ?? 1;
    base.set(source.url, kindWeight * (RECENCY_FLOOR + (1 - RECENCY_FLOOR) * (source.recent ?? 1)));
  }
  const urlsOf = (ids) => new Set((ids || []).map((id) => state.pool && state.pool[id] && state.pool[id].url).filter(Boolean));
  const likedUrls = urlsOf([...(state.liked || []), ...savedAlbumIds(state)]); // the Liked list weighs like the old likes did
  const wishlistedUrls = urlsOf(state.wishlisted);
  return (url) => {
    if (likedUrls.has(url)) return (base.get(url) ?? 1) * LIKED_BONUS;
    if (wishlistedUrls.has(url)) return (base.get(url) ?? 1) * WISHLISTED_BONUS;
    return base.get(url) ?? OTHER_SOURCE;
  };
}

const MERGED = /[#,;/]/;

/**
 * Tags stored before the reader learned to split lists ("punk#ebm#lofi") and to ignore places: each list becomes its own tags
 * (the weight of the taste profile is shared among them) and places are dropped, in the albums, the labels, the profile and the cache.
 * Safe to run on every load.
 */
export function splitMergedTags(state) {
  const pieces = (key) => (MERGED.test(key) ? key.split(MERGED).map(normalizeTag).filter((piece) => piece.length >= 2) : [key]).filter((piece) => !isPlace(piece));
  const rewrite = (stored) => [...new Set(stored.split('|').flatMap(pieces))].join('|');
  for (const [hash, stored] of Object.entries(state.albumTags || {})) if (stored && (MERGED.test(stored) || stored.split('|').some(isPlace))) state.albumTags[hash] = rewrite(stored);
  for (const entry of Object.values(state.tagCache || {})) if (entry && entry.t && (MERGED.test(entry.t) || entry.t.split('|').some(isPlace))) entry.t = rewrite(entry.t);
  const labels = (state.tagLabels ||= {});
  const taste = (state.tasteTags ||= {});
  for (const key of Object.keys(taste)) {
    if (MERGED.test(key)) {
      const parts = pieces(key);
      for (const part of parts) taste[part] = Math.round(((taste[part] || 0) + taste[key] / parts.length) * 1000) / 1000;
      delete taste[key];
    } else if (isPlace(key)) delete taste[key];
  }
  for (const key of Object.keys(labels)) if (MERGED.test(key) || isPlace(key)) delete labels[key];
  for (const stored of Object.values(state.albumTags || {})) for (const key of stored ? stored.split('|') : []) if (!labels[key]) labels[key] = key;
}

/** Merges spellings of the same tag that were stored before they were normalised ("e.b.m" + "ebm"). */
export function normalizeTasteTags(state) {
  const merged = {};
  for (const [tag, weight] of Object.entries(state.tasteTags || {})) {
    const key = normalizeTag(tag);
    merged[key] = Math.round(((merged[key] || 0) + weight) * 1000) / 1000;
  }
  state.tasteTags = merged;
}

/**
 * How much of the user's library has this tag, from 0 to 1 (the tag's weight over the number of albums read). Used to keep a
 * list in proportion to the user's taste: a genre that is 5% of their library should not be 25% of the list.
 */
export function tagShare(state, tag) {
  const weight = (state.tasteTags || {})[tag] || 0;
  const albumsRead = Math.max(30, Object.keys(state.sampled || {}).length * 0.9);
  return Math.min(1, weight / albumsRead);
}

/** Adds the tags of one source album to the profile (each source is counted once, when it is first read). */
export function addTasteTags(state, tags, weight) {
  if (!tags.length) return;
  const profile = (state.tasteTags ||= {});
  for (const tag of tags) profile[tag] = Math.round(((profile[tag] || 0) + weight) * 1000) / 1000;
  const entries = Object.entries(profile);
  if (entries.length > MAX_TASTE_TAGS) {
    state.tasteTags = Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, MAX_TASTE_TAGS));
  }
}

/**
 * How close an album's tags are to the user's taste: cosine similarity between the album (tags as 1/0) and the weighted
 * profile, from 0 to 1. Returns null when there is nothing to compare (no tags, or no profile yet).
 */
export function tagFit(state, rawTags) {
  const profile = state.tasteTags;
  if (!profile || !rawTags || !rawTags.length) return null;
  const tags = rawTags.map(normalizeTag).filter((tag) => !GENERIC_GENRES.has(tag)); // "electronic" says nothing about which album fits
  if (!tags.length) return null;
  let norm = 0;
  for (const [tag, weight] of Object.entries(profile)) if (!GENERIC_GENRES.has(tag)) norm += weight * weight;
  if (!norm) return null;
  let dot = 0;
  for (const tag of tags) dot += profile[tag] || 0;
  return dot / (Math.sqrt(tags.length) * Math.sqrt(norm));
}

// ---------------------------------------------------------------------------------------------------------------------
// Which of the user's own albums have which tags (so a list can start from "my metal albums").
// state.albumTags: hashed album url -> "tag|tag|tag" ("" when the page has no tags). Only albums that were read are in it.
// state.tagLabels: tag key -> readable name, as artists write it ("post-punk" for the key "postpunk").
// ---------------------------------------------------------------------------------------------------------------------

/** How well a spelling reads: separate words ("zolo wave") over joined ones ("zolowave"), and plain letters ("ebm") over the rest ("e.b.m"). */
const clarity = (label) => (!/^[a-z0-9 -]+$/.test(label) ? 0 : /[a-z0-9]{2}[ -]+[a-z0-9]{2}/.test(label) ? 2 : 1);

/** The name of a tag on the page: one spelling for a known genre, and for any other tag the one the user's albums (or the user) gave it. */
export const tagName = (state, key) => genreName(key) || ((state && state.tagLabels) || {})[key] || key;

/** Remembers the tags of one of the user's albums. `tags` is the result of parseTagLabels. */
export function recordAlbumTags(state, url, tags) {
  (state.albumTags ||= {})[hashSource(url)] = tags.map((tag) => tag.key).join('|');
  const labels = (state.tagLabels ||= {});
  for (const { key, label } of tags) {
    const better = labels[key] ? clarity(label) - clarity(labels[key]) : 1;
    if (better > 0 || (better === 0 && label.length < labels[key].length)) labels[key] = label;
  }
}

export const tagsOfAlbum = (state, url) => {
  const stored = (state.albumTags || {})[hashSource(url)];
  return stored ? stored.split('|') : [];
};

/** The user's albums that can be read at all (bandcamp.com pages). */
const readableSources = (state) => ((state.owned && state.owned.sources) || []).filter((source) => isBandcampUrl(source.url));

/** How much of the library has been scanned for tags: { scanned, total }. */
export function scanProgress(state) {
  const sources = readableSources(state);
  const index = state.albumTags || {};
  return { scanned: sources.filter((source) => hashSource(source.url) in index).length, total: sources.length };
}

/**
 * Why the section of the collection of a genre list is empty, for the note that says so: does the user have albums of the tag (`hasAlbums`),
 * and, if not, is the scan still going (`scanning`, with how far it is). Once every album was read, "not yet" and a count would be false.
 */
export function emptyCollectionCase(state, keys) {
  const { scanned, total } = scanProgress(state);
  return { hasAlbums: knownTags(state).some((tag) => keys.includes(tag.key)), scanning: total > 0 && scanned < total, scanned, total };
}

const OLD_MAX_TAGS = 8;

/**
 * Up to version 1.6.8 only the first eight tags of a page were kept, and the rest (in alphabetical order: techno, witch house...) was lost. Once, the
 * albums that have eight are marked to be read again by the background scan (`state.rescan`), and the recommendations that have eight leave the cache.
 */
export function markCutTags(state) {
  if (state.allTags) return;
  const isCut = (stored) => typeof stored === 'string' && stored.split('|').length >= OLD_MAX_TAGS;
  state.rescan = Object.keys(state.albumTags || {}).filter((hash) => isCut(state.albumTags[hash]));
  for (const [id, entry] of Object.entries(state.tagCache || {})) if (entry && isCut(entry.t)) delete state.tagCache[id];
  state.allTags = true;
}

/** Albums whose tags are not known yet, or were cut (see markCutTags), in random order (a few are enough; they are read slowly). */
export function unscannedSources(state, count) {
  const index = state.albumTags || {};
  const cut = new Set(state.rescan || []);
  const pending = readableSources(state).filter((source) => !(hashSource(source.url) in index) || cut.has(hashSource(source.url)));
  for (let i = pending.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pending[i], pending[j]] = [pending[j], pending[i]]; }
  return pending.slice(0, count);
}

/** The genres found in the user's scanned albums: [{ key, label, count }], most common first. */
export function knownTags(state, minCount = 1) {
  const counts = {};
  for (const stored of Object.values(state.albumTags || {})) {
    if (stored) for (const key of stored.split('|')) counts[key] = (counts[key] || 0) + 1;
  }
  return Object.entries(counts)
    .filter(([, count]) => count >= minCount)
    .map(([key, count]) => ({ key, label: tagName(state, key), count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

/**
 * Records what was learned from reading one of the user's albums: its tags, and (the first time that album is ever read) its
 * contribution to the genre profile (an album whose tags were cut adds the missing ones when it is read again). `weight` is how much the album counts (see createSourceWeigher).
 */
export function recordSourceRead(state, url, tags, weight) {
  const hash = hashSource(url);
  const known = tagsOfAlbum(state, url);
  const firstTime = !(state.sampled || {})[url] && !(hash in (state.albumTags || {}));
  const wasCut = (state.rescan || []).includes(hash);
  if (wasCut) state.rescan = state.rescan.filter((other) => other !== hash);
  if (wasCut && !tags.length) return;   // the page is gone: what was known of it stays
  recordAlbumTags(state, url, tags);
  if (firstTime) addTasteTags(state, tags.map((tag) => tag.key), weight);
  else if (wasCut) addTasteTags(state, tags.map((tag) => tag.key).filter((key) => !known.includes(key)), weight);   // only what was missing
}

// ---------------------------------------------------------------------------------------------------------------------
// Which tags are worth offering in the genre picker. Tags are free text, so besides genres there are formats, years, and the
// names of labels and artists. These stay in the taste profile (they do no harm there), they just aren't offered as genres.
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Umbrella genres, each one covering many sub-genres ("electronic" covers half of Bandcamp): never offered, never searched for, and
 * ignored when judging fit. "metal" is not here on purpose: it is one of the genres people pick to listen to.
 */
export const GENERIC_GENRES = new Set([
  'electronic', 'electronica', 'experimental', 'alternative', 'instrumental', 'indie', 'rock', 'pop', 'ambient', 'folk', 'jazz',
  'classical', 'hiphop', 'rap', 'dance', 'world', 'soundtrack', 'other',
]);

const NOT_GENRES = new Set([
  'cassette', 'cassettes', 'tape', 'tapes', 'vinyl', 'lp', 'ep', 'cd', 'cds', 'digital', 'single', 'singles', 'album', 'albums',
  'compilation', 'compilations', 'split', 'bandcamp', 'free', 'freedownload', 'limited', 'exclusive', 'preorder', 'new', 'newrelease',
  'newreleases', 'release', 'releases', 'record', 'records', 'label', 'music', 'sound', 'song', 'songs', 'band', 'artist', 'artists',
  'various', 'variousartists', 'va', '7inch', '10inch', '12inch', 'flexi', 'reissue', 'remaster', 'remastered',
]);
const MIN_ALBUMS = 2;              // a tag found on a single album of the user's isn't a genre of theirs
const MIN_ALBUMS_UNLISTED = 4;     // a tag that is not a known genre (a scene, a club, a typo) must be much more common than that...
const MIN_SHARE_UNLISTED = 0.01;   // ...and, in a big library, on at least this share of the albums
const MIN_NAME_LENGTH = 4;         // shorter tags would "match" inside too many names
const NAME_SHARE = 0.5;            // hide a tag when at least this share of its albums come from an account of that name

const squash = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '');
const accountOf = (url) => (String(url).match(/^https:\/\/([a-z0-9-]+)\.bandcamp\.com/i) || [])[1] || '';

/** The genres to offer in the picker: knownTags without formats, years, label/artist names and tags too rare to be a genre. */
export function selectableTags(state) {
  const sourceByHash = new Map(((state.owned && state.owned.sources) || []).map((source) => [hashSource(source.url), source]));
  const stats = {};   // tag -> { albums, named }
  for (const [hash, stored] of Object.entries(state.albumTags || {})) {
    if (!stored) continue;
    const source = sourceByHash.get(hash);
    const names = source ? [squash(source.artist), squash(accountOf(source.url))].filter(Boolean) : [];
    stored.split('|').forEach((tag) => {
      const entry = (stats[tag] ||= { albums: 0, named: 0 });
      entry.albums++;
      if (tag.length >= MIN_NAME_LENGTH && names.some((name) => name.includes(tag))) entry.named++;
    });
  }
  const unlisted = Math.max(MIN_ALBUMS_UNLISTED, Math.ceil(Object.values(state.albumTags || {}).filter(Boolean).length * MIN_SHARE_UNLISTED));
  return knownTags(state, MIN_ALBUMS).filter(({ key }) => {
    const entry = stats[key];
    if (NOT_GENRES.has(key) || GENERIC_GENRES.has(key) || /^(19|20)\d\d$/.test(key) || !/^[\p{L}\p{N}&' +-]+$/u.test(key) || isPlace(key)) return false;
    const listed = isKnownGenre(key);
    return entry.albums >= (listed ? MIN_ALBUMS : unlisted)
      && !(entry.named >= 2 && entry.named / entry.albums >= NAME_SHARE);
  });
}

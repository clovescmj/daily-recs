// The backup of the About page: one JSON file with what the user built up (Liked Songs, what was played, skipped and hidden, the genres read from
// their albums, the numbers of "Your listening"). Reading it only adds: what is already in this browser wins, and nothing is taken away.
// The lists of the day and the copy of the library are not in it: they are made again from Bandcamp. Pure functions, no storage.
import { toHttpsUrl, toMediaUrl, toNumericId } from './bandcamp.js';
import { MAX_DECISIONS } from './decisions.js';
import { cleanSource } from './listening.js';
import { addTasteTags, createSourceWeigher, savedAlbumIds } from './taste-profile.js';
import { hashSource, mergeRemote } from './taste-sync.js';

const APP = 'daily-recs';
const BACKUP_VERSION = 1;
const MAX_ENTRIES = 50_000;    // of each kind: far more than anyone has, but a broken file cannot fill the storage
const COUNTS = Object.freeze(['played', 'heard', 'saved', 'hidden']);
const HASH = /^[0-9a-z]{1,7}$/;
const BROWSER_ID = /^[0-9a-z-]{8,40}$/;

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const entriesOf = (value) => (isObject(value) ? Object.entries(value).slice(0, MAX_ENTRIES) : []);
const listOf = (value) => (Array.isArray(value) ? value.slice(0, MAX_ENTRIES) : []);
const text = (value, max = 300) => (typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').slice(0, max) : '');
const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);
const idsOf = (value) => [...new Set(listOf(value).map(toNumericId).filter(Boolean))];
const ARTIST = /^\d+(:.{1,300})?$/;
/** Artists as artistKey (artist-key.js) writes them: the id of the page, with the name after it (older versions: the id only). */
const artistsOf = (value) => [...new Set(listOf(value).filter((key) => ARTIST.test(key)).map(String))];
const union = (here, there) => [...new Set([...(here || []), ...there])];

// ---- The counts, kept apart by the browser that counted them, so that no file is ever counted twice ----

/** Applies `change(a, b)` to every number of two records. */
function combine(a = {}, b = {}, change) {
  const out = {};
  for (const field of COUNTS) out[field] = Math.max(0, change(count(a[field]), count(b[field])));
  for (const group of ['lists', 'genres']) {
    const keys = new Set([...Object.keys(a[group] || {}), ...Object.keys(b[group] || {})]);
    if (!keys.size) continue;
    out[group] = Object.fromEntries([...keys].map((key) => {
      const [x, y] = [(a[group] || {})[key] || {}, (b[group] || {})[key] || {}];
      return [key, { played: Math.max(0, change(count(x.played), count(y.played))), liked: Math.max(0, change(count(x.liked), count(y.liked))) }];
    }));
  }
  const since = [a.since, b.since].filter((value) => Number.isFinite(value) && value > 0);
  if (since.length) out.since = Math.min(...since);
  return out;
}
const plus = (a, b) => combine(a, b, (x, y) => x + y);
const minus = (a, b) => ({ ...combine(a, b, (x, y) => x - y), ...(a.since ? { since: a.since } : {}) });
const largest = (a, b) => combine(a, b, Math.max);

/**
 * Adds the counts of a backup. `imported` ({ browser id: its counts }) is what came from other browsers before: only what grew since then is
 * added, and what this browser counted itself (`id`) is never added back.
 */
export function mergeListening({ id, record, imported }, parts) {
  let total = record;
  const known = { ...(imported || {}) };
  for (const [browser, part] of Object.entries(parts)) {
    if (browser === id) continue;
    const next = largest(known[browser], part);
    total = plus(total, minus(next, known[browser]));
    known[browser] = next;
  }
  return { record: total, imported: known };
}

function cleanCounts(raw) {
  const out = { since: count(raw.since) };
  for (const field of COUNTS) out[field] = count(raw[field]);
  for (const [group, name] of [['lists', 'list'], ['genres', 'genre']]) {
    const kept = entriesOf(raw[group]).filter(([key, value]) => isObject(value) && cleanSource({ [name]: key })[name] === key);
    if (kept.length) out[group] = Object.fromEntries(kept.map(([key, value]) => [key, { played: count(value.played), liked: count(value.liked) }]));
  }
  return out;
}

// ---- Writing ----

export const backupName = (date = new Date()) => {
  const two = (n) => String(n).padStart(2, '0');
  return `daily-recs-backup-${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}.json`;
};

/** The content of the file. `state` must be migrated already; `id` is this browser's (see mergeListening). */
export function buildBackup({ id, version, state, liked = [], listening = null, imported = null, decisions = [], now = Date.now() }) {
  const pointed = new Set([...savedAlbumIds({ saved: liked }), ...(state.liked || []), ...(state.wishlisted || [])]);
  let own = listening;
  for (const part of Object.values(imported || {})) own = minus(own || {}, part);
  return {
    app: APP, v: BACKUP_VERSION, version, at: now,
    votes: state.votes, sourceLikes: state.sourceLikes, sourceDislikes: state.sourceDislikes,
    shown: union(state.shown, state.playedToday || []), shownArtists: union(state.shownArtists, state.playedArtistsToday || []),
    scoped: state.scoped, avoid: state.avoid, wishlisted: state.wishlisted, wishlistedSongs: state.wishlistedSongs,
    albumTags: state.albumTags, tagLabels: state.tagLabels, rescan: state.rescan,
    albums: Object.fromEntries([...pointed].filter((albumId) => state.pool[albumId]).map((albumId) => {
      const { title, artist, artistId, url, art } = state.pool[albumId];
      return [albumId, { title, artist, artistId, url, art }];
    })),
    liked, decisions, listening: { ...(imported || {}), ...(own ? { [id]: own } : {}) },
  };
}

// ---- Reading ----

function cleanAlbum(id, raw) {
  const album = { id, title: text(raw.title), artist: text(raw.artist), artistId: toNumericId(raw.artistId), url: toHttpsUrl(raw.url), art: toMediaUrl(raw.art) };
  return album.url && (album.title || album.artist) ? album : null;
}

function cleanHidden(raw, withKeys) {
  const known = typeof raw.artist === 'string' && (raw.artist === '' || ARTIST.test(raw.artist));   // (backups of older versions have the page only)
  const entry = { artistId: toNumericId(raw.artistId), ...(known ? { artist: raw.artist } : {}), near: idsOf(raw.near), ...(count(raw.at) ? { at: raw.at } : {}) };
  return withKeys ? { keys: listOf(raw.keys).map((key) => text(key, 60)).filter(Boolean), ...entry } : entry;
}

const byId = (raw, clean) => Object.fromEntries(entriesOf(raw).filter(([id, value]) => toNumericId(id) && value).map(([id, value]) => [id, clean(value, id)]).filter(([, value]) => value));

/** The backup with only what we would write ourselves, or null when it is not one of ours (or comes from a later version). */
export function readBackup(raw) {
  if (!isObject(raw) || raw.app !== APP || !Number.isInteger(raw.v) || raw.v < 1 || raw.v > BACKUP_VERSION) return null;
  const votes = {};
  for (const [id, value] of entriesOf(raw.votes)) if (toNumericId(id) && /^[ludn]\.[0-9a-z]{1,10}$/.test(value)) votes[id] = value;
  const scores = (value) => Object.fromEntries(entriesOf(value).filter(([key, score]) => HASH.test(key) && Number.isFinite(score) && score >= 0));
  return {
    app: APP, v: BACKUP_VERSION, votes, sourceLikes: scores(raw.sourceLikes), sourceDislikes: scores(raw.sourceDislikes),
    shown: idsOf(raw.shown), shownArtists: artistsOf(raw.shownArtists), wishlisted: idsOf(raw.wishlisted),
    wishlistedSongs: byId(raw.wishlistedSongs, toNumericId),
    scoped: byId(raw.scoped, (value) => { const entry = cleanHidden(value, true); return entry.keys.length ? entry : null; }),
    avoid: byId(raw.avoid, (value) => cleanHidden(value, false)),
    albumTags: Object.fromEntries(entriesOf(raw.albumTags).filter(([hash, tags]) => HASH.test(hash) && typeof tags === 'string' && tags.length <= 2000)),
    tagLabels: Object.fromEntries(entriesOf(raw.tagLabels).filter(([key, label]) => key !== '__proto__' && key.length <= 100 && typeof label === 'string').map(([key, label]) => [key, text(label, 100)])),
    rescan: listOf(raw.rescan).filter((hash) => typeof hash === 'string' && HASH.test(hash)),
    albums: byId(raw.albums, (value, id) => (isObject(value) ? cleanAlbum(id, value) : null)),
    liked: listOf(raw.liked).filter((song) => isObject(song) && toNumericId(song.id) && Number.isInteger(song.i) && song.i >= 0 && song.i < 1000)
      .map((song) => ({ id: String(song.id), i: song.i, title: text(song.title, 200), ...(song.all === true ? { all: true } : {}) })),
    decisions: listOf(raw.decisions).filter((entry) => isObject(entry) && Number.isFinite(entry.at) && toNumericId(entry.id) && typeof entry.action === 'string').slice(-MAX_DECISIONS),
    listening: Object.fromEntries(entriesOf(raw.listening).filter(([id, part]) => BROWSER_ID.test(id) && isObject(part)).map(([id, part]) => [id, cleanCounts(part)])),
  };
}

// ---- Adding ----

/** The Liked Songs with the ones of the backup that are not there yet, which come last (the list shows the last ones first). */
export function mergeSongs(here, there) {
  const keyOf = (song) => `${song.id}:${song.i}`;
  const known = new Set(here.map(keyOf));
  return [...here, ...there.filter((song) => !known.has(keyOf(song)) && known.add(keyOf(song)))];
}

/** Both records of decisions, by date, each decision once. */
export function mergeDecisions(here, there) {
  const all = new Map([...there, ...(here || [])].map((entry) => [`${entry.at}|${entry.id}|${entry.action}`, entry]));
  return [...all.values()].sort((a, b) => a.at - b.at).slice(-MAX_DECISIONS);
}

/** Adds a backup (as readBackup gives it) to a migrated state. Returns how much was new: { hidden, played, albums } (albums whose genres are known now). */
export function addToState(state, backup) {
  const hiddenNow = () => new Set([...(state.dismissed || []), ...Object.keys(state.scoped)]).size;
  const before = { hidden: hiddenNow(), played: state.shown.length, albums: Object.keys(state.albumTags).length };
  const addMissing = (field, values) => { for (const [key, value] of Object.entries(values)) if (!Object.hasOwn(state[field], key)) state[field][key] = value; };

  const votes = Object.fromEntries(Object.entries(backup.votes).filter(([id]) => !Object.hasOwn(state.votes, id)));   // (a later choice made here stays)
  mergeRemote(state, { v: 1, m: votes, ls: backup.sourceLikes, ds: backup.sourceDislikes });
  addMissing('scoped', backup.scoped);
  addMissing('avoid', backup.avoid);
  addMissing('wishlistedSongs', backup.wishlistedSongs);
  addMissing('tagLabels', backup.tagLabels);
  state.shown = union(state.shown, backup.shown);
  state.shownArtists = union(state.shownArtists, backup.shownArtists);
  state.wishlisted = union(state.wishlisted, backup.wishlisted);
  for (const album of Object.values(backup.albums)) if (!state.pool[album.id]) state.pool[album.id] = { ...album, fans: 0, srcs: {} };

  // The genres of the user's albums: each album that is new here adds its share to the profile, like when its page is read
  const sources = (state.owned && state.owned.sources) || [];
  const urls = new Map(sources.map((source) => [hashSource(source.url), source.url]));
  const weigh = createSourceWeigher(state);
  const cut = new Set(backup.rescan);
  for (const [hash, stored] of Object.entries(backup.albumTags)) {
    if (Object.hasOwn(state.albumTags, hash)) continue;
    state.albumTags[hash] = stored;
    if (cut.has(hash)) state.rescan.push(hash);
    if (stored) addTasteTags(state, stored.split('|'), sources.length ? weigh(urls.get(hash)) : 1);   // (before the library was read, all count the same)
  }
  return { hidden: hiddenNow() - before.hidden, played: state.shown.length - before.played, albums: Object.keys(state.albumTags).length - before.albums };
}

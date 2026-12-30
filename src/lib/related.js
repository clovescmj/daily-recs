// The list "Related to {artist}": which albums get in and in what order. Pure logic, no I/O (artist-list.js reads the pages).
//
// It starts from the "you may also like" of the artist's own albums and follows that of each album that gets in. A link alone is never enough
// (a few very popular albums are linked to everything): the genres must agree too, and the narrower the artist is, the more they must.

import { GENERIC_GENRES } from './taste-profile.js';
import { genreSpellings, isKnownGenre } from './genres.js';

/** Bandcamp's own top genres: they say as little as the generic ones ("metal" is on every kind of metal). */
const TOP_GENRES = new Set(['metal', 'punk', 'acoustic', 'blues', 'country', 'funk', 'latin', 'reggae', 'soul', 'r&b', 'hiphoprap', 'devotional', 'kids', 'spokenword', 'comedy']);
/** ...and the ones that say nothing at all about how an album sounds. */
const EMPTY_GENRES = new Set(['electronic', 'electronica', 'experimental', 'alternative', 'instrumental', 'indie', 'rock', 'pop', 'world', 'other', 'acoustic', 'devotional', 'kids', 'spokenword', 'comedy', 'soundtrack']);
const BROAD_GENRES = new Set([...GENERIC_GENRES, ...TOP_GENRES]);

const isPrecise = (tag) => !BROAD_GENRES.has(tag);
const MIN_GENRE_LETTERS = 4;
/** The known genre a longer tag ends in ("oldschoolblackmetal"), or ''. */
function genreInside(tag) {
  for (let i = 1; i <= tag.length - MIN_GENRE_LETTERS; i++) if (isKnownGenre(tag.slice(i))) return tag.slice(i);
  return '';
}
/** True for a style: a known genre, or a tag that ends in one. A place, a name or a label is not. */
const isStyle = (tag) => isKnownGenre(tag) || genreInside(tag) !== '';

export const BATCH_SIZE = 20;            // pages read at a time
export const MIN_RELATED = 20;           // the same minimum as Tags: with this many related albums there is no "More in this style"
const GROWING_BATCHES = 2;               // the reference genres grow after each of the first batches...
const SHARED_BY = 0.3;                   // ...with those that this share of the related albums carry...
const SHARED_MIN = 4;                    // ...and at least this many
const MAX_UNREAD = 200;                  // kept with a list: the albums not read yet, the most linked first...
const MAX_WAITING = 100;                 // ...and the ones read that did not get in: a new link may let them

/** A name without case and accents, to tell if two are the same. */
export const plainName = (name) => String(name || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();
const NOBODY = /^(various|v\/?a$|compilation)/;
const JOINT_NAMES = /\s*(?:,|&|\+| x | feat\.? | with | vs\.? )\s*/;

/** True when an album is by `artist`, on any page: alone or with others. */
export function isBy(artist, { artistId, artist: name }) {
  const wanted = plainName(artist.name);
  const plain = plainName(name);
  return artistId === artist.id || plain === wanted || plain.split(JOINT_NAMES).includes(wanted);
}

/** True when an album found on another page has a precise genre in common with the artist's own page, so it is not of a namesake. With nothing to compare, no. */
export const sharesPreciseGenre = (own, labels) => labels.some(({ key }) => isPrecise(key) && own.some((album) => album.some((tag) => tag.key === key)));

const labelsToKeys = (labels) => labels.map((tag) => tag.key);
const slim = ({ id, title, artist, artistId, url, art, fans }) => ({ id, title, artist, artistId, url, art, fans });

/**
 * The search for one artist. `saved` is what `dump()` gave before, so a list goes on from where it stopped.
 * An album goes through: linked (`link`), read (`take`, with its page), and then in, or waiting for one more link.
 */
export function createRelated(artist, saved = {}) {
  let own = saved.own || [];                                         // the artist's albums: [[{ key, label }]]
  const reference = new Set(saved.reference || []);                   // genres an album is compared with
  const members = new Map(Object.entries(saved.members || {}).map(([id, tags]) => [id, tags ? tags.split('|') : []]));   // artistId -> tags of the album that got in
  const read = new Set(saved.read || []);                            // album ids whose page was read
  const restore = (entry) => ({ ...entry, by: new Set(entry.by) });
  const linked = new Map((saved.unread || []).map((entry) => [entry.id, restore(entry)]));   // albums not read yet: { ...album, by: artists that point at it, direct: how many albums of the artist do }
  const waiting = new Map((saved.waiting || []).map((entry) => [entry.id, restore(entry)]));
  let batches = saved.batches || 0;
  let genres = null;                                                 // what the artist's genres are (see readGenres): worked out when needed

  function link(album, by) {
    if (!album.artist || !album.artistId || isBy(artist, album) || by === album.artistId) return;
    if (read.has(album.id) && !waiting.has(album.id)) return;
    const entry = waiting.get(album.id) || linked.get(album.id) || { ...slim(album), by: new Set(), direct: 0 };
    if (by === artist.id) entry.direct += 1; else entry.by.add(by);
    if (!waiting.has(album.id)) linked.set(album.id, entry);
  }

  /** The artist's own albums, read: [{ labels, recs }]. Read again on another day, they replace the ones before. */
  function setOwn(albums) {
    own = albums.map(({ labels }) => labels);
    genres = null;
    for (const entry of [...linked.values(), ...waiting.values()]) entry.direct = 0;
    for (const key of own.flatMap(labelsToKeys)) reference.add(key);
    for (const { recs } of albums) for (const rec of recs) link(rec, artist.id);
  }

  /**
   * The artist's own broad genres, and for each one the one or two kinds that narrow it (on at least half of the albums). "metal" on an artist
   * who only makes black metal means black metal; "jazz" on one with many kinds of jazz means jazz. A precise genre can be broad too ("house",
   * for who only makes deep house), one level down only: "black metal" is already a kind of metal, so "raw black metal" does not narrow it.
   */
  function readGenres() {
    const all = [...new Set(own.flatMap(labelsToKeys))];
    const often = (tag) => own.filter((album) => album.some(({ key }) => key === tag)).length >= own.length / 2;
    const kindsOf = (genre) => {
      const kinds = all.filter((tag) => tag !== genre && isPrecise(tag) && !tag.includes('&') && tag.endsWith(genre) && often(tag));
      return kinds.filter((tag) => !kinds.some((other) => other !== tag && tag.endsWith(other)));   // ("old school death metal" is part of "death metal")
    };
    const insideAnother = (tag) => [...BROAD_GENRES].some((genre) => tag.endsWith(genre))
      || all.some((other) => other !== tag && isPrecise(other) && isKnownGenre(other) && tag.endsWith(other));
    const parents = new Set(all.filter((tag) => isPrecise(tag) && isKnownGenre(tag) && !insideAnother(tag) && [1, 2].includes(kindsOf(tag).length)));
    const broad = new Set([...all.filter((tag) => !EMPTY_GENRES.has(tag) && !isPrecise(tag)), ...parents]);
    const narrowed = new Map();
    for (const genre of broad) { const kinds = kindsOf(genre); if (kinds.length && kinds.length <= 2) narrowed.set(genre, kinds); }
    return { parents, broad, narrowed, kinds: [...narrowed.values()].flat() };
  }

  /** Whether an album that was read gets in; sets its `points`. */
  function fits(album) {
    genres ||= readGenres();
    const { parents, broad, narrowed, kinds } = genres;
    const exact = (tag) => isPrecise(tag) && !parents.has(tag);
    const isKind = (tag) => kinds.some((kind) => tag.endsWith(kind));
    const tags = [...new Set(album.tags)];
    const shared = tags.filter((tag) => reference.has(tag) || isKind(tag));
    const precise = shared.filter(exact).length;
    // A narrowed genre counts alone only when nothing says it is another kind: "metal" next to "death metal" or "hardcore" is another metal.
    const speaks = (genre) => !narrowed.has(genre) || (!tags.some((tag) => tag !== genre && tag.endsWith(genre) && !isKind(tag))
      && !tags.some((tag) => exact(tag) && isStyle(tag) && !shared.includes(tag)));
    const wide = shared.filter((tag) => broad.has(tag) && speaks(tag)).length;   // only the artist's own broad genres, never one the list brought
    const pointsBack = album.recs.some((rec) => rec.artistId === artist.id);
    const near = new Set([...album.by, ...album.recs.map((rec) => rec.artistId)].filter((id) => id !== album.artistId && members.has(id))).size;
    album.points = (pointsBack ? 3 : 0) + (album.direct ? 2 + Math.min(3, album.direct) : 0) + Math.min(4, precise) + Math.min(3, near * 0.5) + 0.25 * wide;

    if (pointsBack) return true;
    if (album.direct && (precise > 0 || album.direct >= 3 || (wide > 0 && album.direct >= 2))) return true;
    if (kinds.length && precise > 0) {   // the artist is defined by a genre: how much of the styles of the album is it?
      const styles = tags.filter((tag) => exact(tag) && isStyle(tag));
      const same = styles.filter(isKind).length;
      const share = styles.length ? same / styles.length : 0;
      if (same > 0) return share >= 1 / 2 || same >= 2 ? near >= 1 : share >= 1 / 6 && near >= 2;
      if ([...narrowed.keys()].some((genre) => tags.some((tag) => tag !== genre && exact(tag) && tag.endsWith(genre)))) return false;   // another kind of it
    }
    return (precise > 0 && near >= 2) || (precise >= 2 && near >= 1) || (wide > 0 && near >= 2);
  }

  /** The albums to read next, the most linked first. */
  const toRead = () => [...linked.values()].filter((album) => !members.has(album.artistId) && (album.direct || album.by.size))
    .sort((a, b) => (b.direct * 2 + b.by.size) - (a.direct * 2 + a.by.size) || b.fans - a.fans);

  /** An album that was read: { tags, recs, song } of its page (nothing when the page is gone). */
  function take(id, page) {
    const album = linked.get(id);
    linked.delete(id);
    read.add(id);
    if (album && page) waiting.set(id, { ...album, tags: page.tags, recs: page.recs.map(slim), song: page.song });
  }

  /** After a batch was read: the albums that get in now, best first. Each one that does may bring in others that were waiting. */
  function settle() {
    const got = [];
    for (let again = true; again;) {
      again = false;
      for (const album of [...waiting.values()]) {
        if (members.has(album.artistId) || !fits(album)) continue;
        waiting.delete(album.id);
        members.set(album.artistId, album.tags);
        for (const rec of album.recs) link(rec, album.artistId);
        got.push(album);
        again = true;
      }
    }
    batches += 1;
    if (batches <= GROWING_BATCHES) {
      for (const [tag, count] of countTags()) if (count >= Math.max(SHARED_MIN, members.size * SHARED_BY) && !EMPTY_GENRES.has(tag)) reference.add(tag);
    }
    return got;
  }

  function countTags() {
    const counts = new Map();
    for (const tags of members.values()) for (const tag of new Set(tags)) counts.set(tag, (counts.get(tag) || 0) + 1);
    return counts;
  }

  /** What is most specific to the artist, with its weight: styles on most of their albums that few of the related ones have. */
  function signature() {
    const weights = new Map();
    const related = [...members.values()];
    for (const tag of new Set(own.flatMap(labelsToKeys))) {
      if (!isPrecise(tag) || !isStyle(tag) || tag.includes('&')) continue;
      const often = own.filter((album) => album.some(({ key }) => key === tag)).length / own.length;
      const having = related.filter((tags) => tags.some((other) => other.endsWith(tag))).length;
      if (often >= 0.5 && having) weights.set(tag, often * Math.log((related.length + 1) / (having + 1)));
    }
    return weights;
  }

  /** Best first: the points, and up to 5 more for sharing what is most specific to the artist (it only changes the order). */
  function order(albums) {
    const weights = signature();
    const total = (album) => {
      let own = 0;
      for (const [tag, weight] of weights) if (album.tags.some((other) => other.endsWith(tag))) own += weight;
      fits(album);   // (the points with everything known by now)
      return album.points + Math.min(5, 2 * own);
    };
    return albums.map((album) => ({ album, points: total(album) })).sort((a, b) => b.points - a.points).map(({ album }) => album);
  }

  /** The genres that describe the list: the artist's, and those that at least 8% (and 3) of the related albums share, without the empty ones. */
  function profile() {
    const tags = new Set(own.flatMap(labelsToKeys));
    for (const [tag, count] of countTags()) if (count >= Math.max(3, members.size * 0.08)) tags.add(tag);
    for (const tag of EMPTY_GENRES) tags.delete(tag);
    return tags;
  }

  /** What is kept with the list. */
  function dump() {
    const plain = (entry) => ({ ...entry, by: [...entry.by] });
    return {
      own, reference: [...reference], members: Object.fromEntries([...members].map(([id, tags]) => [id, tags.join('|')])), read: [...read], batches,
      unread: toRead().slice(0, MAX_UNREAD).map(plain),
      waiting: [...waiting.values()].filter((album) => !members.has(album.artistId)).sort((a, b) => b.points - a.points).slice(0, MAX_WAITING).map(plain),
    };
  }

  return {
    setOwn, link, toRead, take, settle, order, profile, dump,
    /** The tags to ask Bandcamp's discover page for (see stylePairs). */
    styles: () => stylePairs(own, [...members.values(), ...[...waiting.values()].map((album) => album.tags)]),
  };
}

/** Keeps one album per artist, compared by page and by name (some artists have two pages); a compilation is by nobody. `usable` says what the list may show. */
export function onePerArtist(albums, listed, usable = () => true) {
  const pages = new Set(listed.map((album) => album.artistId));
  const names = new Set(listed.map((album) => plainName(album.artist)));
  return albums.filter((album) => {
    const name = plainName(album.artist);
    if (pages.has(album.artistId) || (names.has(name) && !NOBODY.test(name)) || !usable(album)) return false;
    pages.add(album.artistId);
    names.add(name);
    return true;
  });
}

const MAX_STYLES = 5;
const ENOUGH_TAGS = 3;        // genres in common with the list that an album of "More in this style" needs...
const SMALL_PROFILE = 6;      // ...or two, when the list is described by fewer than this, or when they are half of its own

/** How many genres an album shares with the list's `profile`, or 0 when they are not enough for "More in this style". */
export function styleMatches(profile, tags) {
  const own = new Set(tags);
  const shared = [...own].filter((tag) => profile.has(tag)).length;
  const needed = profile.size < SMALL_PROFILE || shared >= own.size / 2 ? 2 : ENOUGH_TAGS;
  return shared >= needed ? shared : 0;
}

/**
 * What to ask Bandcamp's discover page for "More in this style", as lists of one or two readable tags. Two together are best (only albums with
 * both come), the ones the artist uses most and few related albums have; then subgenres alone, which are precise already. An artist with broad
 * tags only gets the subgenres that the related albums share. `own`: [[{ key, label }]], one per album; `near`: [[key]], one per related album.
 */
export function stylePairs(own, near, max = MAX_STYLES) {
  const labels = new Map();
  for (const album of own) for (const { key, label } of album) if (!labels.has(key)) labels.set(key, label);
  const name = (key) => genreSpellings(key)[0] || labels.get(key) || key;
  const carrying = (key) => near.filter((tags) => tags.includes(key)).length;
  const used = (...keys) => own.filter((album) => keys.every((key) => album.some((tag) => tag.key === key))).length;
  const rare = (key) => Math.log((near.length + 1) / (carrying(key) + 1));   // a tag that every related album has says little
  const best = (list) => list.sort((a, b) => b.weight - a.weight).map(({ tags }) => tags);

  const good = [...labels.keys()].filter((key) => isPrecise(key) && isStyle(key));
  const pairs = [];
  good.forEach((a, i) => good.slice(i + 1).forEach((b) => {
    if (a.includes(b) || b.includes(a)) return;   // ("house" adds nothing to "deep house")
    const share = used(a, b) / own.length;
    if (share && carrying(a) + carrying(b)) pairs.push({ tags: [name(a), name(b)], weight: share * (1 + rare(a) + rare(b)) });
  }));
  const alone = good.filter((key) => genreInside(key) && isPrecise(genreInside(key)) && carrying(key))
    .map((key) => ({ tags: [name(key)], weight: (used(key) / own.length) * (1 + rare(key)) }));
  const precise = [...best(pairs).slice(0, max), ...best(alone)].slice(0, max);
  if (precise.length) return precise;

  const byUse = (keys) => keys.sort((a, b) => used(b) - used(a));
  const known = [...labels.keys()].filter(isKnownGenre);
  const broad = byUse(known.filter((key) => !EMPTY_GENRES.has(key)));
  const shared = [...new Set(near.flat())].filter((key) => isPrecise(key) && isKnownGenre(key) && carrying(key) >= Math.max(3, near.length * 0.12))
    .sort((a, b) => carrying(b) - carrying(a)).slice(0, 3);
  if (shared.length) return shared.map((key) => (broad[0] && !key.includes(broad[0]) ? [name(key), name(broad[0])] : [name(key)]));
  const last = (broad.length ? broad : byUse(known)).slice(0, 2);
  return last.length ? [last.map(name)] : [];
}

/** How the discover page spells a tag: "R&B" is "r-and-b". */
export const discoverSlug = (label) => label.toLowerCase().replace(/&/g, ' and ').replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

// Pure ranking and selection logic (no I/O). Everything here works on the persisted state.
import { artistKey } from './artist-key.js';
import { hashSource } from './taste-sync.js';
import { isBandcampUrl, normalizeTag } from './bandcamp.js';
import { isKnownGenre } from './genres.js';
import { GENERIC_GENRES, createSourceWeigher, createTagFit, savedAlbumIds } from './taste-profile.js';

// ---------------------------------------------------------------------------------------------------------------------
// Ownership lookup: Sets are built once per `owned` snapshot instead of scanning arrays for every candidate.
// ---------------------------------------------------------------------------------------------------------------------
const ownedIndexes = new WeakMap();

function ownedIndex(owned) {
  let index = ownedIndexes.get(owned);
  if (!index) {
    // (a library saved by an older version has the pages only)
    index = { ids: new Set(owned.ids), artists: new Set(owned.artistKeys || owned.bandIds), urls: new Set(owned.urls) };
    ownedIndexes.set(owned, index);
  }
  return index;
}

/** True if the user already has this album, any album by the same artist (see artistKey: a label's page has many), or the same URL (collection + wishlist). */
export function isOwned(candidate, owned) {
  const index = ownedIndex(owned);
  return index.ids.has(candidate.id) || index.artists.has(candidate.artistId) || index.artists.has(artistKey(candidate)) || index.urls.has(candidate.url);
}

// ---------------------------------------------------------------------------------------------------------------------
// Taste thermometer: likes/dislikes become points on the *source* (the album of yours a suggestion came from).
// ---------------------------------------------------------------------------------------------------------------------
const POINTS_PER_SOURCE = 10;
const FANS_WEIGHT = 3;             // "fans in common" is Bandcamp's own signal: it counts about as much as one more source
const THERMOMETER_WEIGHT = 5;
const TAG_WEIGHT = 60;             // a perfect tag match is worth about six sources
const NO_OVERLAP_PENALTY = 0.3;    // share of TAG_WEIGHT lost by an album sharing no tag with the user's taste
const BOOSTED_SOURCE_SHARE = 0.3;
const REJECTED_SOURCE_NET = -2;
const MAX_SOURCES_PER_ARTIST = 2;  // an artist's albums recommend the same things: more than two add nothing

/** Net taste points of a source: likes that came from it minus dislikes that came from it. */
export const sourceNet = (state, sourceUrl) => {
  const key = hashSource(sourceUrl);
  return ((state.sourceLikes || {})[key] || 0) - ((state.sourceDislikes || {})[key] || 0);
};

/**
 * How well a candidate fits: how many of the user's albums point at it (each weighted by how much that album counts),
 * the fans they have in common, the thermometer, and how close its genre tags are to the user's taste.
 * Dislikes never touch tags: not liking one album says nothing about the genre.
 */
export function score(candidate, state, weigh = createSourceWeigher(state), fitOf = createTagFit(state)) {
  let total = 0;
  for (const [url, fans] of Object.entries(candidate.srcs)) {
    total += weigh(url) * (POINTS_PER_SOURCE + FANS_WEIGHT * Math.log2(1 + fans)) + THERMOMETER_WEIGHT * sourceNet(state, url);
  }
  const fit = fitOf(candidate.tags);
  if (fit !== null) total += fit > 0 ? TAG_WEIGHT * fit : -TAG_WEIGHT * NO_OVERLAP_PENALTY;
  return total;
}

/** Sum of the thermometer over all sources of a candidate. Negative means "the user rejected where this came from". */
export const candidateNet = (candidate, state) => Object.keys(candidate.srcs).reduce((sum, url) => sum + sourceNet(state, url), 0);

export function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

// ---------------------------------------------------------------------------------------------------------------------
// Candidate selection
// ---------------------------------------------------------------------------------------------------------------------

/** What must not be shown: albums seen (played or skipped, today's too) or voted on, artists already shown, and what the user asked not to see (see `avoid` and `scoped`). */
function exclusions(state, exclude = {}) {
  // `exclude` ({ ids, artists }): albums already in the list being extended, so the new one is really new there
  const seen = new Set([...state.shown, ...(state.playedToday || []), ...state.dismissed, ...(state.liked || []), ...(state.wishlisted || []), ...savedAlbumIds(state), ...(exclude.ids || [])]);
  const seenArtists = new Set([...(state.shownArtists || []), ...(exclude.artists || [])]);
  // "Don't show music like this": the artist of a hidden album, and the albums Bandcamp pairs with it, never come back
  const avoided = new Set();
  // (entries of older versions have no `artist`: they go by the page. An empty one is of a compilation: nobody to keep out)
  const forget = (entry) => { const artist = typeof entry.artist === 'string' ? entry.artist : entry.artistId; if (artist) seenArtists.add(artist); for (const id of entry.near) avoided.add(id); };
  Object.values(state.avoid || {}).forEach(forget);
  // hidden from a genre list: the same, but only when ranking a list of a genre they share (`exclude.keys`)
  for (const [id, entry] of Object.entries(state.scoped || {})) {
    if (!(exclude.keys || []).some((key) => entry.keys.includes(key))) continue;
    seen.add(id);
    forget(entry);
  }
  const seenArtist = (candidate) => seenArtists.has(candidate.artistId) || seenArtists.has(artistKey(candidate));
  return { seen, seenArtist, avoided };
}

/** True when the user turned this album down: hidden, tied to a hidden one, or from sources the thermometer rejected. It is no guide to where to look next. `keys`: the genres of the list, for what was hidden only from lists of those genres. */
export function isTurnedDown(state, keys = []) {
  const hidden = new Set([...(state.dismissed || []), ...Object.entries(state.scoped || {}).filter(([, entry]) => keys.some((key) => entry.keys.includes(key))).map(([id]) => id)]);
  const { avoided } = exclusions(state, { keys });
  return (candidate) => hidden.has(candidate.id) || avoided.has(candidate.id) || candidateNet(candidate, state) < 0;
}

/** The test every list has in common: nothing owned, heard, voted on or hidden, and no artist of those. `exclude`: see exclusions. */
export function mayShow(state, exclude = {}) {
  const { seen, seenArtist, avoided } = exclusions(state, exclude);
  return (c) => !seen.has(c.id) && !avoided.has(c.id) && !seenArtist(c) && !isOwned(c, state.owned);
}

/** Candidates that may still be shown, best first: not owned, not seen, not voted on, and from a new artist. */
export function rankedCandidates(state, exclude = {}) {
  const weigh = createSourceWeigher(state);
  const fitOf = createTagFit(state);
  const allowed = mayShow(state, exclude);
  return Object.values(state.pool)
    .filter((c) => !c.discover && !c.related && !c.kept && allowed(c))
    .map((candidate) => ({ candidate, points: score(candidate, state, weigh, fitOf) }))
    .sort((a, b) => b.points - a.points)
    .map(({ candidate }) => candidate);
}

/**
 * Takes items from `queues` in turn, one from each queue per round, until `count` are taken or the queues are empty. Items that are not `usable`
 * (checked when their turn comes) are skipped; `onTake` is called for each one taken. Every list uses it so that no genre gets more room than the others.
 */
export function takeTurns(queues, count, usable = () => true, onTake = () => {}) {
  const rest = queues.map((queue) => [...queue]);
  const taken = [];
  while (taken.length < count && rest.some((queue) => queue.length)) {
    for (const queue of rest) {
      while (queue.length && !usable(queue[0])) queue.shift();
      if (queue.length && taken.length < count) { const item = queue.shift(); taken.push(item); onTake(item); }
    }
  }
  return taken;
}

/** Splits `items` into lists with the same key, in the order the keys first come up. */
export function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups.values()];
}

/**
 * Like takeTurns, but a queue with twice the weight gets twice the turns (smooth weighted round robin: each round every queue that still has
 * something gains its weight, the richest one gives an item and pays the total). Queues are { weight, items }; a weight of 0 counts as a small one.
 */
function takeWeightedTurns(queues, count, usable = () => true, onTake = () => {}) {
  const rest = queues.map(({ weight, items }) => ({ weight: Math.max(weight || 0, 0.01), items: [...items], credit: 0 }));
  const taken = [];
  while (taken.length < count) {
    for (const queue of rest) while (queue.items.length && !usable(queue.items[0])) queue.items.shift();
    const open = rest.filter((queue) => queue.items.length);
    if (!open.length) break;
    const total = open.reduce((sum, queue) => sum + queue.weight, 0);
    for (const queue of open) queue.credit += queue.weight;
    const next = open.reduce((best, queue) => (queue.credit > best.credit ? queue : best));
    next.credit -= total;
    const item = next.items.shift();
    taken.push(item);
    onTake(item);
  }
  return taken;
}

/**
 * The albums of the discover page that may be shown in a genre list: the same rules as the other lists (nothing owned, seen or hidden,
 * one album per artist), `count` of them at most. Each tag's albums are taken in turn, so no tag takes over. `found` is { tag: [candidates] }.
 */
export function pickDiscover(state, found, keys, count, exclude = {}) {
  const allowed = mayShow(state, { ...exclude, keys });
  const artists = new Set();
  const usable = (c) => !artists.has(c.artistId) && allowed(c);
  return takeTurns(Object.values(found).map((items) => shuffle([...items])), count, usable, (c) => artists.add(c.artistId));
}

/** Moves albums so that two of the same genre do not come one after the other (the order is otherwise kept). */
export function spreadByGenre(ids, genreFor) {
  const rest = [...ids];
  const out = [];
  let last = null;
  while (rest.length) {
    let at = rest.findIndex((id) => genreFor(id) === '' || genreFor(id) !== last);
    if (at < 0) at = 0;
    const [id] = rest.splice(at, 1);
    out.push(id);
    last = genreFor(id);
  }
  return out;
}

// Bandcamp gives an album's tags as one to three umbrella genres, then the artist's own tags in ALPHABETICAL ORDER: where a tag is on the page says
// nothing about the album. The rules below count genres and never look at positions.

/** The real genres an album carries (not an umbrella like "electronic", nor "female vocals"). */
const genresOf = (candidate) => [...new Set(((candidate && candidate.tags) || []).map(normalizeTag))].filter((tag) => tag && isKnownGenre(tag) && !GENERIC_GENRES.has(tag));

/** True when `genre` is one of the real genres of the album. */
export const carriesGenre = (candidate, genre) => genresOf(candidate).includes(genre);

/** One genre to name an album by when the user's own genres are not at hand: the first real one of its tags, or '' when none is known. */
export const mainGenre = (candidate) => genresOf(candidate)[0] || '';

const ENOUGH_GENRES = 2;   // genres in common that are enough, however many others the album carries

/**
 * True when an album is of the user's `own` genres: at least two of its genres are, or half of them. One among several others is incidental.
 * A subgenre of one of theirs ("progressive metal" for "metal") is not another genre: it is left out of the count.
 */
function isOfGenres(candidate, own) {
  const genres = genresOf(candidate);
  const shared = genres.filter((genre) => own.has(genre));
  const others = genres.filter((genre) => !own.has(genre) && !shared.some((theirs) => genre.endsWith(theirs)));
  return shared.length >= ENOUGH_GENRES || (shared.length > 0 && shared.length >= others.length);
}

/**
 * Walks `order` and picks `count` albums, one per artist. The genres take turns (the best album of each first), and a genre's turns grow with
 * the square root of how many of the user's albums carry it: what they have most of leads, without crowding out the rest (a genre with
 * 100 times the albums of another gets about 10 turns for each one of it, not 100). An album takes the turn of the genre of its own that
 * the fewest of the user's albums carry: the big genres come along with the small ones, not the other way round. Albums with none of the user's
 * genres go by their first one (see mainGenre), and those with no known genre are one more group; both weigh as much as the smallest genre.
 */
function pickEvenly(state, order, count, onPick = () => {}) {
  const { counts } = genreCounts(state);
  const turnOf = (candidate) => genresOf(candidate).filter((genre) => counts.has(genre)).sort((a, b) => counts.get(a) - counts.get(b))[0] || mainGenre(candidate);
  const queues = groupBy(order, turnOf).map((items) => ({ genre: turnOf(items[0]), items }));
  const smallest = Math.min(...queues.map(({ genre }) => counts.get(genre)).filter(Boolean), Infinity);
  const weightOf = (genre) => Math.sqrt(counts.get(genre) || (Number.isFinite(smallest) ? smallest : 1));
  const artists = new Set();
  const picked = takeWeightedTurns(queues.map(({ genre, items }) => ({ weight: weightOf(genre), items })), count,
    (candidate) => !artists.has(candidate.artistId), (candidate) => { artists.add(candidate.artistId); onPick(candidate); });
  return spreadByGenre(picked.map((candidate) => candidate.id), (id) => turnOf(state.pool[id]));
}

const CLOSE_GENRE_SHARE = 0.05;   // a genre is part of the user's taste when at least this share of their albums carry it...
const SURPRISE_GENRE_SHARE = 0.01; // "Surprise me" is where variety belongs: it reaches the smaller genres too...
const CLOSE_GENRE_MIN = 2;        // ...and neither list takes a genre that a single album has

/** How many of the user's albums with known tags carry each real genre (two spellings of one genre count once per album), and how many albums that is out of. */
function genreCounts(state) {
  const albums = Object.values(state.albumTags || {}).filter(Boolean);
  const counts = new Map();
  for (const stored of albums) {
    for (const tag of new Set(stored.split('|').map(normalizeTag))) if (tag && isKnownGenre(tag) && !GENERIC_GENRES.has(tag)) counts.set(tag, (counts.get(tag) || 0) + 1);
  }
  return { counts, albums: albums.length };
}

/** The real genres (not umbrella ones) that enough of the user's albums with known tags carry. */
function ownGenres(state, share) {
  const { counts, albums } = genreCounts(state);
  const needed = Math.max(CLOSE_GENRE_MIN, Math.ceil(albums * share));
  return new Set([...counts].filter(([, count]) => count >= needed).map(([tag]) => tag));
}

/**
 * What "close enough to the taste" means for "Best matches" and "Surprise me": the album is of the user's own
 * genres (see isOfGenres), those on at least `share` of their albums (see ownGenres). A word in common somewhere on the page says nothing. Null when there is nothing to hold albums to: no taste
 * profile, or no genre of their own (every album in a different scene, or only umbrella tags).
 */
function closeToTaste(state, share = CLOSE_GENRE_SHARE) {
  if (!Object.keys(state.tasteTags || {}).length) return null;
  const genres = ownGenres(state, share);
  return genres.size ? (candidate) => isOfGenres(candidate, genres) : null;
}

/**
 * The test an album must pass to get into "Best matches" (`mode` 'best') or "Surprise me" ('surprise'): the same one pickBest and pickSurprise use,
 * without the thermometer. An album whose tags were not read never passes.
 */
export function listGate(state, mode) {
  const close = closeToTaste(state, mode === 'surprise' ? SURPRISE_GENRE_SHARE : CLOSE_GENRE_SHARE);
  if (close) return (candidate) => Boolean(candidate.tags && candidate.tags.length) && close(candidate);
  const fitOf = createTagFit(state);
  if (Object.keys(state.tasteTags || {}).length) return (candidate) => (fitOf(candidate.tags) ?? 0) > 0;
  return (candidate) => Boolean(candidate.tags && candidate.tags.length);
}

/**
 * The user's own genres for a list (see ownGenres), the ones the albums in `ids` carry least first, in random order among equals: where more
 * albums are looked for when the recommendations run out. How many of the user's albums carry a genre plays no part, so the biggest genres
 * of a collection do not get more room than the others.
 */
export function listGenres(state, mode, ids = []) {
  const used = new Map();
  for (const id of ids) for (const genre of genresOf(state.pool[id])) used.set(genre, (used.get(genre) || 0) + 1);
  const genres = shuffle([...ownGenres(state, mode === 'surprise' ? SURPRISE_GENRE_SHARE : CLOSE_GENRE_SHARE)]);
  return genres.sort((a, b) => (used.get(a) || 0) - (used.get(b) || 0));
}

const SAMPLE_DEPTH = 3;   // "Best matches" draws from the top 3 × the list size, not only from the very top

/**
 * The best candidates in a slightly random order: the higher the rank the better the chance, but anything in the top
 * `SAMPLE_DEPTH × count` can make it. So two runs over the same library give similar lists, not the same one.
 */
function sampleFromTop(ranked, count) {
  const top = ranked.slice(0, count * SAMPLE_DEPTH);
  const rank = new Map(top.map((candidate, index) => [candidate, index]));
  return [...weightedShuffle(top, (candidate) => 1 / (1 + rank.get(candidate) / count)), ...ranked.slice(count * SAMPLE_DEPTH)];
}

/**
 * "Best matches": good candidates drawn from the top of the ranking, one per artist, the genres taking turns (see pickEvenly).
 * The turns are taken inside each group, and a group is used only when the ones before it leave the list short: first what the user's own
 * albums recommend (the top of the ranking, then the rest of it), then what was found one step beyond them (`hop`, see recommender.js).
 * With a single group, a small genre would bring albums from the bottom of the ranking, and the step beyond would replace the best albums.
 */
export function pickBest(state, count, exclude) {
  const all = rankedCandidates(state, exclude);
  // With a genre of their own an album must be close to the taste (see closeToTaste): "nothing to do with what I have" never gets in,
  // even when that leaves the list short. If no tag could be read at all, the ranking alone is used rather than returning nothing.
  const close = closeToTaste(state);
  let ranked = all;
  if (close && all.some((candidate) => candidate.tags && candidate.tags.length)) ranked = all.filter(close);
  else if (!close && Object.keys(state.tasteTags || {}).length) { // no genre of their own: any tag in common, if any album has one
    const fitOf = createTagFit(state);
    const fitting = all.filter((candidate) => (fitOf(candidate.tags) ?? 0) > 0);
    if (fitting.length) ranked = fitting;
  }
  const picks = [];
  const artists = new Set();
  for (const tier of [ranked.filter((candidate) => !candidate.hop), ranked.filter((candidate) => candidate.hop)]) {
    const order = sampleFromTop(tier, count);
    for (const group of [order.slice(0, count * SAMPLE_DEPTH), order.slice(count * SAMPLE_DEPTH)]) {
      const fresh = group.filter((candidate) => !artists.has(candidate.artistId));
      picks.push(...pickEvenly(state, fresh, count - picks.length, (candidate) => artists.add(candidate.artistId)));
    }
  }
  for (const candidate of ranked) { // last resort: repeated artists
    if (picks.length >= count) break;
    if (!picks.includes(candidate.id)) picks.push(candidate.id);
  }
  return picks;
}

/**
 * "Surprise me": picks from deeper in the ranking (beyond what "Best matches" would show), skipping anything the
 * thermometer rejected. Marks the chosen candidates as surprises and returns their ids.
 */
export function pickSurprise(state, count, exclude) {
  const ranked = rankedCandidates(state, exclude);
  // Surprising is not random: it must be close to the user's taste (see closeToTaste), and not come from rejected sources.
  // Albums whose tags were not read are never taken on trust to fill the list: a short list makes the run read more albums and check
  // their genres (see refresh in recommender.js).
  const hasProfile = Object.keys(state.tasteTags || {}).length > 0;
  const fitOf = createTagFit(state);
  const close = closeToTaste(state, SURPRISE_GENRE_SHARE) || (hasProfile ? (candidate) => (fitOf(candidate.tags) ?? 0) > 0 : () => true);
  const acceptable = (candidate) => candidateNet(candidate, state) >= 0 && close(candidate);
  // Deeper does not mean any album will do: the better ones there have the better chance (see sampleFromTop). The genres take turns over the
  // whole of it, not only over its top as in "Best matches", so the smaller ones get in, each with its best albums.
  const top = new Set(ranked.slice(0, count));
  const picks = [];
  const artists = new Set();
  for (const beyond of [false, true]) { // what the user's own albums recommend first; one step beyond them only for what is missing
    const usable = ranked.filter((candidate) => Boolean(candidate.hop) === beyond && acceptable(candidate) && !artists.has(candidate.artistId));
    const deeper = sampleFromTop(usable.filter((candidate) => !top.has(candidate)), count);
    const fallback = shuffle(usable.filter((candidate) => top.has(candidate))); // for when the deeper part is small
    picks.push(...pickEvenly(state, [...deeper, ...fallback], count - picks.length, (candidate) => { artists.add(candidate.artistId); candidate.surprise = true; }));
  }
  return picks;
}

/** Random order where heavier items tend to come first (weighted sampling without replacement). */
function weightedShuffle(items, weightOf) {
  return items
    .map((item) => ({ item, key: Math.random() ** (1 / Math.max(weightOf(item), 0.01)) }))
    .sort((a, b) => b.key - a.key)
    .map(({ item }) => item);
}

/** Keeps at most `limit` albums per artist, preserving order. */
function limitPerArtist(sources, limit) {
  const counts = new Map();
  return sources.filter((source) => {
    const n = (counts.get(source.artist) || 0) + 1;
    counts.set(source.artist, n);
    return n <= limit;
  });
}

/**
 * Chooses which of the user's albums to read next (random, guided by the thermometer and by how much each album counts):
 *  1) albums the user liked become sources (their recommendations turn into suggestions);
 *  2) up to 30% of the slots go to sources that already produced likes;
 *  3) sources that produced a lot of dislikes are skipped;
 *  4) the rest: never-read sources first, then the ones read before, each with the same chance;
 *  5) no more than two albums per artist.
 * `notSince`: the ones read from this time on are left out (what they recommend is already known).
 */
export function pickSources(state, count, { notSince = Infinity } = {}) {
  const likedAlbums = [...(state.liked || []), ...savedAlbumIds(state)]
    .map((id) => state.pool[id]).filter(Boolean)
    .map((album) => ({ url: album.url, title: album.title, artist: album.artist }))
    .filter((source) => !state.sampled[source.url]);
  const eligible = state.owned.sources.filter((source) => isBandcampUrl(source.url) && sourceNet(state, source.url) > REJECTED_SOURCE_NET
    && !(state.sampled[source.url] >= notSince));
  const boosted = shuffle(eligible.filter((source) => sourceNet(state, source.url) > 0))
    .slice(0, Math.ceil(count * BOOSTED_SOURCE_SHARE));
  const boostedUrls = new Set(boosted.map((source) => source.url));
  const rest = eligible.filter((source) => !boostedUrls.has(source.url));
  // Every album of the library has the same chance: not only the recent ones (they still weigh more in the taste profile)
  const neverRead = shuffle(rest.filter((source) => !state.sampled[source.url]));
  const readBefore = shuffle(rest.filter((source) => state.sampled[source.url]));
  return limitPerArtist([...likedAlbums, ...boosted, ...neverRead, ...readBefore], MAX_SOURCES_PER_ARTIST).slice(0, count);
}

/** Remembers that these albums (and their artists) were shown today (what keeps an album out of the next days is having been played or skipped, see state.js). */
export function markShown(state, ids) {
  state.shownToday = [...new Set([...(state.shownToday || []), ...ids])];
  state.shownArtistsToday = [...new Set([...(state.shownArtistsToday || []), ...ids.map((id) => state.pool[id].artistId)])];
}

export const TIED_ENOUGH = 0.3;   // an album below this only touches the genres of the list (see genreTies)
const TIE_MIN_SEEN = 4;           // a genre on fewer albums than this, the one being judged left out, says nothing yet
const TIE_PRIOR = 3;              // albums' worth of doubt: a genre seen a few times is pulled to what is common for any album

/**
 * How tied an album is to the genres `keys`, from 0 to 1: the average over its genres, where the ones of the list count 1 and each other one
 * counts how much more often than usual it comes with them, among all the albums whose tags are known (the user's and the recommended ones).
 * Artists write long lists of tags: "industrial" next to "ebm" is an industrial album, next to four kinds of metal it is a detail.
 */
export function genreTies(state, keys) {
  const wanted = new Set(keys.map(normalizeTag));
  const known = Object.fromEntries(Object.entries(state.tagCache || {}).filter(([, entry]) => entry.t).map(([id, entry]) => [id, entry.t.split('|')]));
  for (const candidate of Object.values(state.pool)) if (!candidate.related && candidate.tags && candidate.tags.length) known[candidate.id] = candidate.tags;
  const albums = [...Object.values(known), ...Object.values(state.albumTags || {}).filter(Boolean).map((stored) => stored.split('|'))];
  const seen = new Map();   // genre -> { all: albums with it, tied: those that carry a genre of the list too }
  let carrying = 0;
  for (const tags of albums) {
    const own = new Set(tags.map(normalizeTag));
    const carries = [...own].some((tag) => wanted.has(tag));
    if (carries) carrying += 1;
    for (const tag of own) {
      const entry = seen.get(tag) || { all: 0, tied: 0 };
      entry.all += 1;
      if (carries) entry.tied += 1;
      seen.set(tag, entry);
    }
  }
  const usual = albums.length ? carrying / albums.length : 1;
  return (candidate) => {
    if (usual >= 1) return 1;   // every known album carries them: nothing to compare with
    const listed = new Set((candidate.tags || []).map(normalizeTag).filter((tag) => wanted.has(tag))).size;
    const itself = known[candidate.id] ? 1 : 0;   // (an album is no evidence for itself)
    let sum = listed;
    let count = listed;
    for (const genre of genresOf(candidate)) {
      const { all, tied } = seen.get(genre) || { all: 0, tied: 0 };
      if (wanted.has(genre) || all - itself < TIE_MIN_SEEN) continue;
      const share = (tied - (listed ? itself : 0) + TIE_PRIOR * usual) / (all - itself + TIE_PRIOR);
      sum += Math.max(0, (share - usual) / (1 - usual));
      count += 1;
    }
    return count ? sum / count : 0;
  };
}

/**
 * List for a set of genres the user picked ("what do I want to hear today?"): albums that carry at least one of those tags,
 * the ones with more of them first. Among those, the most tied to the genres come first (see genreTies), and among equals the closest to the
 * taste (see score). `tied`: true takes only the ones tied enough, false only the others, undefined both. With several genres they take turns, so the one with more albums does not leave
 * the others out. Albums whose tags weren't read still come from the user's albums of that genre, so they fill the end of the list.
 */
export function pickFocused(state, count, keys, exclude, { allowUnknown = true, tied } = {}) {
  const wanted = new Set(keys.map(normalizeTag));
  const ranked = rankedCandidates(state, { ...exclude, keys: [...wanted] });
  // The genre counts wherever it is among the tags (see genresOf); what is only loosely of the genre goes last, by its score.
  // What comes only from albums the user doesn't own (`hop`, see recommender.js) goes after what comes from theirs.
  const weigh = createSourceWeigher(state);
  const fitOf = createTagFit(state);
  const tieOf = genreTies(state, keys);
  const tagged = shuffle(ranked).map((candidate) => { // ties are broken at random, so lists are not always the same
    const matching = [...new Set((candidate.tags || []).map(normalizeTag))].filter((tag) => wanted.has(tag));
    const tie = matching.length ? tieOf(candidate) : 0;
    return { candidate, genre: matching[0], matches: matching.length, tie: Math.round(tie * 10), enough: tie >= TIED_ENOUGH, points: score(candidate, state, weigh, fitOf) };
  }).filter(({ matches, enough }) => matches > 0 && (tied === undefined || enough === tied))
    .sort((a, b) => Boolean(a.candidate.hop) - Boolean(b.candidate.hop) || b.matches - a.matches || b.tie - a.tie || b.points - a.points);
  const groups = groupBy(tagged, (entry) => `${Boolean(entry.candidate.hop)}|${entry.matches}`);
  const artists = new Set();
  const usable = (candidate) => !artists.has(candidate.artistId);
  const onTake = (candidate) => artists.add(candidate.artistId);
  const picks = [];
  for (const group of groups) {
    const queues = groupBy(group, (entry) => entry.genre).map((queue) => queue.map(({ candidate }) => candidate));
    picks.push(...takeTurns(queues, count - picks.length, usable, onTake));
  }
  if (allowUnknown) picks.push(...takeTurns([ranked.filter((candidate) => !candidate.tags)], count - picks.length, usable, onTake));
  return picks.map((candidate) => candidate.id);
}

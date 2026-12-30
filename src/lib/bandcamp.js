// Everything that talks to Bandcamp: HTTP with a sane retry policy, parsing of profile/album pages, and input
// sanitising. Pure ES module (no chrome.* APIs, no DOM) so it runs in the service worker and in Node tests.
// DOMParser is not available in service workers, hence the regex-based parsing.

import { artistKey } from './artist-key.js';

const BANDCAMP_ORIGIN = 'https://bandcamp.com';

const RETRY_BASE_MS = 1500;
const MAX_RETRY_AFTER_MS = 30_000;
const REQUEST_TIMEOUT_MS = 20_000;   // everything waits in one queue, so a request that never answers must not hold it
const PAGE_DELAY_MS = 200;
const MAX_COLLECTION_PAGES = 200; // hard stop in case the pagination token never advances
const MAX_TEXT_LENGTH = 300;

export class NotLoggedInError extends Error {
  constructor() { super("You're not signed in to Bandcamp."); this.name = 'NotLoggedInError'; }
}
export class HttpError extends Error {
  constructor(status, url) { super(`HTTP ${status}`); this.name = 'HttpError'; this.status = status; this.url = url; }
}
export class RateLimitedError extends Error {
  constructor() { super('Bandcamp asked us to slow down.'); this.name = 'RateLimitedError'; }
}

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---------------------------------------------------------------------------------------------------------------------
// Sanitising. Everything parsed from remote HTML is untrusted: ids must be numeric and URLs must be https.
// ---------------------------------------------------------------------------------------------------------------------

/** A character from its number; '' when the number is not one (String.fromCodePoint would throw and drop the whole page). */
const fromCodePoint = (n) => (Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');

export function decodeHtmlEntities(text = '') {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

export const stripQuery = (url) => (url || '').split('?')[0];

/** Returns the normalised URL if it is a valid https URL, otherwise ''. */
export function toHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}

const MEDIA_HOST = /^([a-z0-9-]+\.)*(bcbits|bandcamp)\.com$/i;

/** Covers and audio only load from Bandcamp's own hosts (bcbits.com, bandcamp.com), so no other server learns that this page was opened. */
export function toMediaUrl(value) {
  const url = toHttpsUrl(value);
  if (!url) return '';
  try { return MEDIA_HOST.test(new URL(url).hostname) ? url : ''; } catch { return ''; }
}

/** Bandcamp ids are plain digits. Anything else is rejected. */
export const toNumericId = (value) => (/^\d{1,20}$/.test(String(value ?? '')) ? String(value) : '');

const toLabel = (value) => String(value ?? '').slice(0, MAX_TEXT_LENGTH);

// ---------------------------------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------------------------------

/**
 * fetch with a retry policy that only retries what can succeed on a second attempt: network failures, 429 (honouring
 * Retry-After) and 5xx. Other 4xx responses fail immediately.
 */
async function request(fetchFn, url, init = {}, { retries = 2, baseDelayMs = RETRY_BASE_MS } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetchFn(url, { credentials: 'include', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS), ...init });
    } catch (networkError) {
      if (attempt >= retries) throw networkError;
      await sleep(baseDelayMs * (attempt + 1));
      continue;
    }
    if (response.ok) return response;
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt >= retries) {
      throw response.status === 429 ? new RateLimitedError() : new HttpError(response.status, url);
    }
    const retryAfterSeconds = Number(response.headers?.get?.('Retry-After'));
    const wait = retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : baseDelayMs * 2 * (attempt + 1);
    await sleep(Math.min(MAX_RETRY_AFTER_MS, wait));
  }
}

export const fetchText = async (fetchFn, url, options) => (await request(fetchFn, url, {}, options)).text();

/** The text of a page and the address it ended at (Bandcamp sends the visitor on from some of them). */
export async function fetchPage(fetchFn, url, options) {
  const response = await request(fetchFn, url, {}, options);
  return { url: response.url || url, text: await response.text() };
}

// ---------------------------------------------------------------------------------------------------------------------
// Who is signed in, and what they own
// ---------------------------------------------------------------------------------------------------------------------

/** Identifies the signed-in fan. Throws NotLoggedInError when nobody is signed in (a busy or broken Bandcamp says nothing about that). */
export async function getFan(fetchFn) {
  const response = await fetchFn(`${BANDCAMP_ORIGIN}/api/fan/2/collection_summary`, { credentials: 'include', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  if (response.status === 429) throw new RateLimitedError();
  if (response.status >= 500) throw new HttpError(response.status, response.url);
  const json = await response.json().catch(() => null);
  if (!json || json.error) throw new NotLoggedInError();
  const summary = json.collection_summary || {};
  const profileUrl = toHttpsUrl(summary.url || (summary.username ? `${BANDCAMP_ORIGIN}/${encodeURIComponent(summary.username)}` : ''));
  if (!profileUrl) throw new NotLoggedInError();
  if (!isBandcampUrl(profileUrl)) throw new Error('Unexpected profile address.'); // it is opened in a tab: only Bandcamp's own
  return { fanId: toNumericId(json.fan_id || summary.fan_id), profileUrl };
}

function parseProfileBlob(html) {
  const match = html.match(/id="pagedata"\s+data-blob="([^"]+)"/);
  if (!match) throw new Error("Couldn't find the collection data on the profile page.");
  return JSON.parse(decodeHtmlEntities(match[1]));
}

/** Reads every item of a fan's 'collection' or 'wishlist' (the profile page embeds only the first page). */
async function fetchAllItems(fetchFn, blob, kind, options) {
  const data = blob[`${kind}_data`];
  const items = Object.values((blob.item_cache && blob.item_cache[kind]) || {});
  if (!data || !data.item_count) return items;
  let token = data.last_token;
  for (let page = 0; page < MAX_COLLECTION_PAGES; page++) {
    let json;
    try {
      const response = await request(fetchFn, `${BANDCAMP_ORIGIN}/api/fancollection/1/${kind}_items`, {
        method: 'POST',
        body: JSON.stringify({ fan_id: blob.fan_data.fan_id, older_than_token: token, count: 100 }),
      }, { retries: 3, ...options });
      json = await response.json();
    } catch (error) {
      if (error instanceof RateLimitedError) throw error;   // (the run waits and tries again by itself)
      throw new Error(`Couldn't read your ${kind} from Bandcamp.`, { cause: error });
    }
    items.push(...(json.items || []));
    if (!json.more_available || json.last_token === token) break;
    token = json.last_token;
    await sleep(options?.pageDelayMs ?? PAGE_DELAY_MS);
  }
  return items;
}

const uniqueBy = (items, keyOf) => [...new Map(items.map((item) => [keyOf(item), item])).values()];

/**
 * Snapshot of what the fan already has (collection + wishlist). Nothing in here may ever be recommended, and every
 * item doubles as a "source" whose "you may also like" section we read.
 */
export async function loadLibrary(fetchFn, profileUrl, options, previous = null, now = Date.now()) {
  const blob = parseProfileBlob(await fetchText(fetchFn, profileUrl, options));
  // The profile page already says how many items there are and which are the newest: when that is what was saved (and the saved copy
  // is not old), the rest of the library is not read again (one request instead of dozens).
  const fingerprint = libraryFingerprint(blob);
  // (a copy of an older version has no `artistKeys`: it is read again, or the labels would stay kept out for a week)
  if (previous && previous.artistKeys && previous.fingerprint === fingerprint && now - (previous.loadedAt || 0) < MAX_LIBRARY_AGE_MS) return previous;
  const collection = uniqueBy(await fetchAllItems(fetchFn, blob, 'collection', options), (i) => stripQuery(i.item_url));
  const wishlist = await fetchAllItems(fetchFn, blob, 'wishlist', options);
  // Bandcamp lists newest first, so the position in each list tells how recent an item is (1 = newest, 0 = oldest).
  const tagged = (items, kind) => items.map((item, index) => ({ item, kind, recent: items.length > 1 ? 1 - index / (items.length - 1) : 1 }));
  const everything = uniqueBy([...tagged(collection, 'collection'), ...tagged(wishlist, 'wishlist')], ({ item }) => stripQuery(item.item_url));
  const items = everything.map(({ item }) => item);
  return {
    sources: everything.map(({ item, kind, recent }) => ({
      url: stripQuery(item.item_url), title: toLabel(item.item_title), artist: toLabel(item.band_name), kind, recent: Math.round(recent * 100) / 100,
    })),
    ids: [...new Set(items.map((i) => String(i.tralbum_id || i.item_id)))],
    bandIds: [...new Set(items.map((i) => String(i.band_id)))],
    artistKeys: [...new Set(items.map((i) => artistKey({ artistId: String(i.band_id), artist: toLabel(i.band_name) })).filter(Boolean))],
    urls: [...new Set(items.map((i) => stripQuery(i.item_url)))],
    collectionCount: collection.length,
    wishlistCount: wishlist.length,
    fingerprint,
    loadedAt: now,
  };
}

const MAX_LIBRARY_AGE_MS = 7 * 86_400_000;   // the saved library is read again at least once a week

/** What the profile page says about the library: its sizes and the newest item of each list. A purchase or a save changes it. */
function libraryFingerprint(blob) {
  const newest = (kind) => {
    const first = Object.values((blob.item_cache && blob.item_cache[kind]) || {})[0];
    return first ? stripQuery(first.item_url) : '';
  };
  const count = (kind) => (blob[`${kind}_data`] || {}).item_count || 0;
  return [count('collection'), count('wishlist'), newest('collection'), newest('wishlist')].join('|');
}

// ---------------------------------------------------------------------------------------------------------------------
// Bandcamp's discover page: the albums that carry a tag, whoever owns them
// ---------------------------------------------------------------------------------------------------------------------

export const DISCOVER_SLICES = Object.freeze(['top', 'new']);   // best sellers, and the newest
const DISCOVER_BATCH = 60;                         // albums asked for at once (a few of them are picked at random)

/** One album of a discover answer as a candidate of the pool (marked `discover`: it never feeds the other lists). Null when it is not usable. */
function parseDiscoverItem(item, tag) {
  if (!item || item.itemType !== 'a') return null;
  const id = toNumericId(item.itemId);
  const artistId = toNumericId(item.bandId);
  const url = stripQuery(toHttpsUrl(item.itemUrl || ''));
  const imageId = toNumericId(item.primaryImage && item.primaryImage.imageId);
  const artist = toLabel(item.albumArtist) || toLabel(item.bandName);   // (the page may be of a label: the artist of the album comes apart)
  if (!id || !artistId || !url || !artist) return null;
  return {
    id, title: toLabel(item.title), artist, artistId, url,
    art: imageId ? `https://f4.bcbits.com/img/a${imageId}_2.jpg` : '',
    fans: 0, srcs: {}, discover: true, discoverTag: tag,
  };
}

/** The albums of a discover answer, as candidates. Anything unexpected in the answer gives an empty list. */
export function parseDiscover(json, tag) {
  const results = json && Array.isArray(json.results) ? json.results : [];
  return results.map((item) => parseDiscoverItem(item, tag)).filter(Boolean);
}

/**
 * One page of the albums that carry a genre tag on Bandcamp's discover page: the best sellers or the newest (`slice`, chosen at random
 * when not given), DISCOVER_BATCH of them, in the order Bandcamp gives. `cursor` is where the page starts ('*': the beginning); the
 * answer carries the cursor of the next page (null at the end). Several tags bring the albums that have all of them. Throws when Bandcamp does not answer.
 */
export async function fetchDiscoverPage(fetchFn, tag, { random = Math.random, slice, cursor = '*', ...options } = {}) {
  const tags = Array.isArray(tag) ? tag : [tag];
  const chosen = slice || DISCOVER_SLICES[Math.floor(random() * DISCOVER_SLICES.length)];
  const response = await request(fetchFn, `${BANDCAMP_ORIGIN}/api/discover/1/discover_web`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category_id: 0, tag_norm_names: tags, geoname_id: 0, slice: chosen, cursor, size: DISCOVER_BATCH, include_result_types: ['a'] }),
  }, options);
  const json = await response.json();
  if (!json || json.__api_special__ || !Array.isArray(json.results)) throw new Error("Bandcamp's discover page did not answer.");
  const next = typeof json.cursor === 'string' && json.cursor && json.results.length ? json.cursor : null;
  return { albums: parseDiscover(json, tags.join('+')), slice: chosen, cursor: next };
}

/** The albums of the first page (see fetchDiscoverPage). */
export const fetchDiscover = async (fetchFn, tag, options) => (await fetchDiscoverPage(fetchFn, tag, options)).albums;

// ---------------------------------------------------------------------------------------------------------------------
// Artists: Bandcamp's own search suggestions, and what the page of an artist has
// ---------------------------------------------------------------------------------------------------------------------

/** Asks Bandcamp's search suggestions for artists ('b') or albums ('a'). Only the text goes: no cookies and no fan id. */
async function searchSuggestions(fetchFn, text, filter, options) {
  const response = await request(fetchFn, `${BANDCAMP_ORIGIN}/api/bcsearch_public_api/1/autocomplete_elastic`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ search_text: text, search_filter: filter, full_page: false, fan_id: null }),
  }, options);
  const json = await response.json();
  if (!json || !json.auto || !Array.isArray(json.auto.results)) throw new Error("Bandcamp's search did not answer.");
  return json.auto.results.filter((item) => item && item.type === filter);
}

/** An artist as the search and the messages carry it, { id, name, url, photo?, place?, genre?, label? }, or null when it is not one we can use. */
export function cleanArtist(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = toNumericId(raw.id);
  const name = (typeof raw.name === 'string' ? raw.name : '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  const url = stripQuery(toHttpsUrl(raw.url));
  if (!id || !name || !isBandcampUrl(url)) return null;
  const details = { photo: toMediaUrl(raw.photo), place: toLabel(raw.place), genre: toLabel(raw.genre), label: raw.label === true };   // (`label`: the page of a label, with albums of many artists)
  return { id, name, url, ...Object.fromEntries(Object.entries(details).filter(([, value]) => value)) };
}
const MAX_NAME_LENGTH = 100;

/** The photo of an artist in the search. One without a photo gets the cover of an album, whose address comes without the "a" that covers have. */
const artistPhoto = ({ img, art_id: artId, img_id: imgId }) => (artId && !imgId && typeof img === 'string' ? img.replace(/\/img\/(?=\d)/, '/img/a') : img);

/** The artists and labels Bandcamp suggests for a text (see cleanArtist). Throws when the search does not answer. */
export async function searchArtists(fetchFn, text, options) {
  const results = await searchSuggestions(fetchFn, text, 'b', options);
  return results
    .map((item) => cleanArtist({ id: item.id, name: item.name, url: item.item_url_root, photo: artistPhoto(item), place: item.location, genre: item.genre_name, label: item.is_label === true }))
    .filter(Boolean);
}

/** What a typed text would be in an address (the "nova" of nova.bandcamp.com), or '' when it cannot be one. */
export const addressName = (text) => { const name = text.toLowerCase().replace(/\s+/g, ''); return /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(name) ? name : ''; };

/** Whether an artist's page is at that name. */
export const isAtAddress = ({ url }, name) => Boolean(name) && String(url).toLowerCase().startsWith(`https://${name}.bandcamp.com`);

/** The artist or label whose page is at `name`.bandcamp.com, like those of the search (see cleanArtist), or null. Bandcamp's search leaves some out. */
export async function findArtistAt(fetchFn, name, options) {
  try {
    const html = await (await request(fetchFn, `https://${name}.bandcamp.com/music`, { credentials: 'omit' }, options)).text();
    const band = JSON.parse(decodeHtmlEntities(html.match(/data-band="([^"]*)"/)[1]));
    const [, photo] = html.match(/<meta\s+property="og:image"\s+content="([^"]*)"/) || [];
    const [, place = ''] = html.match(/class="location[^"]*">([^<]*)</) || [];
    return cleanArtist({ id: band.id, name: band.name, url: `https://${name}.bandcamp.com`, photo, place: decodeHtmlEntities(place).trim() });
  } catch {
    return null;   // no such page, or it is not one of an artist
  }
}

/** The addresses of the albums that the search finds for an artist's name, wherever they are: { name (of the band), url }. */
export async function searchAlbums(fetchFn, text, options) {
  const results = await searchSuggestions(fetchFn, text, 'a', options);
  return results.map((item) => ({ name: toLabel(item.band_name), url: stripQuery(toHttpsUrl(item.item_url_path || '')) })).filter((item) => isBandcampUrl(item.url));
}

/** The albums linked from an artist's /music page (its songs when it has no album). The page of an artist with a single album is that album. */
export function parseMusicLinks({ url, text }) {
  const linksOf = (kind) => {
    const found = [...text.matchAll(new RegExp(`href="((?:https://[^"/]+)?/${kind}/[^"?&#]+)`, 'g'))];
    return [...new Set(found.map(([, href]) => toHttpsUrl(new URL(decodeHtmlEntities(href), url).href)))].filter(isBandcampUrl);
  };
  const albums = linksOf('album');
  if (albums.length) return albums;
  const songs = linksOf('track');
  if (songs.length) return songs;
  return /\/(album|track)\//.test(url) && isBandcampUrl(url) ? [stripQuery(url)] : [];
}

/** Who an album page says the album is by ('' when it does not say). */
export function albumArtist(html) {
  try {
    const { byArtist } = JSON.parse(html.match(/<script type="application\/ld\+json">\s*([\s\S]*?)<\/script>/)[1]);
    return toLabel(byArtist && byArtist.name);
  } catch {
    return '';
  }
}

/**
 * The albums on the /music page of a label (or of any artist), the newest first: { id, title, artist, artistId, url, art }. `artist` is '' when the page
 * does not name one: the album is of who owns the page. The first ones are in the page itself, and the others in data it carries for its script.
 */
export function parseCatalog({ url, text }) {
  const entry = (raw) => {
    let address = '';
    try { address = stripQuery(toHttpsUrl(new URL(raw.url, url).href)); } catch { /* not an address */ }
    const cover = toNumericId(raw.art);
    return { id: toNumericId(raw.id), title: toLabel(raw.title), artist: toLabel(raw.artist), artistId: toNumericId(raw.artistId), url: address, art: cover ? `https://f4.bcbits.com/img/a${cover}_2.jpg` : '' };
  };
  const plainText = (html = '') => decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  const albums = [...text.matchAll(/<li\s+data-item-id="album-(\d+)"\s+data-band-id="(\d+)"[\s\S]*?<\/li>/g)].map(([item, id, artistId]) => {
    const [, title = '', artist = ''] = item.match(/<p class="title">([\s\S]*?)(?:<span class="artist-override">([\s\S]*?)<\/span>|<\/p>)/) || [];
    return entry({ id, artistId, url: decodeHtmlEntities((item.match(/href="([^"]+)"/) || [])[1] || ''), art: (item.match(/\/img\/a(\d+)_/) || [])[1], title: plainText(title), artist: plainText(artist) });
  });
  try {
    const more = JSON.parse(decodeHtmlEntities(text.match(/data-client-items="([^"]*)"/)[1]));
    for (const item of more) if (item && item.type === 'album') albums.push(entry({ id: item.id, artistId: item.band_id, url: item.page_url, art: item.art_id, title: item.title, artist: item.artist }));
  } catch { /* a short page carries none */ }
  const seen = new Set();
  return albums.filter((album) => album.id && album.artistId && isBandcampUrl(album.url) && !seen.has(album.id) && seen.add(album.id));
}

// ---------------------------------------------------------------------------------------------------------------------
// Album pages
// ---------------------------------------------------------------------------------------------------------------------

/** Extracts the "you may also like" section of an album/track page. Invalid entries are dropped. */
export function parseRecommendations(html) {
  const recommendations = [];
  const itemPattern = /<li class="recommended-album[^"]*"([^>]*)>([\s\S]*?)<\/li>/g;
  let match;
  while ((match = itemPattern.exec(html))) {
    const [, attributes, body] = match;
    const attribute = (name) => {
      const found = attributes.match(new RegExp(`${name}="([^"]*)"`));
      return found ? decodeHtmlEntities(found[1]) : '';
    };
    const href = (body.match(/href="([^"]+)"/) || [])[1];
    const art = (body.match(/class="album-art"\s+src="([^"]+)"/) || [])[1] || '';
    const supporters = body.match(/supported by (\d+) fans? who also own\s+[“"]([^”"]*)[”"]/);
    const id = toNumericId(attribute('data-albumid'));
    const url = stripQuery(toHttpsUrl(decodeHtmlEntities(href || '')));
    if (!id || !url) continue;
    recommendations.push({
      id,
      title: toLabel(attribute('data-albumtitle')),
      artist: toLabel(attribute('data-artist')),
      artistId: toNumericId(attribute('data-artistid')),
      url,
      art: toMediaUrl(decodeHtmlEntities(art)),
      fans: supporters ? +supporters[1] : 0,
      ownedTitle: supporters ? toLabel(decodeHtmlEntities(supporters[2])) : '',
    });
  }
  return recommendations;
}

import { isPlace } from './places.js';

const MAX_TAGS = 20;   // all of them, in practice: they come in alphabetical order, so a lower limit would leave out the genres at the end of the alphabet
const TAG_SEPARATORS = /[#,;/]/;

// The same genre is written many ways ("e.b.m", "EBM", "electronic body music"; "dark wave", "darkwave"): they must count as one.
const TAG_ALIASES = Object.freeze({ electronicbodymusic: 'ebm', gothic: 'goth' });   // one genre, two spellings: they count, and take turns, as one
export function normalizeTag(text) {
  const key = String(text).toLowerCase().replace(/[\s._-]+/g, '');
  return TAG_ALIASES[key] || key;
}

// A tag key carries letters, numbers and a few signs ("r&b", "rock'n'roll", "c+c"): the keys of the user's own albums can have them, and so can what they type.
const TAG_KEY_PATTERN = /^[\p{L}\p{N}&'+]{1,40}$/u;
export const isTagKey = (value) => typeof value === 'string' && TAG_KEY_PATTERN.test(value);
/** The key of a tag typed by the user: normalised, with anything a key cannot carry taken out ("hip-hop/rap" gives "hiphoprap"), so that what is added can always be searched. */
export const typedTagKey = (text) => normalizeTag(text).replace(/[^\p{L}\p{N}&'+]/gu, '').slice(0, 40);

/**
 * Genre tags of an album page, as { key, label }: `key` is the normalised form (see normalizeTag), `label` the text as the
 * artist wrote it. Bandcamp writes genre tags in lower case and location tags ("Brooklyn",
 * "Los Angeles, California") with a capital letter; locations say nothing about taste, so they are dropped.
 */
export function parseTagLabels(html) {
  const tags = [];
  const pattern = /<a class="tag"\s+href="([^"]*)"\s*>([^<]*)<\/a>/g;
  let match;
  while ((match = pattern.exec(html)) && tags.length < MAX_TAGS) {
    const [, href, label] = match;
    if (!/\/discover\//.test(href)) continue;
    // some artists write a whole list in one tag ("rock #indie #lofi", "rock, punk", "hip-hop/rap"): each one is a tag of its own
    for (const text of decodeHtmlEntities(label).split(TAG_SEPARATORS).map((part) => part.trim())) {
      if (text.length < 2 || /^\p{Lu}/u.test(text) || text.length > 40 || tags.length >= MAX_TAGS) continue;
      const key = normalizeTag(text);
      if (isPlace(key) || tags.some((tag) => tag.key === key)) continue; // a city or a country says where the music is from, not what it sounds like
      tags.push({ key, label: text.toLowerCase() });
    }
  }
  return tags;
}

/** Same as parseTagLabels, keys only. */
export const parseTags = (html) => parseTagLabels(html).map((tag) => tag.key);

/**
 * True for pages the extension is allowed to read (bandcamp.com and its subdomains). Some labels use their own domain
 * (e.g. listen.20buckspin.com): the browser blocks reading those from the extension, so they are skipped or read through
 * Bandcamp's embedded player instead.
 */
export const isBandcampUrl = (url) => /^https:\/\/([a-z0-9-]+\.)*bandcamp\.com(\/|$)/i.test(String(url));

/** Address of Bandcamp's embedded player page for an album: it lists the tracks of any album, whatever its own domain. */
export const embeddedPlayerUrl = (albumId) =>
  `${BANDCAMP_ORIGIN}/EmbeddedPlayer/album=${toNumericId(albumId)}/size=large/tracklist=false/artwork=none/transparent=true/`;

/** Same result as parseTracks, from the embedded player page. */
export function parseEmbeddedTracks(html) {
  const match = html.match(/data-player-data="([^"]+)"/);
  if (!match) return [];
  const data = JSON.parse(decodeHtmlEntities(match[1]));
  return (data.tracks || [])
    .map((track) => ({
      title: toLabel(track.title),
      trackId: toNumericId(track.track_id ?? track.id),
      link: typeof track.title_link === 'string' ? track.title_link : '', // the song's own page (relative to the album's site)
      src: toMediaUrl(track.file && track.file['mp3-128']),
      duration: track.duration,
      featured: Boolean(data.featured_track_id) && String(track.id) === String(data.featured_track_id),
    }))
    .filter((track) => track.src);
}

/**
 * Streamable tracks of an album page (`featured` marks the one the artist chose to highlight, if any). Stream URLs
 * expire, so this is read right before playing.
 */
export function parseTracks(html) {
  const match = html.match(/data-tralbum="([^"]+)"/);
  if (!match) return [];
  const tralbum = JSON.parse(decodeHtmlEntities(match[1]));
  return (tralbum.trackinfo || [])
    .map((track) => ({
      title: toLabel(track.title),
      trackId: toNumericId(track.track_id ?? track.id),
      link: typeof track.title_link === 'string' ? track.title_link : '', // the song's own page (relative to the album's site)
      src: toMediaUrl(track.file && track.file['mp3-128']),
      duration: track.duration,
      featured: Boolean(tralbum.featured_track_id) && String(track.track_id ?? track.id) === String(tralbum.featured_track_id),
    }))
    .filter((track) => track.src);
}

/** When the album of a page came out (or will: a pre-order), in milliseconds. 0 when the page does not say. */
export function releaseTime(html) {
  const match = html.match(/&quot;(?:album_)?release_date&quot;:&quot;([^&]+)&quot;/);
  return (match && Date.parse(match[1])) || 0;
}

/**
 * The song an album starts with in the radio: the one its artist highlights, or the first that streams (the same rule the player uses,
 * over the same list). `{ title, i, trackId, url, released }` (url: the page of the song, '' when it has none; released: when the album came out, see releaseTime),
 * or null when the page has no song that streams.
 */
export function featuredSong(html, baseUrl = '') {
  try {
    const tracks = parseTracks(html);
    if (!tracks.length) return null;
    const i = Math.max(0, tracks.findIndex((track) => track.featured));
    // the page of the song: its own address (relative to the site of the album), or the album's page when it has none
    let url = '';
    try { url = tracks[i].link && baseUrl ? toHttpsUrl(new URL(tracks[i].link, baseUrl).href) : ''; } catch { url = ''; }
    return { title: tracks[i].title, i, trackId: tracks[i].trackId || '', url: stripQuery(url), released: releaseTime(html) };
  } catch {
    return null;
  }
}

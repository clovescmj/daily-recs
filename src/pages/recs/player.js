// Audio playback. This page (an iframe inside the Bandcamp profile) owns the <audio> element; the Bandcamp-style bar
// (src/player, drawn by the content script in the Bandcamp page) only shows state and sends commands back.
import { embeddedPlayerUrl, isBandcampUrl, parseEmbeddedTracks, parseTracks, toMediaUrl } from '../../lib/bandcamp.js';
import { CARD_COVER, SMALL_COVER, coverUrl } from '../../lib/covers.js';
import { findCard, paintPlay, visibleCardIds } from './cards.js';
import { askedFor, loadState, markPickedPlayed, send, tell } from './data.js';
import { session } from './session.js';
import { postToHost } from './host-bridge.js';
import { noteGoodMoment } from './review.js';
import { toast } from './toast.js';
import { isFinished } from '../../lib/state.js';
import { esc } from './dom.js';
import { renderViewSwitch, titleLabels } from './views.js';
import { MSG } from '../../lib/messages.js';
import { earnsPlayedMark, isQuickSkip, listenSource, PLAYED_AFTER_S, PLAYED_SECONDS } from '../../lib/listening.js';
import { CHECK_CIRCLE, LIST_ICON_PATHS, SPINNER, textIcon } from './icons.js';
import { createPlaces, cursorIn, isListOf, isSongOf, listAlbums, listLabel, listName, listOrder, listRef, listTitle, relatedWhat, startingCard } from '../../lib/list-places.js';
import { PLACES_KEY } from '../../lib/storage-keys.js';
import { playbackQueue, startingTrack } from '../../lib/queue-rows.js';
import { waiting } from './waiting.js';

const TRACKS_TTL_MS = 20 * 60 * 1000;      // stream URLs expire, so cached track lists only live a few minutes
const EMIT_MIN_INTERVAL_MS = 200;
const VOLUME_KEY = 'dr-vol';

const audio = new Audio();
audio.preload = 'none';

const player = {
  current: { id: null, tracks: [], index: 0 },
  album: null,          // candidate being played (for the bar and Media Session)
  context: 'list',      // where playback goes on from: 'list' (the cards, in the order of the page) or 'liked' (a song was played from Liked Songs)
  list: '',             // the list the last card played from (see listOnScreen)
  busy: false,          // loading tracks
  waiting: false,       // a random song of the collection, played while a list is being built (it is not part of any list)
};
const places = createPlaces();   // the card each list goes on from (the last one that played from it)
const listOnScreen = () => listName({ view: session.view, tagKeys: session.tagKeys, day: session.loadedDay });

/**
 * The list playback goes on with: { name, ids, onScreen }. It is the one the user pressed play on, whatever list the page is on: looking at another one
 * does not change what plays next. Before anything played, or when that list is gone (another day), it is the one on the page.
 */
function sourceList() {
  const screen = listOnScreen();
  const playing = player.list && player.list !== screen ? listAlbums(session.state, player.list) : null;
  if (playing) return { name: player.list, ids: playing.filter((id) => !session.dislikedThisVisit.has(id)), onScreen: false };
  return { name: screen, ids: visibleCardIds(), onScreen: true };
}
/** Whether the list that plays is not the one on the page. */
export const playsElsewhere = () => !sourceList().onScreen;
/** The list an album is acted on from, { name, view, keys, artist }: the one on the page, or the one that plays for its song in the bar and for the rows of the queue with no card. */
export function listOfAlbum(id) {
  const source = sourceList();
  if (!source.onScreen && (player.current.id === id || !findCard(id))) return { name: source.name, ...listRef(session.state, source.name) };
  return { name: listOnScreen(), view: session.view, keys: session.tagKeys, artist: session.artist };
}
const history = [];              // the songs that played, in order: { id, index, title } (the previous button goes back along it)
const PLAYED_KEY = 'playedToday';   // chrome.storage.local: what played today, so a reload of the page or of the extension does not forget it (only today's counts)
const todayKey = () => { const d = new Date(); const pad = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let saveTimer = null;
function writePlayed() {
  try { chrome.storage.local.set({ [PLAYED_KEY]: { date: todayKey(), history: history.slice(-500) } }); } catch { /* storage unavailable */ }
}
function savePlayed() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writePlayed, 300);
}
/**
 * Saves where the lists of today are and what played from them. What storage has is read first and added, so another tab with the lists open does
 * not lose what played there. One save at a time.
 */
let placesSaved = Promise.resolve();
const isLive = (name) => isListOf(name, todayKey());
function savePlaces() {
  placesSaved = placesSaved.then(async () => {
    places.load((await chrome.storage.local.get(PLACES_KEY))[PLACES_KEY], isLive);
    await chrome.storage.local.set({ [PLACES_KEY]: places.dump(isLive) });
  }).catch(() => { /* storage unavailable */ });
}
async function restorePlaces() {
  try {
    places.load((await chrome.storage.local.get(PLACES_KEY))[PLACES_KEY], isLive);
    markPlaying();
    maintainRadio();   // (how much is left to play is only known now)
  } catch { /* storage unavailable */ }
}
const playedSent = new Set();
const skippedSent = new Set();
let songCounted = false;             // the song that plays now was counted as played (for About): it is counted once, and as heard if it ends
/** The mark "Played" of the card of the song that plays (it shows once another one plays). */
function markCardPlayed() {
  const { current } = player;
  if (player.waiting || player.context !== 'list' || !earnsPlayedMark({ seconds: audio.currentTime, ended: audio.ended })) return;
  if (places.markPlayed(player.list, { id: current.id, index: current.index, title: (current.tracks[current.index] || {}).title || '' })) savePlaces();
}
/** Tells the service worker, once per album, that one of its songs really played (not just a skip). */
function countAsPlayed() {
  const { current } = player;
  if (player.waiting || !/^\d+$/.test(String(current.id)) || audio.paused) return;
  // For About, a song of the lists counts as played after PLAYED_SECONDS, once (a song played again from Liked Songs is not a new recommendation)
  if (!songCounted && player.context === 'list' && audio.currentTime >= PLAYED_SECONDS) { songCounted = true; send({ type: MSG.LISTEN, kind: 'played', ...listenSource(player.list ? player.list.split('|')[0] : session.view, player.album) }).catch(() => {}); }
  if (audio.currentTime < PLAYED_AFTER_S) return;
  if (playedSent.has(current.id)) return;
  playedSent.add(current.id);
  tell({ type: MSG.MARK_PLAYED, id: current.id });
  if (findCard(current.id)) markPickedPlayed().catch(() => {});   // (a song of the list on screen: not one that goes on from yesterday's list)
}
/** The user leaves the song that plays (the next button, or another album: `nextId`). Never called when the player moves on by itself. */
function noteSkip(nextId = null) {
  const { id } = player.current;
  if (playedSent.has(id) || skippedSent.has(id)) return;
  if (!isQuickSkip({ id, nextId, context: player.context, waiting: player.waiting, seconds: audio.currentTime, failed: Boolean(audio.error) })) return;
  skippedSent.add(id);
  tell({ type: MSG.MARK_PLAYED, id });   // (a quick "no" keeps out the album and its artist, like a song that played)
}
const NOW_KEY = 'nowPlaying';       // the song that plays and where it is, in chrome.storage.local too
let lastNowSave = 0;
/** Keeps the song and the position (every few seconds while it plays, at once on a pause or a new song). A song of the loading box is not kept. */
function saveNowPlaying(force = false) {
  const { current } = player;
  if (player.waiting || !current.id || String(current.id).startsWith('w:') || !current.tracks[current.index]) return;
  const now = Date.now();
  if (!force && now - lastNowSave < 3000) return;
  lastNowSave = now;
  try { chrome.storage.local.set({ [NOW_KEY]: { date: todayKey(), list: player.list, at: places.at(player.list), id: current.id, index: current.index, time: audio.currentTime || 0 } }); } catch { /* storage unavailable */ }
}

/** Puts a song in the bar, paused at `time`, without playing it. False when it cannot be read, or the user started something meanwhile. */
async function putBack({ id, index, time }) {
  const album = await poolAlbum(id);
  if (!album) return false;
  const tracks = await fetchTracks(album);
  if (!tracks[index] || player.current.id || audio.src) return false;
  player.album = album;
  player.current = { id: album.id, tracks, index };
  audio.preload = 'metadata';
  audio.addEventListener('loadedmetadata', () => { audio.preload = 'none'; }, { once: true });
  goTo(time);
  audio.src = tracks[index].src;
  setMediaSession();
  markPlaying();
  return true;
}

/** Moves the song to `time`, now or as soon as its length is known. */
function goTo(time) {
  const move = () => { if (time > 0 && time < audio.duration - 1) audio.currentTime = time; };
  if (audio.src && audio.readyState >= 1) move(); else audio.addEventListener('loadedmetadata', move, { once: true });
}

/** After a reload: the bar shows the song that was playing, paused where it stopped (the browser does not let a page play by itself; play goes on from there). */
async function restoreNowPlaying() {
  try {
    const saved = (await chrome.storage.local.get(NOW_KEY))[NOW_KEY];
    if (!saved || saved.date !== todayKey() || player.current.id || audio.src || !Number.isInteger(saved.index)) return;
    if (!await putBack({ id: String(saved.id), index: saved.index, time: Number(saved.time) || 0 })) return;
    player.list = typeof saved.list === 'string' ? saved.list : '';
    markPlaying();
    if (player.list && /^\d+$/.test(String(saved.at)) && places.at(player.list) !== String(saved.at)) places.move(player.list, String(saved.at));
    emit(true);
  } catch { /* storage unavailable, or the album cannot be read */ }
}

let restored = Promise.resolve();   // what was playing before the page loaded is back in the bar (or there was nothing)
/**
 * The page was reloaded with the button of a notice (the extension was updated): the song goes on from the exact point of the click. What is in
 * storage is older, since nothing can be saved after an update. When the browser does not let the page play by itself, it stays paused there.
 */
export async function resumeAfterReload({ id, i, time, playing, liked }) {
  await restored;
  if (player.busy || player.waiting || !audio.paused) return;   // (the user started something meanwhile)
  try {
    if (!player.current.id) { if (!await putBack({ id, index: i, time })) return; }
    else if (player.current.id === id && player.current.index === i) goTo(time);
    else return;
  } catch { return; }   // the album cannot be read
  if (liked) player.context = 'liked';
  if (playing) await audio.play().catch(() => {});
  emit(true);
}

async function restorePlayed() {
  try {
    const saved = (await chrome.storage.local.get(PLAYED_KEY))[PLAYED_KEY];
    if (!saved || saved.date !== todayKey() || !Array.isArray(saved.history) || history.length) return;
    const valid = saved.history.filter((h) => h && h.id !== undefined && Number.isInteger(h.index) && h.index >= 0 && h.index < 1000)
      .map((h) => ({ id: String(h.id), index: h.index, title: typeof h.title === 'string' ? h.title.slice(0, 200) : '' }));
    history.push(...valid);
    emit(true);
  } catch { /* storage unavailable */ }
}
const trackCache = new Map();    // album id -> { tracks, at }
let lastEmit = 0;
let queueCache = { key: '', items: [] };
let queueSentKey = null;         // (null: nothing was sent yet, so even an empty queue goes out the first time)
let savedCache = { key: '', items: [] };
let savedSentKey = null;         // (null: the first message carries the Liked list, even when it is empty: the bar needs to know it had none)
let recoveredAt = null;          // guards the one-shot recovery from an expired stream URL

export const currentId = () => player.current.id;
export const currentAlbum = () => player.album;
export const playContext = () => player.context;   // 'list' (the recommendations) or 'liked' (the Liked Songs)

// ── Tracks ──────────────────────────────────────────────────────────────────────────────────────────────────────

async function fetchTracks(album, { fresh = false } = {}) {
  const cached = trackCache.get(album.id);
  if (!fresh && cached && Date.now() - cached.at < TRACKS_TTL_MS) return cached.tracks;
  // Albums on a label's own domain can't be read from here (CORS); Bandcamp's embedded player lists their tracks. A bandcamp.com address
  // can also redirect to the label's domain (listen.label.com), which the browser blocks: then the embedded player is asked as well.
  let onBandcamp = isBandcampUrl(album.url);
  let response;
  try {
    response = await fetch(onBandcamp ? album.url : embeddedPlayerUrl(album.id), { credentials: 'include' });
  } catch (error) {
    if (!onBandcamp) throw error;
    onBandcamp = false;
    response = await fetch(embeddedPlayerUrl(album.id), { credentials: 'include' });
  }
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
  const html = await response.text();
  const tracks = (onBandcamp ? parseTracks : parseEmbeddedTracks)(html);
  const cover = html.match(/<meta property="og:image" content="([^"]+)"/);
  trackCache.set(album.id, { tracks, at: Date.now(), art: cover ? toMediaUrl(cover[1]) : '' });
  return tracks;
}

const poolAlbum = async (id) => ((await loadState()) || { pool: {} }).pool[id];

// ── Starting playback ───────────────────────────────────────────────────────────────────────────────────────────

function setAlbum(album) {
  player.album = album;
  emit(true);
}

function playTrack(index) {
  const { tracks } = player.current;
  player.current.index = index;
  songCounted = false;
  player.busy = false;
  forgetFailure();
  recoveredAt = null;
  if (!player.waiting && !String(player.current.id).startsWith('w:')) {
    history.push({ id: player.current.id, index, title: tracks[index].title });
    if (history.length > 500) history.shift();
    savePlayed();
  }
  audio.src = tracks[index].src;
  audio.play().catch(() => {});
  saveNowPlaying(true);
  setMediaSession();
  markPlaying();
  emit(true);
  maintainRadio();
}

// ── A song that does not load ───────────────────────────────────────────────────────────────────────────────────

const RETRY_WAITS_MS = [20_000, 60_000, 120_000];
let failed = null;   // what did not load: { id, again: asks for it once more, timer }

/** Bandcamp asked to slow down, is down, or the connection dropped: worth another try. Not a page that is gone, or an album with nothing to play. */
const isTemporary = (error) => error instanceof TypeError || error.status === 429 || error.status >= 500;

function forgetFailure() {
  if (failed) clearTimeout(failed.timer);
  failed = null;
}

/** Says that `id` did not load. When it may still work it is asked for again by itself (the bar keeps loading), up to RETRY_WAITS_MS; the play button asks at once. */
function noteFailure(id, error, tries, again) {
  forgetFailure();
  const wait = isTemporary(error) ? RETRY_WAITS_MS[tries] : undefined;
  audio.pause();   // (the bar is already about the new song)
  failed = { id, again, timer: wait === undefined ? 0 : setTimeout(again, wait) };
  player.busy = wait !== undefined;
  if (wait === undefined) toast(isTemporary(error) ? "Couldn't play this song. Press play to try again." : "Couldn't play this song. Press next to go on.");
  else if (!tries) toast('Bandcamp is busy. Trying again in a moment.');
  emit(true);
}

let playRequest = 0;   // the last album asked for: a slower one asked for before must not take its place

/**
 * Plays the song of a card: the one the artist highlights (or the first). `startIndex` plays that song instead (a song of Liked Songs, or
 * one that played before); `context` is where playback goes on from afterwards ('list' for the cards, 'liked' for Liked Songs).
 */
export async function playAlbum(id, startIndex = null, context = 'list', list = listOnScreen(), tries = 0) {   // (`list` is read now: the user may switch lists while the page of the album loads)
  if (startIndex === null && player.current.id === id && audio.src && !failed) {
    if (audio.paused && context === 'list') goOnIn(list);   // (an album can be on two lists: the one where play was pressed goes on)
    togglePlay();
    return;
  }
  const ref = listRef(session.state, list);
  const title = listTitle({ view: ref.view, labels: titleLabels(session.state, ref), artist: ref.artist });
  const request = ++playRequest;
  const album = await poolAlbum(id);
  if (!album || request !== playRequest) return;
  player.waiting = false;
  forgetFailure();
  setAlbum(album);
  player.busy = true;
  emit(true);
  try {
    const tracks = await fetchTracks(album);
    if (request !== playRequest) return;   // another album was chosen while this one loaded
    if (!tracks.length) throw new Error('no streamable tracks');
    const first = startIndex !== null && startIndex < tracks.length ? startIndex : startingTrack(tracks);
    player.current = { id, tracks, index: first };
    player.context = context;
    if (context === 'list' && startIndex === null) {
      if (player.list && player.list !== list) toast('Now playing', { iconPath: LIST_ICON_PATHS[ref.view], name: title });   // (playback moved to another list)
      player.list = list;
      places.move(list, id);
      savePlaces();
    }
    else if (context === 'list') places.goBack(list, id);
    playTrack(first);
  } catch (error) {
    if (request !== playRequest) return;
    noteFailure(id, error, tries, () => playAlbum(id, startIndex, context, list, tries + 1));
  }
}

/** The songs of an album, as the Liked list keeps them (up to MAX_ALBUM_SONGS). */
const MAX_ALBUM_SONGS = 60;
export async function albumSongs(id) {
  const album = await poolAlbum(id);
  if (!album) return [];
  const tracks = await fetchTracks(album);
  return tracks.slice(0, MAX_ALBUM_SONGS).map((track, i) => ({ id, i, title: track.title }));
}

/** A song of Liked Songs: it plays, and playback goes on with the Liked Songs after it. */
export const playSavedTrack = (id, index) => { noteSkip(id); return playAlbum(id, index, 'liked'); };

/** A song that played before (a row of "Played"): it plays again, and playback goes on from where it was. */
export const playEarlierTrack = (id, index) => { noteSkip(id); return playAlbum(id, index, player.context, sourceList().name); };

/** A card that the user clicked: its list, the one on the page, is now the one that plays. */
export const chooseAlbum = (id) => { noteSkip(id); return playAlbum(id); };

/** A row of the queue that the user clicked: the list that plays goes on from it, also when the page is on another one. */
export const chooseRow = (id) => { noteSkip(id); return playAlbum(id, null, 'list', sourceList().name); };

/** The song of album `id` that is playing right now (with the id Bandcamp gives it), or null when another album plays. */
export function playingSongOf(id) {
  const { current } = player;
  const track = current.id === id && current.tracks[current.index];
  return track && track.trackId ? { i: current.index, title: track.title, trackId: track.trackId } : null;
}

/** The track that is playing, as the Liked list keeps it. */
export function currentTrack() {
  const { current, album } = player;
  const track = current.tracks[current.index];
  return album && track ? { id: album.id, i: current.index, title: track.title } : null;
}

// ── A song while waiting ────────────────────────────────────────────────

let lastWaitingUrl = '';
const collectionSources = () => ((session.state && session.state.owned && session.state.owned.sources) || [])
  .filter((source) => source.kind === 'collection' && isBandcampUrl(source.url));

/** True when there is a collection to pick a song from (the loading box shows the button only then). */
const canPlayWhileWaiting = () => collectionSources().length > 0;

/** A random song from an album of the user's own collection (not the wishlist, not the recommendations). */
async function playWaitingSong() {
  const sources = collectionSources();
  if (!sources.length) return;
  player.waiting = true;
  player.busy = true;
  forgetFailure();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const pick = sources[Math.floor(Math.random() * sources.length)];
    if (sources.length > 1 && pick.url === lastWaitingUrl) continue;
    lastWaitingUrl = pick.url;
    const album = { id: `w:${pick.url}`, url: pick.url, title: pick.title, artist: pick.artist, art: '' };
    try {
      const tracks = await fetchTracks(album);
      if (!tracks.length) continue;
      if (!player.waiting) return; // something else started in the meantime
      album.art = (trackCache.get(album.id) || {}).art || '';
      player.album = album;
      player.current = { id: album.id, tracks, index: startingTrack(tracks) };
      playTrack(player.current.index);
      return;
    } catch { /* try another album */ }
  }
  player.busy = false;
  player.waiting = false;
  toast("Couldn't play a song. Try again.");
  emit(true);
}

/** The button of the loading box: pauses and resumes the song, or starts one. */
function toggleWaiting() {
  if (player.waiting && audio.src) return togglePlay();
  return playWaitingSong();
}

/** What the loading box says about the song: playing (with its names) or not. */
const waitingInfo = () => {
  const track = player.current.tracks[player.current.index];
  return { playing: player.waiting && !audio.paused && Boolean(track), busy: player.waiting && player.busy, artist: player.album ? player.album.artist : '', song: track ? track.title : '' };
};
waiting.can = canPlayWhileWaiting;
waiting.toggle = toggleWaiting;
waiting.info = waitingInfo;
let waitingKey = '';

// ── Transport ───────────────────────────────────────────────────────────────────────────────────────────────────

/** The albums of the list playback goes on with, in the order of the page. */
const listIds = () => sourceList().ids;

/** The album after the last one that played from the list, or null at the end of what is loaded. */
const cursorOf = (name, ids) => cursorIn(ids, listOrder(session.state, name), places.at(name));
const cardAfterCursor = () => {
  const { name, ids } = sourceList();
  const id = ids.slice(cursorOf(name, ids) + 1).find((next) => next !== player.current.id && !(failed && next === failed.id));   // (not the album that plays now, nor one that did not load)
  return id ? { id, index: null, context: 'list', list: name } : null;
};

/** Albums of the list that are still to come (the radio asks for more when this runs low). */
const cardsLeft = ({ name, ids } = sourceList()) => {
  return ids.length - 1 - cursorOf(name, ids);
};

/** What plays next: { id, index, context, list } (index null: the song of the card), or null at the end. In Liked Songs it is the next Liked Song. */
export function whatIsNext() {
  if (player.context === 'liked') {
    const liked = savedItems().items;
    const at = liked.findIndex((song) => song.id === player.current.id && song.i === player.current.index);
    if (at >= 0 && liked[at + 1]) return { id: liked[at + 1].id, index: liked[at + 1].i, context: 'liked' };
    // the Liked Songs ran out: the list goes on from where it was
  }
  return cardAfterCursor();
}

/** Plays what whatIsNext gave. */
const playNext = ({ id, index, context, list }) => playAlbum(id, index, context, list);

const playFrom = (pick) => { const { name, ids } = sourceList(); const id = pick(name, ids); return id && playAlbum(id, null, 'list', name); };
/** Play with nothing in the bar: the list goes on from where it stopped (see startingCard). */
const startFirst = () => playFrom((name, ids) => startingCard(ids, places.at(name), places.ended(name), listOrder(session.state, name)));

/** The song in the bar is now one of the list called `name`, which goes on from it. */
function goOnIn(name) {
  Object.assign(player, { context: 'list', list: name });
  if (listOrder(session.state, name).includes(player.current.id)) { places.move(name, player.current.id); savePlaces(); }
  markPlaying();
}

export const togglePlay = () => {
  if (failed) return failed.again();
  if (!player.current.id) return startFirst();
  if (audio.paused && !player.waiting && player.context === 'list' && !player.list) goOnIn(listOnScreen());   // (a song of before, with no list: it is of the one where play was pressed)
  if (!player.waiting && audio.ended && !whatIsNext()) { history.length = 0; savePlayed(); return playFrom((name, ids) => ids[0]); } // the end: play starts the list again
  return audio.paused ? audio.play().catch(() => {}) : audio.pause();
};

/** Whether the play button of the header is about the song in the bar (see isSongOf). */
const isHeaderOfSong = () => isSongOf({ id: player.current.id, list: player.list, context: player.context, waiting: player.waiting }, listOnScreen());

/** The play button of the header, pressed: it plays the list on the page. When the song is of another list this one starts, from where it stopped. */
export function toggleList() {
  if (isHeaderOfSong()) return togglePlay();
  const name = listOnScreen();
  const ids = visibleCardIds();
  const id = startingCard(ids, places.at(name), places.ended(name), listOrder(session.state, name));
  if (!id) return togglePlay();
  if (id !== player.current.id || failed) return playAlbum(id, null, 'list', name);
  goOnIn(name);   // (the album is on both lists: its song goes on, now as one of this list)
  return audio.paused ? audio.play().catch(() => {}) : undefined;
}
export const pause = () => audio.pause();

async function nextTrack() {
  if (player.waiting) return session.running ? playWaitingSong() : skipToList();
  if (!player.current.id) return startFirst();
  let next = whatIsNext();
  if (!next) { // the end of what is loaded: the radio asks for the next batch (or it is already on its way)
    toast('Finding more albums…');
    const request = playRequest;
    const found = await moreForRadio();
    if (request !== playRequest) return undefined;   // (the user started something meanwhile)
    if (found) next = whatIsNext();
    else toast(listRef(session.state, sourceList().name).view === 'artist' ? 'No more albums in this list. Try another one.' : 'No more albums for today. Come back tomorrow, or pick another list.');
  }
  return next && playNext(next);
}

/** The next button (or media key), pressed by the user: the player itself uses nextTrack when a song ends. */
export const skipTrack = () => { noteSkip(); return nextTrack(); };

/** The song of the loading box is not part of any list: the next button then goes to the first card. */
function skipToList() {
  return startFirst();
}

export async function previousTrack() {
  if (player.waiting) { audio.currentTime = 0; return; }
  if (failed && failed.id !== player.current.id) { // the one before is the last that did play
    const last = history.pop();
    if (last) playAlbum(last.id, last.index, player.context, sourceList().name);
    return;
  }
  // back along the songs that played (or to the start of this one, when it has been playing a while)
  if (audio.currentTime > 3 || history.length < 2) { audio.currentTime = 0; return; }
  history.pop();
  const before = history.pop();
  playAlbum(before.id, before.index, player.context, sourceList().name);
}

export const seekBy = (seconds) => {
  if (audio.duration) audio.currentTime = Math.max(0, Math.min(audio.duration, audio.currentTime + seconds));
};
export const seekTo = (fraction) => { if (audio.duration) audio.currentTime = fraction * audio.duration; };

export function setVolume(value) {
  audio.muted = false;
  audio.volume = Math.max(0, Math.min(1, value));
  try { localStorage.setItem(VOLUME_KEY, String(audio.volume)); } catch { /* storage unavailable */ }
}
export const toggleMute = () => { audio.muted = !audio.muted; };

// ── The radio: more albums are asked for in the background, so the list does not end ────────────────────────────────

const RADIO_BATCH = 50;                       // albums asked for at a time
const RADIO_LOW = 20;                         // when this few albums are left to play, the next batch is asked for (a batch takes a few minutes)
const RADIO_MAX = 300;                        // a list never grows past this many albums in a day
const RADIO_RETRY_MS = 10 * 60 * 1000;        // after a batch that brought nothing, nothing is asked for again for a while
let radioBusy = false;
const radioPaused = new Map();                // list -> until when nothing is asked for it (another one may have more)
const radioPrimed = new Set();                // the lists that already got their first extra batch

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** New albums arrive through the storage change: waits (a few seconds at most) until they are on the page, or in the list called `name` when the page is on another one. */
async function waitForAlbums(name, ids) {
  const here = (id) => (name === listOnScreen() ? Boolean(findCard(id)) : (listAlbums(session.state, name) || []).includes(id));
  for (let i = 0; i < 25 && !ids.every(here); i += 1) await sleepMs(200);
}

// ── The line under the list: albums on their way (and how many came so far), how many were added, or that there are no more today ──

const MORE_ADDED_MS = 4000;   // "N more albums added" goes away by itself after this long
const more = { kind: 'off', key: '', base: 0, found: -1, timer: 0 };

const radioListKey = listOnScreen;
const plural = (n) => `${n} more album${n === 1 ? '' : 's'}`;

/** kind: 'off', 'finding' (with how many came so far), 'added' (n albums, then off) or 'end' (nothing more fits today). */
function setMoreStatus(kind, n = 0) {
  const line = document.getElementById('more-status');
  clearTimeout(more.timer);
  more.kind = kind;
  more.found = kind === 'finding' ? n : -1;
  const grid = document.getElementById('album-grid');
  if (grid) grid.classList.toggle('is-growing', kind === 'finding');   // a placeholder at the end of the grid, where the albums will come
  if (!line) return;
  line.hidden = kind === 'off';
  line.classList.toggle('is-end', kind === 'end');
  if (kind === 'finding') line.innerHTML = `${SPINNER}<span>Finding more albums…${n ? ` <strong>${n} so far</strong>` : ''}</span>`;
  else if (kind === 'added') {
    line.innerHTML = `${textIcon(CHECK_CIRCLE)}<span>${plural(n)} added</span>`;
    more.timer = setTimeout(() => setMoreStatus('off'), MORE_ADDED_MS);
  } else if (kind === 'end' && session.view === 'artist') line.innerHTML = `<span>That's all for today</span><span class="more-status-sub">No more ${relatedWhat(session.artist, session.state).toLowerCase()} related to ${esc((session.artist || {}).name || 'this artist')} for now.</span>`;
  else if (kind === 'end') line.innerHTML = '<span>That\'s all for today</span><span class="more-status-sub">New albums tomorrow, or try another list.</span>';
}

/** Called on every render: while a batch is being found, its albums arrive round by round; the line counts them. */
function syncMoreStatus() {
  if (more.kind === 'off' || more.kind === 'added') return;
  if (more.key !== radioListKey() || radioOff()) { setMoreStatus('off'); return; }   // another list is on screen
  if (more.kind !== 'finding') return;
  const found = Math.max(0, visibleCardIds().length - more.base);
  if (found !== more.found) setMoreStatus('finding', found);
}

/** A Tags list with a discovery section is short and complete as it is: the radio does not ask for more albums, it plays what is loaded. */
const radioOff = (name = listOnScreen()) => {
  const { view, list } = listRef(session.state, name);
  return view === 'tags' && Boolean(list && list.discover);
};

/** True when the list called `name` is of an artist and everything related was found: nothing more can come today. */
const artistEnded = (name, state = session.state) => { const { view, list } = listRef(state, name); return view === 'artist' && isFinished(list); };

/** Asks for the next batch of the list called `name` in the background. Resolves with the ids that were added (none when nothing more fits). Only the list on the page has the line that says so. */
async function loadMoreAlbums(name) {
  const onPage = () => name === listOnScreen();
  if (radioBusy || radioOff(name) || (onPage() && session.pending)) return [];
  const { view, keys, artist } = listRef(session.state, name);
  if (artistEnded(name)) { if (onPage()) { more.key = name; setMoreStatus('end'); } return []; }
  radioBusy = true;
  const shown = onPage();
  if (shown) { Object.assign(more, { key: name, base: visibleCardIds().length }); setMoreStatus('finding'); }
  const asked = askedFor({ keys, artist });
  const pause = () => radioPaused.set(name, Date.now() + RADIO_RETRY_MS);
  let ids = [];
  let answered = false;
  try {
    const reply = await send({ type: MSG.EXTEND_LIST, view, ...asked, count: RADIO_BATCH });
    answered = Boolean(reply && reply.ok);
    ids = answered && Array.isArray(reply.ids) ? reply.ids : [];
    if (ids.length) await waitForAlbums(name, ids); else pause();
    if (artist && !ids.length) answered = artistEnded(name, await loadState());   // (Bandcamp may have asked to slow down: that is not the end)
  } catch {
    pause();
  } finally {
    radioBusy = false;
  }
  if (shown && more.key === name) setMoreStatus(!onPage() || radioOff(name) ? 'off' : ids.length ? 'added' : answered ? 'end' : 'off', ids.length);
  return ids;
}

/** The list ran out while a batch, or the list the user went to, is being loaded: waits for it. True when there are albums to play again. */
async function moreForRadio() {
  for (let i = 0; i < 400 && (radioBusy || (session.pending && !playsElsewhere())) && cardsLeft() <= 0; i += 1) await sleepMs(300);
  if (cardsLeft() > 0) return true;
  return (await loadMoreAlbums(sourceList().name)).length > 0;
}

/** Called when a list is drawn and when a song starts: keeps albums ahead, so neither the list that plays nor the one on the page ends. */
export function maintainRadio() {
  syncMoreStatus();
  if (player.waiting || session.landing || session.newDay) return;
  const source = sourceList();
  if (!source.onScreen) keepAhead(source);
  if (session.hasList && !session.pending) keepAhead({ name: listOnScreen(), ids: visibleCardIds(), onScreen: true });
}

function keepAhead(source) {
  const { name, ids, onScreen } = source;
  if (radioBusy || radioOff(name)) return;
  if (artistEnded(name)) {   // (nothing to ask for: the line under the list says so)
    if (onScreen && more.kind === 'off' && ids.length) { more.key = name; setMoreStatus('end'); }
    return;
  }
  if (Date.now() < (radioPaused.get(name) || 0)) return;
  if (!ids.length || ids.length >= RADIO_MAX) return;
  const first = !radioPrimed.has(name) && ids.length <= RADIO_BATCH;   // a list that was just loaded gets a batch at once
  if (!first && cardsLeft(source) > RADIO_LOW) return;
  radioPrimed.add(name);
  loadMoreAlbums(name);
}

/** The album that was playing was removed from the list: move on to `next` (see whatIsNext). */
export function continueAfterRemoval(next) {
  if (next) playNext(next);
  else audio.pause();
}

// ── Media keys / system controls ────────────────────────────────────────────────────────────────────────────────

function setMediaSession() {
  if (!('mediaSession' in navigator) || !player.album) return;
  const track = player.current.tracks[player.current.index];
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title, artist: player.album.artist, album: player.album.title, artwork: [{ src: coverUrl(player.album.art, CARD_COVER) }],
  });
}

function registerMediaSessionHandlers() {
  if (!('mediaSession' in navigator)) return;
  const handlers = {
    play: () => (failed ? failed.again() : audio.play()), pause: () => audio.pause(), previoustrack: previousTrack, nexttrack: skipTrack,
    seekbackward: () => seekBy(-15), seekforward: () => seekBy(15),
  };
  for (const [action, handler] of Object.entries(handlers)) navigator.mediaSession.setActionHandler(action, handler);
}

// ── Highlighting the playing card ───────────────────────────────────────────────────────────────────────────────

/** The user went from one list to another that is still being built: what was playing goes on, and the controls stay. */
const isSwitching = () => Boolean(session.pending) && !session.fresh;

/** The play button next to the page title: pause while a song of this list plays, play otherwise (see toggleList). It is off until the list is there: what goes on playing is of another one, and the bar has its controls. */
export function paintPlayAll() {
  const button = document.getElementById('play-all');
  if (!button) return;
  button.hidden = !session.hasList && !isSwitching();
  button.disabled = !session.hasList || isSwitching();
  const playing = !button.disabled && !audio.paused && isHeaderOfSong();
  button.classList.toggle('is-playing', playing);
  const label = playing ? 'Pause' : 'Play this list';
  button.title = button.disabled ? 'Making this list…' : label;
  button.setAttribute('aria-label', label);
}

/** Tells the buttons of the lists which one plays (its icon is then a wave, still while the song is paused). */
function paintPlayingList() {
  const name = player.current.id && !player.waiting && player.context === 'list' ? player.list : '';
  session.sounding = { name, on: !audio.paused };
  renderViewSwitch(session.state);
}

export function markPlaying() {
  paintPlayAll();
  paintPlayingList();
  document.querySelectorAll('.dr-card').forEach((card) => {
    const isCurrent = card.dataset.id === player.current.id;
    card.classList.toggle('is-playing', isCurrent);
    card.classList.toggle('is-audible', isCurrent && !audio.paused);
    paintPlay(card, isCurrent && !audio.paused);
    card.classList.toggle('is-played', !isCurrent && places.wasPlayed(card.dataset.id));
  });
}

// ── Bar state ───────────────────────────────────────────────────────────────────────────────────────────────────

// ── The queue ───────────────────────────────────────────────────────────────────────────────────────────────

const httpsOrEmpty = (url) => (/^https:\/\//i.test(url || '') ? url : '');

/** What a row of the queue says about an album, read once per album for one drawing (null when the album has no card on the page and is not of the list that goes on playing). */
function rowBaseReader(source) {
  const cache = new Map();
  return (id) => {
    if (!cache.has(id)) {
      const card = findCard(id);
      const pooled = (session.state && session.state.pool && session.state.pool[id]) || {};
      cache.set(id, card ? {
        id,
        album: card.dataset.album || card.querySelector('.dr-card-title').textContent,
        artist: card.querySelector('.dr-card-artist').textContent,
        art: coverUrl(pooled.art, SMALL_COVER),
        url: httpsOrEmpty(pooled.url),
        wished: session.wished.has(id),
      } : !source.onScreen && pooled.id && source.ids.includes(id) ? {
        id, album: pooled.title || '', artist: pooled.artist || '', art: coverUrl(pooled.art, SMALL_COVER), url: httpsOrEmpty(pooled.url), wished: session.wished.has(id),
      } : null);
    }
    return cache.get(id);
  };
}

/** Adds to the rows of the queue what only the page knows: the cover, the link, the wishlist, whether the song is in Liked Songs. Rows of albums with no card are left out. */
function withBase(rows, base) {
  const items = [];
  for (const row of rows) {
    const info = base(row.id);
    if (!info) continue;
    const item = { ...info, ...row, saved: row.i >= 0 && session.saved.has(`${row.id}:${row.i}`) };
    if (row.placeholder) item.title = info.album;
    items.push(item);
  }
  return items;
}

/** The song a card is for (the one the radio plays from that album), or null when it is not known (a list made by an older version). */
const songOfCard = (id) => {
  const album = session.state && session.state.pool && session.state.pool[id];
  return album && album.song && album.song.title ? { i: album.song.i, title: album.song.title } : null;
};

/** The queue for the bar, rebuilt only when what it shows changes. */
function queueItems() {
  const { current, context } = player;
  const track = current.tracks[current.index];
  const source = sourceList();
  const { rows, more, total, played } = playbackQueue({
    context,
    order: source.ids,
    cursorId: places.at(source.name),
    current: { id: player.waiting ? null : current.id, index: current.index, title: track ? track.title : '' },
    history,
    songOf: songOfCard,
    liked: context === 'liked' ? savedItems().items.map(({ id, i, title }) => ({ id, i, title })) : [],
  });
  const items = withBase(rows, rowBaseReader(source));
  const rowKey = (it) => `${it.id}:${it.i === undefined ? '' : it.i}${it.sec || ''}${it.liked ? 'L' : ''}${it.wished ? 'w' : ''}${it.saved ? 's' : ''}${it.placeholder ? 'p' : ''}`;
  const key = `${context}|${total}|${played}|${more ? 'm' : ''}|${items.map(rowKey).join(',')}`;
  if (key !== queueCache.key) queueCache = { key, items, albums: total, more, played };
  return queueCache;
}

/** The name of the list the queue is of. */
function queueFrom() {
  if (player.context === 'liked') return 'Liked Songs';
  const ref = listRef(session.state, sourceList().name);
  return listLabel({ view: ref.view, labels: titleLabels(session.state, ref.artist ? ref : { ...ref, artist: session.artist }) });
}

/** The Liked list, the most recent first: tracks, with the album each one is from (they stay until taken out). */
function savedItems() {
  const state = session.state || {};
  const entries = [...(state.saved || [])].reverse().filter((entry) => session.saved.has(`${entry.id}:${entry.i}`) && state.pool && state.pool[entry.id]);
  const key = entries.map((entry) => `${entry.id}:${entry.i}${session.wished.has(entry.id) ? 'w' : ''}`).join(',');
  if (key !== savedCache.key) {
    savedCache = {
      key,
      items: entries.map((entry) => ({
        id: entry.id, i: entry.i, title: entry.title || `Track ${entry.i + 1}`, art: coverUrl(state.pool[entry.id].art, SMALL_COVER), artist: state.pool[entry.id].artist, album: state.pool[entry.id].title || '', url: httpsOrEmpty(state.pool[entry.id].url), wished: session.wished.has(entry.id),
      })),
    };
  }
  return savedCache;
}

/** Page of the song that is playing; the album's page when the song has none (or its address looks odd). */
function trackUrl(album, track) {
  if (!album) return '';
  try {
    const url = new URL((track && track.link) || '', album.url);
    return url.protocol === 'https:' && track && track.link ? url.href : album.url;
  } catch { return album.url; }
}

/** The previous button: the song that played before. Nothing to go back to for the song of the loading box. */
const canGoBack = () => !player.waiting && history.length > 1;

/**
 * The next button: always on while the radio can still bring albums (at the end of what is loaded it asks for more, or says there are none).
 * The loading box's song always has a next.
 */
const canGoForward = () => player.waiting || Boolean(whatIsNext()) || (!radioOff() && listIds().length < RADIO_MAX);

function snapshot() {
  const { current, album } = player;
  const missing = Boolean(failed && failed.id !== current.id);   // (nothing of the album in the bar: the song that is loaded is the one before)
  const track = missing ? null : current.tracks[current.index];
  const queue = queueItems();
  const snap = {
    has: session.hasList || isSwitching() || Boolean(player.current.id && !player.waiting), plain: player.waiting, // (the bar stays hidden while the first list is built: the loading box has the button)
    art: album ? coverUrl(album.art, SMALL_COVER) : '', url: trackUrl(album, track),
    albumTitle: album ? album.title : '', songTitle: track ? track.title : '', artist: album ? album.artist : '',
    trackNo: track ? current.index + 1 : 0, track: track ? track.title : missing && album ? album.title : '',
    busy: player.busy || (!audio.paused && audio.readyState < 3),
    playing: !audio.paused, cur: missing ? 0 : audio.currentTime || 0, dur: missing ? 0 : audio.duration || 0,
    buf: audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0,
    vol: audio.muted ? 0 : audio.volume,
    curId: current.id,
    wished: Boolean(album) && session.wished.has(album.id),
    isSaved: Boolean(album && track) && session.saved.has(`${album.id}:${current.index}`),
    disliked: Boolean(album) && session.dislikedThisVisit.has(album.id),
    context: player.context,
    hasPrev: canGoBack(),
    hasNext: canGoForward(),
    queueFrom: queueFrom(), queueAlbums: queue.albums, queueMore: queue.more, queuePlayed: queue.played,
  };
  // The queue is large and rarely changes: it is only sent (to the other frame) when it did.
  if (queue.key !== queueSentKey) snap.queue = queue.items;
  const saved = savedItems();
  if (saved.key !== savedSentKey) snap.savedList = saved.items;
  return snap;
}

/** Pushes the current state to the bar. `force` skips the rate limit (used for discrete events, not timeupdate). */
export function emit(force = false) {
  const now = Date.now();
  if (!force && now - lastEmit < EMIT_MIN_INTERVAL_MS) return;
  lastEmit = now;
  const snap = snapshot();
  const info = waitingInfo();
  const key = `${info.playing}|${info.busy}|${info.artist}|${info.song}`;
  if (key !== waitingKey) { waitingKey = key; waiting.listeners.forEach((listener) => listener(info)); }
  postToHost({ dr: 'now', ...snap });
  if (snap.queue) queueSentKey = queueCache.key;
  if (snap.savedList) savedSentKey = savedCache.key;
}

// ── Audio events and setup ──────────────────────────────────────────────────────────────────────────────────────

/** Stream URLs expire. On an error, fetch fresh ones once and resume where we were. */
async function recoverFromAudioError(position = audio.currentTime, tries = 0) {
  const { id, index } = player.current;
  if (!id || recoveredAt === `${id}:${index}`) {
    noteFailure(id, new Error('the song does not play'), 0, () => { recoveredAt = null; return recoverFromAudioError(position); });
    return;
  }
  recoveredAt = `${id}:${index}`;
  forgetFailure();
  const same = () => player.current.id === id && player.current.index === index;   // (another song may have been chosen while the page of the album loaded)
  try {
    const tracks = await fetchTracks(player.album, { fresh: true });
    if (!same()) return;
    if (!tracks[index]) throw new Error('the song is no longer there');
    player.current.tracks = tracks;
    audio.src = tracks[index].src;
    audio.currentTime = position;
    player.busy = false;
    await audio.play();
  } catch (error) {
    if (!same() || error.name === 'AbortError' || error.name === 'NotAllowedError' || error.name === 'NotSupportedError') return;   // (paused meanwhile, or the audio says so itself, with another error event)
    noteFailure(id, error, tries, () => { recoveredAt = null; return recoverFromAudioError(position, tries + 1); });
  }
}

export function initPlayer() {
  try {
    const saved = localStorage.getItem(VOLUME_KEY);
    if (saved !== null && Number.isFinite(+saved)) audio.volume = Math.max(0, Math.min(1, +saved));
  } catch { /* storage unavailable */ }
  registerMediaSessionHandlers();
  restored = restorePlaces().then(restorePlayed).then(restoreNowPlaying);
  addEventListener('pagehide', () => { saveNowPlaying(true); writePlayed(); }); // (what is waiting in the 300 ms delay goes out as the page closes)
  audio.addEventListener('ended', () => {
    markCardPlayed();
    if (player.context === 'list' && places.at(player.list) === player.current.id) { places.finish(player.list); savePlaces(); }
    if (songCounted) send({ type: MSG.LISTEN, kind: 'heard' }).catch(() => {});   // (played for a while and then to the end)
    noteGoodMoment();
    if (!player.busy) nextTrack();   // (the album the user just chose is still loading: it is the next one)
  }); // (a song while waiting: another one, until the list is ready)
  audio.addEventListener('error', () => recoverFromAudioError());
  audio.addEventListener('play', markPlaying);
  audio.addEventListener('pause', markPlaying);
  for (const type of ['play', 'pause', 'timeupdate', 'loadedmetadata', 'volumechange', 'waiting', 'playing', 'canplay', 'progress']) {
    audio.addEventListener(type, () => {
      emit(type !== 'timeupdate' && type !== 'progress');
      if (type === 'timeupdate') { saveNowPlaying(false); countAsPlayed(); markCardPlayed(); }
      else if (type === 'pause') saveNowPlaying(true);
    });
  }
}

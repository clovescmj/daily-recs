// Audio playback. This page (an iframe inside the Bandcamp profile) owns the <audio> element; the Bandcamp-style bar
// (src/player, drawn by the content script in the Bandcamp page) only shows state and sends commands back.
import { embeddedPlayerUrl, isBandcampUrl, parseEmbeddedTracks, parseTracks, toMediaUrl } from '../../lib/bandcamp.js';
import { CARD_COVER, SMALL_COVER, coverUrl } from '../../lib/covers.js';
import { findCard, visibleCardIds } from './cards.js';
import { askedFor, loadState, markPickedPlayed, send, tell } from './data.js';
import { session } from './session.js';
import { postToHost } from './host-bridge.js';
import { refreshButtonHtml } from './refresh-button.js';
import { noteGoodMoment } from './review.js';
import { toast } from './toast.js';
import { esc } from './dom.js';
import { titleLabels } from './views.js';
import { MSG } from '../../lib/messages.js';
import { earnsPlayedMark, isQuickSkip, listenSource, PLAYED_AFTER_S, PLAYED_SECONDS } from '../../lib/listening.js';
import { CHECK_CIRCLE, LIST_ICON_PATHS, textIcon } from './icons.js';
import { createPlaces, currentName, cursorIn, isLiveList, listAlbums, listOrder, listTitle, startingCard } from '../../lib/list-places.js';
import { needsLook } from '../../lib/artist-list.js';
import { isKeptView, listFor } from '../../lib/state.js';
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
  message: '',          // error text for the bar
  waiting: false,       // a random song of the collection, played while a list is being built (it is not part of any list)
};
const places = createPlaces();   // the card each list goes on from (the last one that played from it)
const listOnScreen = () => currentName(session.state, { view: session.view, tagKeys: session.tagKeys, day: session.loadedDay });

/**
 * The list playback goes on with: { name, ids, onScreen }. It is the one on the page, except while the list the user asked for is not there (it is
 * still being made, or came out empty): the page then shows another one that nobody asked to hear, so the list that was playing goes on.
 */
function sourceList() {
  const screen = listOnScreen();
  if (player.list && player.list !== screen && (session.pending || !listAlbums(session.state, screen))) {
    const ids = (listAlbums(session.state, player.list) || []).filter((id) => !session.dislikedThisVisit.has(id));
    if (ids.indexOf(places.at(player.list)) < ids.length - 1) return { name: player.list, ids, onScreen: false };   // (at its end, the page is what is left)
  }
  return { name: screen, ids: visibleCardIds(), onScreen: true };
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
 * Saves where the lists are (those of today, and the Tags and Artist lists that are kept) and what played from them. What storage has is read first and added, so another tab with the lists open does
 * not lose what played there. One save at a time.
 */
let placesSaved = Promise.resolve();
/** Which lists are worth keeping a record of (see isLiveList). */
async function liveLists() {
  const state = session.state || await loadState();
  return (name) => isLiveList(state, name, todayKey());
}
let openedList = '';
/** The Tags or Artist list on the page is another one: the lists opened last are the ones that stay. */
export function noteListOpened() {
  const name = listOnScreen();
  if (name === openedList) return;
  openedList = name;
  if (session.landing || !isKeptView(session.view) || !listAlbums(session.state, name)) { openedList = ''; return; }
  places.open(name);
  savePlaces();
}
/** Another list is about to be asked for: the one that plays counts as opened now, so it is not the one that leaves (see forgetOldLists). */
export function keepPlayingList() {
  if (isLiveList(session.state, player.list, todayKey())) { places.open(player.list); savePlaces(); }
  return placesSaved;
}
function savePlaces() {
  placesSaved = placesSaved.then(async () => {
    const live = await liveLists();
    places.load((await chrome.storage.local.get(PLACES_KEY))[PLACES_KEY], live);
    await chrome.storage.local.set({ [PLACES_KEY]: places.dump(live) });
  }).catch(() => { /* storage unavailable */ });
}
async function restorePlaces() {
  try {
    places.load((await chrome.storage.local.get(PLACES_KEY))[PLACES_KEY], await liveLists());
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
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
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
  player.message = '';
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

let playRequest = 0;   // the last album asked for: a slower one asked for before must not take its place

/**
 * Plays the song of a card: the one the artist highlights (or the first). `startIndex` plays that song instead (a song of Liked Songs, or
 * one that played before); `context` is where playback goes on from afterwards ('list' for the cards, 'liked' for Liked Songs).
 */
export async function playAlbum(id, startIndex = null, context = 'list', list = listOnScreen()) {   // (`list` is read now: the user may switch lists while the page of the album loads)
  if (startIndex === null && player.current.id === id && audio.src) { togglePlay(); return; }
  const { view } = session;
  const title = listTitle({ view, labels: titleLabels(session.state, { view, keys: session.tagKeys, artist: session.artist }) });
  const request = ++playRequest;
  const album = await poolAlbum(id);
  if (!album || request !== playRequest) return;
  player.waiting = false;
  setAlbum(album);
  player.busy = true;
  player.message = '';
  emit(true);
  try {
    const tracks = await fetchTracks(album);
    if (request !== playRequest) return;   // another album was chosen while this one loaded
    if (!tracks.length) throw new Error('no streamable tracks');
    const first = startIndex !== null && startIndex < tracks.length ? startIndex : startingTrack(tracks);
    player.current = { id, tracks, index: first };
    player.context = context;
    if (context === 'list' && startIndex === null) {
      if (player.list && player.list !== list) toast('Now playing', { iconPath: LIST_ICON_PATHS[view], name: title });   // (playback moved to another list)
      player.list = list;
      places.move(list, id);
      savePlaces();
    }
    else if (context === 'list') places.goBack(list, id);
    playTrack(first);
  } catch (error) {
    if (request !== playRequest) return;
    player.busy = false;
    player.message = `Couldn't play (${error.message}). Open it on Bandcamp.`;
    emit(true);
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

/** A card or a row of the queue that the user clicked. */
export const chooseAlbum = (id) => {
  noteSkip(id);
  const source = sourceList();   // (a row of the queue can be of the list that goes on playing, with no card on the page)
  return playAlbum(id, null, 'list', !source.onScreen && !findCard(id) ? source.name : undefined);
};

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
  player.message = '';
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
  player.message = "Couldn't play a song. Try again.";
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
  const id = ids.slice(cursorOf(name, ids) + 1).find((next) => next !== player.current.id);   // (not the album that plays now)
  return id ? { id, index: null, context: 'list', list: name } : null;
};

/** Albums of the list that are still to come (the radio asks for more when this runs low). */
const cardsLeft = () => {
  const { name, ids } = sourceList();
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
/** Play with nothing in the bar: the list goes on from where it stopped, also on another day (see startingCard). */
const startFirst = () => playFrom((name, ids) => startingCard(ids, places.at(name), places.ended(name), listOrder(session.state, name)));

export const togglePlay = () => {
  if (!player.current.id) return startFirst();
  if (!player.waiting && audio.ended && !whatIsNext()) { history.length = 0; savePlayed(); return playFrom((name, ids) => ids[0]); } // the end: play starts the list again
  return audio.paused ? audio.play().catch(() => {}) : audio.pause();
};
export const pause = () => audio.pause();

async function nextTrack() {
  if (player.waiting) return session.running ? playWaitingSong() : skipToList();
  if (!player.current.id) return startFirst();
  let next = whatIsNext();
  if (!next) { // the end of what is loaded: the radio asks for the next batch (or it is already on its way)
    toast('Finding more albums…');
    if (await moreForRadio()) next = whatIsNext();
    else toast(isKeptView(session.view) ? 'No more albums in this list. Try another one.' : 'No more albums for today. Come back tomorrow, or pick another list.');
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
const STYLE_LOW = 5;                          // ...in "More in this style", which grows by 20 at a time and only near its end
const RADIO_MAX = 300;                        // a list never grows past this many albums in a day
const RADIO_RETRY_MS = 10 * 60 * 1000;        // after a batch that brought nothing, nothing is asked for again for a while
let radioBusy = false;
let radioPaused = { key: '', until: 0 };      // (the list it is about: another one may have more)
let radioPrimed = '';                         // the list that already got its first extra batch

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The cards of new albums arrive through the storage change: waits (a few seconds at most) until they are on the page. */
async function waitForCards(ids) {
  for (let i = 0; i < 25 && !ids.every((id) => findCard(id)); i += 1) await sleepMs(200);
}

// ── The line under the list: albums on their way (and how many came so far), how many were added, or that there are no more today ──

const MORE_ADDED_MS = 4000;   // "N more albums added" goes away by itself after this long
const MORE_EQ = '<span class="dr-eq dr-eq--small" aria-hidden="true"><i></i><i></i><i></i></span>';
const more = { kind: 'off', key: '', base: 0, found: -1, timer: 0 };

const radioListKey = listOnScreen;
const plural = (n) => `${n} more album${n === 1 ? '' : 's'}`;

/** kind: 'off', 'finding' (with how many came so far), 'added' (n albums, then off) or 'end' (nothing more fits today). */
function setMoreStatus(kind, n = 0) {
  const line = document.getElementById('more-status');
  clearTimeout(more.timer);
  more.kind = kind;
  more.found = kind === 'finding' ? n : -1;
  const growing = kind === 'finding' && (endedArtistList() ? 'discover-grid' : 'album-grid');
  for (const id of ['album-grid', 'discover-grid']) { const grid = document.getElementById(id); if (grid) grid.classList.toggle('is-growing', id === growing); }   // a placeholder at the end of the grid, where the albums will come
  if (!line) return;
  line.hidden = kind === 'off';
  line.classList.toggle('is-end', kind === 'end');
  if (kind === 'finding') line.innerHTML = `${MORE_EQ}<span>Finding more albums…${n ? ` <strong>${n} so far</strong>` : ''}</span>`;
  else if (kind === 'added') {
    line.innerHTML = `${textIcon(CHECK_CIRCLE)}<span>${plural(n)} added</span>`;
    more.timer = setTimeout(() => setMoreStatus('off'), MORE_ADDED_MS);
  } else if (kind === 'end' && session.view === 'artist') line.innerHTML = `<span>That's everything we found related to ${esc((session.artist || {}).name || 'this artist')}. Try another artist or another list.</span>${refreshButtonHtml()}`;
  else if (kind === 'end' && session.view === 'tags') line.innerHTML = '<span>You\'ve reached the end of this list.</span>' + refreshButtonHtml();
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

/** A Tags list with a discovery section is short and complete as it is: the radio does not ask for more albums, it plays what is loaded. In a list of an artist it goes on through the section. */
const radioOff = () => {
  if (session.view === 'artist') return false;
  const discover = document.getElementById('discover');
  return Boolean(discover && !discover.hidden);
};

/** The list of the artist on screen when everything related was found, or null: what can still come is of its section "More in this style", unless that one ended too. */
const endedArtistList = (state = session.state) => { const list = session.view === 'artist' ? listFor(state, 'artist', session.tagKeys) : null; return list && list.done ? list : null; };
const hasMoreStyle = (list) => Boolean(list.discover && list.discover.length && !list.discoverDone);

/** Asks for the next batch in the background. Resolves with the ids that were added (none when nothing more fits). */
async function loadMoreAlbums() {
  if (radioBusy || radioOff()) return [];
  const key = radioListKey();
  const ended = endedArtistList();
  if ((isKeptView(session.view) && visibleCardIds().length >= RADIO_MAX) || (ended && !hasMoreStyle(ended))) { Object.assign(more, { key: radioListKey() }); setMoreStatus('end'); return []; }
  radioBusy = true;
  Object.assign(more, { key: radioListKey(), base: visibleCardIds().length });
  setMoreStatus('finding');
  const asked = askedFor({ keys: session.tagKeys, artist: session.artist });
  let ids = [];
  let answered = false;
  try {
    const reply = await send(ended ? { type: MSG.MORE_DISCOVER, ...asked } : { type: MSG.EXTEND_LIST, view: session.view, ...asked, count: RADIO_BATCH });
    answered = Boolean(reply && reply.ok);
    ids = answered && Array.isArray(reply.ids) ? reply.ids : [];
    if (ids.length) await waitForCards(ids); else radioPaused = { key, until: Date.now() + RADIO_RETRY_MS };
    if (asked.artist && !ids.length) { const list = endedArtistList(await loadState()); answered = Boolean(list && !hasMoreStyle(list)); }   // (Bandcamp may have asked to slow down: that is not the end)
  } catch {
    radioPaused = { key, until: Date.now() + RADIO_RETRY_MS };
  } finally {
    radioBusy = false;
  }
  const sameList = more.key === radioListKey() && !radioOff();
  setMoreStatus(!sameList ? 'off' : ids.length ? 'added' : answered ? 'end' : 'off', ids.length);
  return ids;
}

/** The list ran out while a batch is being loaded (or none was): waits for it. True when there are albums to play again. */
async function moreForRadio() {
  for (let i = 0; i < 400 && radioBusy; i += 1) await sleepMs(300);
  if (cardsLeft() > 0) return true;
  return (await loadMoreAlbums()).length > 0;
}

/** A Tags or Artist list made on another visit was opened again: it asks for more only when little is left to play. */
const isNewList = () => !isKeptView(session.view) || ((listFor(session.state, session.view, session.tagKeys) || {}).made || 0) >= session.openedAt;

/** Called when a list is drawn and when a song starts: keeps albums ahead, so the list does not end. */
export function maintainRadio() {
  syncMoreStatus();
  if (radioBusy || radioOff() || player.waiting) return;
  if (!session.hasList || session.pending || session.landing || session.newDay) return;
  const ids = visibleCardIds();
  const ended = endedArtistList();
  const listKey = radioListKey();
  if (ended && !hasMoreStyle(ended)) {   // (nothing to ask for: the line under the list says so, unless main.js is looking for more, see needsLook)
    if (more.kind === 'off' && ids.length && !needsLook(ended, todayKey())) { more.key = listKey; setMoreStatus('end'); }
    return;
  }
  if (more.kind === 'end' && ended) setMoreStatus('off');   // (the section came after)
  if (listKey === radioPaused.key && Date.now() < radioPaused.until) return;
  if (!ids.length || (ids.length >= RADIO_MAX && (!isKeptView(session.view) || cardsLeft() > RADIO_LOW || more.kind === 'end'))) return;   // (a full Tags or Artist list says so near its end)
  const first = !ended && radioPrimed !== listKey && ids.length <= RADIO_BATCH && isNewList();   // a list that was just loaded gets a batch at once
  if (!first && cardsLeft() > (ended ? STYLE_LOW : RADIO_LOW)) return;
  radioPrimed = listKey;
  loadMoreAlbums();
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
    play: () => audio.play(), pause: () => audio.pause(), previoustrack: previousTrack, nexttrack: skipTrack,
    seekbackward: () => seekBy(-15), seekforward: () => seekBy(15),
  };
  for (const [action, handler] of Object.entries(handlers)) navigator.mediaSession.setActionHandler(action, handler);
}

// ── Highlighting the playing card ───────────────────────────────────────────────────────────────────────────────

/** The play button next to the page title mirrors the player: play / pause. */
function paintPlayAll() {
  const button = document.getElementById('play-all');
  if (!button) return;
  const playing = !audio.paused;
  button.classList.toggle('is-playing', playing);
  const label = playing ? 'Pause' : 'Play';
  button.title = label;
  button.setAttribute('aria-label', label);
}

export function markPlaying() {
  paintPlayAll();
  document.querySelectorAll('.dr-card').forEach((card) => {
    const isCurrent = card.dataset.id === player.current.id;
    card.classList.toggle('is-playing', isCurrent);
    card.classList.toggle('is-audible', isCurrent && !audio.paused);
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
    history: isKeptView(source.name.split('|')[0]) ? [...places.playedFrom(source.name), ...history] : history,   // (a kept list brings back what played from it on other days)
    songOf: songOfCard,
    liked: context === 'liked' ? savedItems().items.map(({ id, i, title }) => ({ id, i, title })) : [],
  });
  const items = withBase(rows, rowBaseReader(source));
  const rowKey = (it) => `${it.id}:${it.i === undefined ? '' : it.i}${it.sec || ''}${it.liked ? 'L' : ''}${it.wished ? 'w' : ''}${it.saved ? 's' : ''}${it.placeholder ? 'p' : ''}`;
  const key = `${context}|${total}|${played}|${more ? 'm' : ''}|${items.map(rowKey).join(',')}`;
  if (key !== queueCache.key) queueCache = { key, items, albums: total, more, played };
  return queueCache;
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
  const track = current.tracks[current.index];
  const queue = queueItems();
  const snap = {
    has: session.hasList, plain: player.waiting, // (the bar stays hidden while the list is built: the loading box has the button)
    art: album ? coverUrl(album.art, SMALL_COVER) : '', url: trackUrl(album, track),
    albumTitle: album ? album.title : '', songTitle: track ? track.title : '', artist: album ? album.artist : '',
    trackNo: track ? current.index + 1 : 0, track: track ? track.title : '', msg: player.message,
    busy: player.busy || (!audio.paused && audio.readyState < 3),
    playing: !audio.paused, cur: audio.currentTime || 0, dur: audio.duration || 0,
    buf: audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0,
    vol: audio.muted ? 0 : audio.volume,
    curId: current.id,
    wished: Boolean(album) && session.wished.has(album.id),
    isSaved: Boolean(album && track) && session.saved.has(`${album.id}:${current.index}`),
    disliked: Boolean(album) && session.dislikedThisVisit.has(album.id),
    context: player.context,
    hasPrev: canGoBack(),
    hasNext: canGoForward(),
    queueAlbums: queue.albums, queueMore: queue.more, queuePlayed: queue.played,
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
async function recoverFromAudioError() {
  const { id, index } = player.current;
  if (!id || recoveredAt === `${id}:${index}`) {
    player.message = "Couldn't play this track. Try the next one.";
    emit(true);
    return;
  }
  recoveredAt = `${id}:${index}`;
  const position = audio.currentTime;
  const same = () => player.current.id === id && player.current.index === index;   // (another song may have been chosen while the page of the album loaded)
  try {
    const tracks = await fetchTracks(player.album, { fresh: true });
    if (!same()) return;
    if (!tracks[index]) throw new Error('the song is no longer there');
    player.current.tracks = tracks;
    audio.src = tracks[index].src;
    audio.currentTime = position;
    await audio.play();
  } catch {
    if (!same()) return;
    player.message = "Couldn't play this track. Try the next one.";
    emit(true);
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
  audio.addEventListener('error', recoverFromAudioError);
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

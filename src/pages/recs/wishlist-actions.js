// Wishlist / dislike. The heart toggles the Bandcamp wishlist (the only control that changes the user's Bandcamp account); the
// thumb down says "don't show music like this". Wishlist changes are made by Bandcamp's own function, run inside the profile tab.
import { listenSource } from '../../lib/listening.js';
import { MSG } from '../../lib/messages.js';
import { findCard, paintDislike, paintWish, visibleCardIds } from './cards.js';
import { askedFor, loadState, send, tell, updateLiked } from './data.js';
import { requestWishlistOp } from './host-bridge.js';
import { noteGoodMoment } from './review.js';
import { albumSongs, continueAfterRemoval, currentId, emit, listOfAlbum, playAlbum, playingSongOf, playsElsewhere, whatIsNext } from './player.js';
import { session } from './session.js';
import { toast } from './toast.js';

const busyHearts = new Set();
const failedThisLoad = new Set();   // queued adds that failed in this page load: retry on the next one
let flushing = false;

const poolAlbum = async (id) => ((await loadState()) || { pool: {} }).pool[id];

/**
 * What the heart puts in (or takes out of) the wishlist: the song of the card (or the one that plays, when that album is playing), as an
 * item of type "t"; an album whose song is not known is put in as a whole. Taking out follows what was put in.
 */
function wishTarget(album, on) {
  if (!on) {
    const trackId = session.wishedSongs.get(album.id);
    return trackId ? { id: trackId, itemType: 't' } : { id: album.id, itemType: 'a' };
  }
  const song = playingSongOf(album.id) || album.song;
  return song && song.trackId ? { id: song.trackId, itemType: 't' } : { id: album.id, itemType: 'a' };
}

/** Counts a song that came into (or left) Liked Songs from the lists, for "Your listening": one per action, however many songs it moved. */
const countLiked = async (on, id) => send({ type: MSG.LISTEN, kind: on ? 'liked' : 'unliked', ...listenSource(listOfAlbum(id).view, await poolAlbum(id)) }).catch(() => {});

/**
 * Heart: the Bandcamp wishlist, for the song of the card. Adding counts only if Bandcamp confirms; removing is best effort.
 * A song added to the wishlist goes into Liked Songs too (when it is known and not there yet). Taking the heart off leaves it in Liked
 * Songs: Bandcamp takes an album out of the wishlist when it is bought, and the song should not go with it.
 */
export async function setWish(id, on, fromList = true) {
  if (busyHearts.has(id)) return;
  const album = await poolAlbum(id);
  if (!album) return;
  busyHearts.add(id);
  const card = findCard(id);
  if (card) paintWish(card, on); // optimistic; rolled back on failure
  try {
    const target = wishTarget(album, on);
    const result = await requestWishlistOp(on ? 'add' : 'remove', { id: target.id, artistId: album.artistId, itemType: target.itemType });
    if (!result.ok && on) {
      if (card) paintWish(card, false);
      toast("Couldn't add it to your wishlist. Try again.");
      return;
    }
    if (!on) toast(result.ok ? 'Removed from your wishlist' : "Couldn't confirm the wishlist removal.");
    if (on) {
      noteGoodMoment();
      session.wished.add(id);
      if (target.itemType === 't') session.wishedSongs.set(id, target.id);
      const song = playingSongOf(id) || album.song;
      const known = song && song.title && Number.isInteger(song.i);
      if (known && !session.saved.has(`${id}:${song.i}`)) await setSongs([{ id, i: song.i, title: song.title }], true, 'Added to your wishlist and Liked Songs', fromList);
      else toast('Added to your wishlist');
    } else {
      session.wished.delete(id);
      session.wishedSongs.delete(id);
    }
    tell({ type: MSG.FEEDBACK, id, kind: on ? 'wish' : 'unwish', ...(on && target.itemType === 't' ? { trackId: target.id } : {}) });
    emit(true);
  } finally {
    busyHearts.delete(id);
  }
}

/** The + of the player bar: adds a song to (or takes it out of) Liked Songs. Its album then feeds the search like the library does. */
export async function setSave({ id, i, title }, on, fromList = false) {
  await setSongs([{ id, i, title }], on, on ? 'Added to Liked Songs' : 'Removed from Liked Songs', fromList);
}

async function setSongs(songs, on, message, fromList = false) {
  for (const { id, i, all } of songs) {
    if (on) { session.saved.add(`${id}:${i}`); if (all) session.savedAlbums.add(id); } else { session.saved.delete(`${id}:${i}`); session.savedAlbums.delete(id); }
  }
  emit(true);
  toast(message);
  await updateLiked(songs.map(({ id, i, title, all }) => ({ id, i, title: String(title || '').slice(0, 200), ...(all ? { all: true } : {}) })), on); // saved for good before anything else
  for (const { id, i, title } of songs) await tell({ type: MSG.FEEDBACK, id, kind: on ? 'save' : 'unsave', index: i, track: String(title || '').slice(0, 200) });
  if (fromList && songs.length) countLiked(on, songs[0].id);
  if (on) noteGoodMoment();
}

/**
 * The + of a card: adds the song of the card to Liked Songs (or takes it out). A card whose song is not known adds all the songs of the
 * album, or, when the album was added whole, takes its songs out.
 */
export async function saveAlbumSong(id) {
  const album = await poolAlbum(id);
  if (album && album.song && album.song.title) {
    const song = { id, i: album.song.i, title: album.song.title };
    const on = !session.saved.has(`${id}:${song.i}`);
    await setSongs([song], on, on ? 'Added song to Liked Songs' : 'Removed song from Liked Songs', true);
    return;
  }
  if (session.savedAlbums.has(id)) { // already in: take the album's songs out
    const keys = [...session.saved].filter((key) => key.startsWith(`${id}:`));
    const saved = ((await loadState()) || {}).saved || [];
    const songs = keys.map((key) => Number(key.split(':')[1])).map((i) => ({ id, i, title: (saved.find((item) => item.id === id && item.i === i) || {}).title }));
    await setSongs(songs, false, 'Removed album from Liked Songs', true);
    return;
  }
  const songs = await albumSongs(id).catch(() => []);
  if (!songs.length) { toast("Couldn't read this album's songs. Try again."); return; }
  await setSongs(songs.map((song) => ({ ...song, all: true })), true, 'Added album to Liked Songs', true);
}

export async function dislikeAlbum(id) {
  const ids = visibleCardIds();
  const wasPlaying = currentId() === id;
  const from = listOfAlbum(id);
  // The next card; when the list that plays is not the one on the page, what would play next anyway.
  const nextCard = ids[ids.indexOf(id) + 1];
  const next = !wasPlaying ? null : !ids.includes(id) || playsElsewhere() ? whatIsNext() : nextCard ? { id: nextCard, index: null, context: 'list' } : null;
  session.dislikedThisVisit.add(id);
  const card = findCard(id);
  if (card) paintDislike(card, true);
  // Nothing below waits for the extension's background worker: it may be busy with a long job (a scan, a list being built) and
  // would only answer when it is done, and the music has to skip right now. The requests keep their order.
  // "Don't show music like this": the album, its artist and what is closely tied to it stop coming. Inside a genre list that holds only for lists
  // of those genres (the genres go along); anywhere else it holds everywhere. The wishlist is not touched: only the heart changes it.
  const feedback = send({ type: MSG.FEEDBACK, id, kind: 'dislike', ...(from.view === 'tags' ? { tags: from.keys } : {}) }).catch(() => undefined);
  const replacement = card && card.closest('#discover-grid') ? Promise.resolve(null) : requestReplacement(from); // a new album takes the place of one of the user's own, not of one of Bandcamp's discovery
  if (wasPlaying) {
    continueAfterRemoval(next);
    if (!next) replacement.then((newId) => newId && playAlbum(newId, null, 'list', from.name)); // it was the last one: the new album plays when it arrives
  }
  emit(true);
  await feedback;
}

/**
 * Asks for one new album at the end of a list, in the background: it can take a while, so nothing waits for it.
 */
const requestReplacement = ({ view, keys, artist }) => send({ type: MSG.EXTEND_LIST, view, ...askedFor({ keys, artist }) })
  .then((reply) => (reply && reply.ok ? reply.id : null))
  .catch(() => null);

/** Back to neutral. */
export async function undoDislike(id) {
  session.dislikedThisVisit.delete(id);
  const card = findCard(id);
  if (card) paintDislike(card, false);
  emit(true);
  await tell({ type: MSG.FEEDBACK, id, kind: 'undislike' });
}

/** Runs requests saved earlier (removals that failed) now that the profile tab is open. */
export async function flushWishlistQueue() {
  if (flushing) return;
  flushing = true;
  let added = 0;
  try {
    for (;;) {
      const queue = ((await loadState()) || {}).wishQueue || [];
      const entry = queue.find((item) => !failedThisLoad.has(item.id));
      if (!entry) break;
      const result = await requestWishlistOp(entry.op, { id: entry.id, artistId: entry.bandId });
      if (!result.ok && entry.op === 'add') { failedThisLoad.add(entry.id); continue; }
      if (result.ok && entry.op === 'add') added++;
      if (!await tell({ type: MSG.WISHLIST_DONE, id: entry.id })) break;   // (no answer: the entry may still be in the queue, and would be asked for again and again)
    }
    if (added) toast(added === 1 ? 'Added to your wishlist. Reload the page to see it there.' : `${added} albums added to your wishlist. Reload the page to see them there.`);
  } finally {
    flushing = false;
  }
}

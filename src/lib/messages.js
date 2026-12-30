// Message protocol between the extension's pages / content script and the service worker.
// Every message is validated and normalised here before it is acted upon (the sender is checked in the service worker).
import { readBackup } from './backup.js';
import { cleanArtist, isTagKey, toNumericId } from './bandcamp.js';
import { LISTEN_KINDS, cleanSource } from './listening.js';

export const MSG = Object.freeze({
  REFRESH: 'refresh',
  FEEDBACK: 'feedback',
  WISHLIST_OP: 'wishlist-op',        // content script -> runs Bandcamp's own wishlist function inside the profile tab
  WISHLIST_QUEUE: 'wishlist-queue',  // remember an operation for later (a failure)
  WISHLIST_DONE: 'wishlist-done',
  MARK_PLAYED: 'mark-played',        // a song of this album played, or was skipped at once (the album and its artist are kept out of the next days' lists)
  EXTEND_LIST: 'extend-list',        // more albums at the end of a list: one when the user hides one, 50 at a time for the radio
  MORE_DISCOVER: 'more-discover',    // "Load more albums" under the last section of a genre list, or of an artist's
  COLOR_SCHEME: 'color-scheme',      // { dark } reported by a page, to pick the toolbar icon that suits the theme
  OPEN_MAIN: 'open-main',            // open the daily recs tab (asks to sign in first when needed)
  OPEN_WHATS_NEW: 'open-whats-new',  // the profile tab asks to open the What's new page
  APPLY_UPDATE: 'apply-update',      // the profile tab asks to load the new version that is waiting
  FILL_SONGS: 'fill-songs',          // the page asks for the song of cards that do not have one yet (lists made by an older version)
  IMPORT_BACKUP: 'import-backup',    // { backup } the content of a backup file, to add to what is here (see backup.js)
  LISTEN: 'listen',                  // { kind: 'played' | 'heard' } a song of the lists played for a while, or to the end (counted for About)

});

const FEEDBACK_KINDS = Object.freeze(['like', 'unlike', 'dislike', 'undislike', 'wish', 'unwish', 'save', 'unsave']);
const WISHLIST_OPS = Object.freeze(['add', 'remove']);
const WISHLIST_ITEM_TYPES = Object.freeze(['a', 't']);   // an album, or a song (a track of an album)
export const MAX_FILL_SONGS = 20;    // cards asked for at a time
const MAX_EXTEND_COUNT = 60;   // albums asked for at once at the end of a list (the radio asks for 50)
const MAX_LABEL_LENGTH = 40;   // the text typed for a tag

/** The tags of a message: only valid keys, five at most. */
const cleanTags = (tags) => (Array.isArray(tags) ? tags.filter(isTagKey).slice(0, 5) : []);

/** The text typed for some of the tags ({ key: text }): only for tags of the message, as short plain text. Nothing when there is none. */
function cleanLabels(labels, tags) {
  if (!labels || typeof labels !== 'object' || Array.isArray(labels)) return {};
  const clean = {};
  for (const key of tags) {
    const text = typeof labels[key] === 'string' ? labels[key].replace(/[\u0000-\u001f]/g, ' ').trim().toLowerCase().slice(0, MAX_LABEL_LENGTH) : '';
    if (text) clean[key] = text;
  }
  return clean;
}

/** The artist of a message about their list, as { artist: { id, name, url } }; nothing in the others. A list of an artist with a bad one is refused (see parseMessage). */
function cleanArtistOf(raw) {
  const artist = cleanArtist(raw.artist);
  return artist ? { artist } : {};
}

/** Returns the normalised message, or null if it isn't a well-formed message of ours. */
export function parseMessage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = toNumericId(raw.id);
  if ((raw.mode === 'artist' || raw.view === 'artist') && !cleanArtist(raw.artist)) return null;
  switch (raw.type) {
    case MSG.REFRESH:
    {
      const tags = cleanTags(raw.tags);
      const labels = cleanLabels(raw.labels, tags);
      return {
        type: raw.type, force: raw.force === true, mode: ['surprise', 'tags', 'artist'].includes(raw.mode) ? raw.mode : 'best',
        tags, ...cleanArtistOf(raw), ...(Object.keys(labels).length ? { labels } : {}),
      };
    }
    case MSG.EXTEND_LIST:
      return {
        type: raw.type, view: ['surprise', 'tags', 'artist'].includes(raw.view) ? raw.view : 'best',
        count: Number.isInteger(raw.count) && raw.count >= 1 && raw.count <= MAX_EXTEND_COUNT ? raw.count : 1,
        tags: cleanTags(raw.tags), ...cleanArtistOf(raw),
      };
    case MSG.MORE_DISCOVER:
      return { type: raw.type, tags: cleanTags(raw.tags), ...cleanArtistOf(raw) };
    case MSG.COLOR_SCHEME:
      return { type: raw.type, dark: raw.dark === true };
    case MSG.OPEN_MAIN:
    case MSG.OPEN_WHATS_NEW:
    case MSG.APPLY_UPDATE:
      return { type: raw.type };
    case MSG.FILL_SONGS: {
      const ids = (Array.isArray(raw.ids) ? raw.ids : []).map(toNumericId).filter(Boolean).slice(0, MAX_FILL_SONGS);
      return ids.length ? { type: raw.type, ids } : null;
    }
    case MSG.FEEDBACK:
    {
      if (!id || !FEEDBACK_KINDS.includes(raw.kind)) return null;
      // a dislike made inside a genre list says which genres were selected: it is then scoped to them
      const tags = cleanTags(raw.tags);
      if (raw.kind === 'save' || raw.kind === 'unsave') { // the Liked list holds tracks: which one of the album
        const index = Number.isInteger(raw.index) && raw.index >= 0 && raw.index < 1000 ? raw.index : -1;
        const track = typeof raw.track === 'string' ? raw.track.replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) : '';
        return index < 0 ? null : { type: raw.type, id, kind: raw.kind, index, track };
      }
      if (raw.kind === 'wish') { // the heart of a card is for one song: which one
        const trackId = toNumericId(raw.trackId);
        return trackId ? { type: raw.type, id, kind: raw.kind, trackId } : { type: raw.type, id, kind: raw.kind };
      }
      return tags.length ? { type: raw.type, id, kind: raw.kind, tags } : { type: raw.type, id, kind: raw.kind };
    }
    case MSG.WISHLIST_OP:
    case MSG.WISHLIST_QUEUE: {
      const bandId = toNumericId(raw.bandId);
      const itemType = WISHLIST_ITEM_TYPES.includes(raw.itemType) ? raw.itemType : 'a';
      return id && bandId && WISHLIST_OPS.includes(raw.op) ? { type: raw.type, op: raw.op, id, bandId, itemType } : null;
    }
    case MSG.IMPORT_BACKUP: {
      const backup = readBackup(raw.backup);
      return backup ? { type: raw.type, backup } : null;
    }
    case MSG.LISTEN:
      return LISTEN_KINDS.includes(raw.kind) ? { type: raw.type, kind: raw.kind, ...cleanSource(raw) } : null;
    case MSG.WISHLIST_DONE:
    case MSG.MARK_PLAYED:
      return id ? { type: raw.type, id } : null;
    default:
      return null;
  }
}

// Reading from storage and talking to the service worker.
import { LIKED_KEY, PICKED_KEY, STATE_KEY, STATUS_KEY, isStatusStale } from '../../lib/storage-keys.js';
import { changeLiked, mirrorLiked } from '../../lib/liked.js';
import { todayKey } from '../../lib/state.js';
import { cleanArtist } from '../../lib/bandcamp.js';

export const send = (message) => chrome.runtime.sendMessage(message);

/** What a message about a list says it was asked for: its artist, or its genres. */
export const askedFor = ({ keys = [], artist }) => (artist ? { artist } : { tags: keys });

const NO_ANSWER = /message (channel|port) closed|Receiving end does not exist/i;

/**
 * A message whose answer the page does not need. The service worker can be turned off before it answers (the extension was updated or reloaded, or
 * Chrome stopped a long job): that is not an error, and gives undefined. Any other failure is thrown, also a lost context, which shows the notice to reload.
 */
export async function tell(message) {
  try { return await send(message); } catch (error) {
    if (NO_ANSWER.test(String((error && error.message) || error))) return undefined;
    throw error;
  }
}

export async function loadState() {
  const stored = await chrome.storage.local.get([STATE_KEY, LIKED_KEY]);
  return mirrorLiked(stored[STATE_KEY] || null, stored[LIKED_KEY]);   // the Liked Songs come from their own key
}

/** Adds or removes songs of the Liked Songs and writes them at once: it does not wait for the service worker, which may be busy with a run. `songs`: { id, i, title, all? } (see withSongs). */
export const updateLiked = (songs, on) => changeLiked(chrome.storage.local, songs, on, async () => ((await loadState()) || {}).saved || []);

export async function loadStatus() {
  const status = (await chrome.storage.session.get(STATUS_KEY))[STATUS_KEY] || null;
  // A run that stopped reporting (worker killed) must not keep the page in "loading" forever.
  return isStatusStale(status) ? { ...status, running: false } : status;
}

/** What the user chose today ({ view, tags, artist, last }; for a list of an artist, `tags` has their id; `last`: see session.last), or null when they haven't chosen yet (then the opening screen shows). */
export async function pickedToday() {
  const picked = (await chrome.storage.local.get(PICKED_KEY))[PICKED_KEY];
  if (!picked || picked.date !== todayKey()) return null;
  const artist = picked.view === 'artist' ? cleanArtist(picked.artist) : null;
  if (picked.view === 'artist' && !artist) return null;
  const last = picked.last || {};
  return { view: picked.view, tags: picked.tags || [], artist, last: { artist: cleanArtist(last.artist), tags: (Array.isArray(last.tags) ? last.tags : []).filter((tag) => typeof tag === 'string') } };
}
export const savePicked = (view, tags = [], artist = null, last = {}) => chrome.storage.local.set({ [PICKED_KEY]: { date: todayKey(), view, tags, ...(artist ? { artist } : {}), last } });

/** A song of the list on screen played: the tag "new list" of the tab has done its job (it is on until the list of the day is played). */
export async function markPickedPlayed() {
  const picked = (await chrome.storage.local.get(PICKED_KEY))[PICKED_KEY];
  if (picked && picked.date === todayKey() && !picked.played) await chrome.storage.local.set({ [PICKED_KEY]: { ...picked, played: true } });
}

/** Calls `onChange` whenever the stored state or the run status changes; `progressOnly` is true when only the status did. */
export function watchStorage(onChange) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[STATE_KEY] || changes[LIKED_KEY])) onChange({ progressOnly: false });
    else if (area === 'session' && changes[STATUS_KEY]) onChange({ progressOnly: true });
  });
}

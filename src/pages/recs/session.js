// State shared by the page modules. Kept in one place so every module sees the same values and nothing depends on
// module evaluation order.
export const HOST_ORIGIN = 'https://bandcamp.com';

export const session = {
  /** Which list the page is on: 'best' (always on open), 'surprise', 'tags' or 'artist'. The page goes to it as soon as it is picked. */
  view: 'best',
  /** The order of the lists: 'relevance' or 'newest' (see list-places.js). */
  sort: 'relevance',
  /** What the list on screen was asked for: the genres of a 'tags' list (normalised keys), or the id of the artist of an 'artist' one. */
  tagKeys: [],
  /** The artist of the 'artist' list on screen, { id, name, url } (null for the other lists). */
  artist: null,
  /** What Artist and Tags were last asked for today: their buttons keep it, and go back to that list, while the page is on another one. */
  last: { artist: null, tags: [] },
  /** The lists that were asked for and have no answer yet, { view, keys }: also the ones the user left while they were made. */
  making: new Set(),
  /** The list that plays: { name (see listName; '' when no list does), on (false while it is paused) }. */
  sounding: { name: '', on: false },
  /** The latest status of a run, as storage has it. */
  status: null,
  /** True while the opening screen ("What do you want to hear today?") is showing. */
  landing: false,
  /** The list the page is on, while it is not there yet: { view, keys, artist, sawRunning, refused }. Placeholders stand for its albums. */
  pending: null,
  /** Latest `state` read from storage (null until loaded). */
  state: null,
  /** Albums disliked during this visit: they stay on the page (dimmed) so the dislike can be undone. */
  dislikedThisVisit: new Set(),
  /** Tracks in the Liked list, as "albumId:trackNumber" (the + of the player bar). */
  saved: new Set(),
  /** Albums that were added whole to Liked Songs (the + of a card): only these show as added on their card. */
  savedAlbums: new Set(),
  /** Albums the user put in the wishlist from here (the heart). */
  wished: new Set(),
  /** For each of them, the id of the song that was put in the wishlist. */
  wishedSongs: new Map(),
  /** True when a list for today exists, which is when the player bar is shown even if nothing is playing. */
  hasList: false,
  /** True until a list has been drawn: nothing was on screen yet, so nothing can be playing while the chosen one is built. The loading line offers a song to play only while it is true. */
  fresh: true,
  /** True while a run is building a list: the loading line offers a song to listen to meanwhile. */
  running: false,
  /** The day (todayKey) the lists on screen belong to. */
  loadedDay: '',
  /** True from the moment the day changes until the user asks for the new recommendations: the list on screen stays as it is, and the notice is showing. */
  newDay: false,
};

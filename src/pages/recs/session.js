// State shared by the page modules. Kept in one place so every module sees the same values and nothing depends on
// module evaluation order.
export const HOST_ORIGIN = 'https://bandcamp.com';

export const session = {
  /** Which saved list is on screen: 'best' (always on open), 'surprise', 'tags' or 'artist'. Switching costs nothing once a list exists. */
  view: 'best',
  /** What the list on screen was asked for: the genres of a 'tags' list (normalised keys), or the id of the artist of an 'artist' one. */
  tagKeys: [],
  /** The artist of the 'artist' list on screen, { id, name, url } (null for the other lists). */
  artist: null,
  /** True while the opening screen ("What do you want to hear today?") is showing. */
  landing: false,
  /** A list that is being built: { view, keys, artist, sawRunning }. The page switches to it as soon as it is ready. */
  pending: null,
  /** "Refresh list" was pressed and its answer did not come yet: { view, keys, artist, sawRunning }. The list on screen stays until the new one takes its place. */
  refreshing: null,
  /** True from the moment "Refresh list" was pressed until the page is loaded again: the button stays off. */
  refreshed: false,
  /** When this page was opened (ms): a Tags or Artist list made after that is new, any other was opened again. */
  openedAt: Date.now(),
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
  /** True until a list has been drawn: nothing was on screen yet, so there is no other list to show while the chosen one is built. The loading box offers a song to play only while it is true. */
  fresh: true,
  /** True while a run is building a list: the loading box offers a song to listen to meanwhile. */
  running: false,
  /** The day (todayKey) the lists on screen belong to. */
  loadedDay: '',
  /** True from the moment the day changes until the user asks for the new recommendations: the list on screen stays as it is, and the notice is showing. */
  newDay: false,
};

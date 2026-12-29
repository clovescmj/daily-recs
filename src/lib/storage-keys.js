// Storage layout.
//   local   "state"   – long-lived data (library snapshot, candidates, taste, today's list)
//   session "status"  – progress of the current run (tiny, in memory only, cleared when the browser closes)
//   local   "likedSongs" – the Liked Songs list, apart from "state" so that nothing that rebuilds or resets the state can touch it (see liked.js)
//   local   "listPlaces" – where each list of the day is and what played from it. Only the page writes it: the service worker saves "state" whole at the end of a run
//   sync    "taste:*" – likes/dislikes, see taste-sync.js
export const STATE_KEY = 'state';
export const STATUS_KEY = 'status';
export const LIKED_KEY = 'likedSongs';
export const PLACES_KEY = 'listPlaces';   // see list-places.js
export const DECISIONS_KEY = 'decisions';   // what was hidden, wishlisted or liked, and why (see decisions.js)
export const UPDATE_KEY = 'updateAvailable';   // { version, at }: a new version was downloaded and waits to be loaded (the notice with the Update button)
export const NEWS_SEEN_KEY = 'newsSeen';       // the title of the last block of What's new that the user closed in the notice
export const WHATS_NEW_KEY = 'whatsNew';   // { version, at }: a major update was installed and its news were not opened yet (a dot on the toolbar icon)
export const REVIEW_KEY = 'reviewAsk';   // the record of the request for a review in the store (days of use, how it went; see review.js)
export const LISTENING_KEY = 'listening';   // songs played, heard to the end, saved and hidden, counted for the About page (see listening.js)
export const BROWSER_ID_KEY = 'browserId';   // a random name for this browser, so a backup says who counted what (see backup.js)
export const IMPORTED_KEY = 'importedCounts';   // { browser id: counts } what "Your listening" got from the backups of other browsers
export const PICKED_KEY = 'pickedDate';   // the day the user last chose what to hear (the opening screen shows once a day)

/** A run that has not reported progress for this long is considered dead (e.g. the service worker was terminated). */
const STALE_STATUS_MS = 2 * 60 * 1000;

/** True when a status claims to be running but stopped reporting progress. */
export const isStatusStale = (status, now = Date.now()) => Boolean(status && status.running && now - (status.updatedAt || 0) > STALE_STATUS_MS);

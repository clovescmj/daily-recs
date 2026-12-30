// A list the user asked for is "pending" until the run that builds it ends. The page is already on it: its title, and placeholders for the albums.
import { tagListKey } from './state.js';

/** Whether the status of a run is about the list { view, keys }. Another one may be running before it, or go on after the user left it. */
export function isAbout(status, { view, keys = [] }) {
  if (!status.mode) return true;   // (the end of a run that says no more)
  if (status.mode !== view) return false;
  if (view === 'artist') return Boolean(status.artist) && String(status.artist.id) === String(keys[0]);
  return view !== 'tags' || !status.tags || tagListKey(status.tags) === tagListKey(keys);
}

/**
 * What to do with a pending list after the state or the run status changed:
 *  - 'ready':   the list exists (show it);
 *  - 'running': its run is going on (remember that it was seen running);
 *  - 'ended':   the run is over and there is no list (an error, or no album of that genre): the status box says why;
 *  - 'waiting': the run has not started yet.
 */
export function pendingOutcome(pending, { hasList, running }) {
  if (hasList) return 'ready';
  if (running) return 'running';
  return pending.sawRunning ? 'ended' : 'waiting';
}

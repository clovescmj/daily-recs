// Export and import of the backup file, for the About page and for the window of the Liked Songs list. The file is built here, from what is
// stored. An import goes through the service worker, which is the one that writes the state. `say(text)` shows how it goes.
import { backupName, buildBackup, readBackup } from '../../lib/backup.js';
import { MSG } from '../../lib/messages.js';
import { emptyState, migrateState } from '../../lib/state.js';
import { BROWSER_ID_KEY, DECISIONS_KEY, IMPORTED_KEY, LIKED_KEY, LISTENING_KEY, STATE_KEY } from '../../lib/storage-keys.js';
import { downloadFile } from './download.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export async function exportBackup(say) {
  try {
    const stored = await chrome.storage.local.get([STATE_KEY, LIKED_KEY, LISTENING_KEY, IMPORTED_KEY, DECISIONS_KEY, BROWSER_ID_KEY]);
    if (!stored[STATE_KEY] && !stored[LIKED_KEY]) { say('There is nothing to export yet.'); return; }
    const id = stored[BROWSER_ID_KEY] || crypto.randomUUID();
    if (!stored[BROWSER_ID_KEY]) await chrome.storage.local.set({ [BROWSER_ID_KEY]: id });
    const state = migrateState(stored[STATE_KEY] || emptyState());
    const backup = buildBackup({
      id, version: chrome.runtime.getManifest().version, state, liked: stored[LIKED_KEY] || state.saved,
      listening: stored[LISTENING_KEY], imported: stored[IMPORTED_KEY], decisions: stored[DECISIONS_KEY],
    });
    const name = backupName();
    downloadFile(new Blob([JSON.stringify(backup)], { type: 'application/json' }), name);
    say(`Exported to ${name}.`);
  } catch {
    say("Couldn't export the backup. Try again.");
  }
}

/** `file`: the one the user chose. It only adds what is missing (see lib/backup.js). */
export async function importBackup(file, say) {
  let backup = null;
  try { backup = readBackup(JSON.parse(await file.text())); } catch { /* not JSON */ }
  if (!backup) { say("This file isn't a Daily Recs backup, or it comes from a newer version."); return; }
  say('Importing… If a list is being made, this waits for it.');
  try {
    const answer = await chrome.runtime.sendMessage({ type: MSG.IMPORT_BACKUP, backup });
    if (!answer || !answer.ok) throw new Error('import failed');
    const { songs, played, hidden, albums } = answer.added;
    const parts = [[songs, 'liked song'], [played, 'played or skipped album'], [hidden, 'hidden album']].filter(([n]) => n).map(([n, word]) => plural(n, word));
    if (albums) parts.push(`the genres of ${plural(albums, 'album')}`);
    say(parts.length ? `Added: ${parts.join(', ')}.` : 'Everything in this backup was already here.');
  } catch {
    say("Couldn't import the backup. Try again: nothing is added twice.");
  }
}

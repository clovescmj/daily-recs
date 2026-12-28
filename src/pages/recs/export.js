// The window "Backup & export" of the Liked Songs list. It is drawn in the Bandcamp page (profile-tab.js); the files are made and read here, in the
// page of the extension, and every result goes back to the row of its action.
import { likedCsv, likedCsvName } from '../../lib/liked-csv.js';
import { exportBackup, importBackup } from '../shared/backup.js';
import { downloadFile } from '../shared/download.js';
import { loadState } from './data.js';
import { postToHost } from './host-bridge.js';

/** `action`: the id of the row in that window. */
const sayIn = (action) => (msg) => postToHost({ dr: 'backup', action, msg });

export const exportBackupFile = () => exportBackup(sayIn('export'));
export const importBackupFile = (file) => importBackup(file, sayIn('import'));

export async function exportLikedSongs() {
  const say = sayIn('csv');
  try {
    const state = (await loadState()) || {};
    const saved = state.saved || [];
    if (!saved.length) { say('There are no Liked Songs to export yet.'); return; }
    const name = likedCsvName();
    // (a byte order mark first, so spreadsheets read the accents)
    downloadFile(new Blob(['\uFEFF', likedCsv(saved, state.pool || {})], { type: 'text/csv;charset=utf-8' }), name);
    say(`Exported ${saved.length} ${saved.length === 1 ? 'song' : 'songs'} to ${name}.`);
  } catch {
    say("Couldn't export the songs. Try again.");
  }
}

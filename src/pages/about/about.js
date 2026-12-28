import { PROJECT_NAME, reportBugUrl, supportUrl } from '../../lib/config.js';
import { ADD_CIRCLE, BLOCK, decorativeIcon, HEART } from '../recs/icons.js';
import { listeningSummary } from '../../lib/listening.js';
import { BROWSER_ID_KEY, DECISIONS_KEY, IMPORTED_KEY, LIKED_KEY, LISTENING_KEY, STATE_KEY } from '../../lib/storage-keys.js';
import { backupName, buildBackup, readBackup } from '../../lib/backup.js';
import { MSG } from '../../lib/messages.js';
import { emptyState, migrateState } from '../../lib/state.js';
import { summary } from '../../lib/taste-sync.js';

const $ = (id) => document.getElementById(id);

$('version').textContent = chrome.runtime.getManifest().version;
$('feedback-link').href = supportUrl(chrome.runtime.id);
$('bug-link').href = reportBugUrl(chrome.runtime.getManifest().version, navigator.userAgent);
document.querySelectorAll('[data-name]').forEach((el) => { el.textContent = PROJECT_NAME; });

// The icons of the card buttons, next to their names under "What you get".
const ACTION_ICONS = { wishlist: HEART, like: ADD_CIRCLE, hide: BLOCK };
document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = decorativeIcon(ACTION_ICONS[el.dataset.icon]); });

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The box under "Sync": what the Google account holds, and when it last changed. */
async function showSyncSummary() {
  const value = $('sync');
  const when = $('sync-when');
  when.textContent = '';
  try {
    const s = await summary(chrome.storage.sync);
    if (!s) { value.textContent = 'Nothing saved yet'; return; }
    value.textContent = plural(s.dislikes, 'hidden album');
    if (s.updatedAt) when.textContent = `Last update: ${new Date(s.updatedAt).toLocaleString()}`;
  } catch {
    value.textContent = "Couldn't read your synced data";
  }
}

showSyncSummary();

/** "Your listening": the taste match and the four counts it comes from, kept on this computer by the service worker. */
async function showListening() {
  let record = null;
  try { record = (await chrome.storage.local.get(LISTENING_KEY))[LISTENING_KEY]; } catch { /* storage unavailable: show zeros */ }
  const s = listeningSummary(record);
  $('listening-empty').hidden = !s.empty;
  $('listening-data').hidden = s.empty;
  const count = (n) => Number(n || 0).toLocaleString('en-US');
  $('taste-match').textContent = s.rate;
  $('taste-match-detail').textContent = s.detail;
  for (const field of ['played', 'heard', 'saved', 'hidden']) $(`count-${field}`).textContent = count(s[field]);
  const since = s.since ? ` since ${new Date(s.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : '';
  $('listening-note').textContent = `Counted on this computer${since}.`;
}

showListening();
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && LISTENING_KEY in changes) showListening(); });

// Backup: the file is built here, from what is stored. An import goes through the service worker, which is the one that writes the state.
const tell = (message) => { $('backup-done').textContent = message; };

/** Builds the file and saves it as a download. `say` shows how it went. */
async function exportBackup(say) {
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
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(backup)], { type: 'application/json' }));
    link.download = backupName();
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    say(`Exported to ${link.download}.`);
  } catch {
    say("Couldn't export the backup. Try again.");
  }
}
$('backup-export').addEventListener('click', () => exportBackup(tell));

$('backup-import').addEventListener('click', () => $('backup-file').click());
$('backup-file').addEventListener('change', async () => {
  const [file] = $('backup-file').files;
  $('backup-file').value = '';   // (so the same file can be chosen again)
  if (!file) return;
  let backup = null;
  try { backup = readBackup(JSON.parse(await file.text())); } catch { /* not JSON */ }
  if (!backup) { tell("This file isn't a Daily Recs backup, or it comes from a newer version."); return; }
  $('backup-import').disabled = true;
  tell('Importing… If a list is being made, this waits for it.');
  try {
    const answer = await chrome.runtime.sendMessage({ type: MSG.IMPORT_BACKUP, backup });
    if (!answer || !answer.ok) throw new Error('import failed');
    const { songs, played, hidden, albums } = answer.added;
    const parts = [[songs, 'liked song'], [played, 'played or skipped album'], [hidden, 'hidden album']].filter(([n]) => n).map(([n, word]) => plural(n, word));
    if (albums) parts.push(`the genres of ${plural(albums, 'album')}`);
    tell(parts.length ? `Added: ${parts.join(', ')}.` : 'Everything in this backup was already here.');
    showSyncSummary();
  } catch {
    tell("Couldn't import the backup. Try again: nothing is added twice.");
  }
  $('backup-import').disabled = false;
});

// Clear saved data: the local copy first (so the sync that follows has nothing to send back), then the part kept in the Google account.
// A window asks first; closing it in any way but "Clear everything" changes nothing.
const clearDialog = $('clear-dialog');
const tellClear = (message) => { $('clear-status').textContent = message; };
$('clear-data').addEventListener('click', () => { $('clear-done').textContent = ''; tellClear(''); clearDialog.showModal(); });
$('clear-no').addEventListener('click', () => clearDialog.close());
$('clear-backup').addEventListener('click', () => exportBackup(tellClear));
clearDialog.addEventListener('click', (event) => { if (event.target === clearDialog) clearDialog.close(); });   // (the dark area around it)
$('clear-yes').addEventListener('click', async () => {
  try {
    await chrome.storage.local.clear();
    await chrome.storage.sync.clear();
    await chrome.storage.session.clear();
    try { localStorage.clear(); } catch { /* storage unavailable */ }
    $('clear-done').textContent = 'Saved data cleared. Open Daily Recs again to start fresh.';
  } catch {
    $('clear-done').textContent = "Couldn't clear everything. Try again.";
  }
  clearDialog.close();
  showSyncSummary();
  showListening();
});

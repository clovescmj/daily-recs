// "Refresh list" of a Tags or Artist list: in the header, and at the end of the list. One search for each visit: once it was pressed, every one of them
// stays off until the page is loaded again.
import { session } from './session.js';

const TITLE = "Search again for albums you haven't played";
const USED_TITLE = 'Reload the page to refresh again';

/** The button for the end of the list (the one of the header is in recs.html). */
export const refreshButtonHtml = () => `<button type="button" class="dr-button" data-refresh-list title="${session.refreshed ? USED_TITLE : TITLE}"${session.refreshed ? ' disabled' : ''}>Refresh list</button>`;

/** `busy`: a list is being made, so it rests for now. */
export function syncRefreshButtons(busy) {
  document.querySelectorAll('[data-refresh-list]').forEach((button) => {
    button.disabled = busy || session.refreshed;
    button.title = session.refreshed ? USED_TITLE : TITLE;
  });
}

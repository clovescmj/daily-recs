// Content script for bandcamp.com. Adds a "daily recs" tab next to collection / wishlist / followers on the user's OWN
// profile, and shows the extension page in an iframe under it. The Bandcamp-style player bar lives in this page (the
// audio plays inside the iframe; the bar only draws state and sends commands).
// Classic script: content scripts can't import modules, so the few shared constants are repeated here.
(() => {
  const TAB_CLASS = 'dr-tab';
  const HASH = '#dailyrecs';
  const EXTENSION_ORIGIN = new URL(chrome.runtime.getURL('')).origin;
  const WISHLIST_OP_MESSAGE = 'wishlist-op';           // keep in sync with MSG.WISHLIST_OP (src/lib/messages.js)
  const OPS = ['add', 'remove'];
  // The request for a review in the store: one text, one action and one link, for the notice that comes after some days of use and for the line at the
  // bottom of the window of what's new. Opening the link in either one answers the request (it never comes back).
  const REVIEW_TEXT = 'Enjoying Daily Recs?';
  const REVIEW_ACTION = 'Leave a review';
  // The store's own ID, not chrome.runtime.id: a copy loaded from a folder or installed from the zip has another ID, and its link would lead to a page that does not exist.
  const STORE_ID = 'fefclbgoafhlnelkmbhcjbafoimgnako';
  const reviewUrl = () => `https://chromewebstore.google.com/detail/${STORE_ID}/reviews`;
  const MAX_TOAST_LENGTH = 200;
  const ICON_PATH = /^M[MLHVQTZmlhvqtz\d\s.,-]{1,4000}$/;   // the path of an icon, and nothing else
  const TOAST_MS = 4500;
  const REINJECT_DELAY_MS = 150;
  const TOOLBAR_RECHECK_MS = [400, 1500];

  const WAIT_FOR_TABS_MS = 10000;

  /** Lifts the early "keep the collection out of sight" mark (early.js): the panel is open, or there is no panel to wait for. */
  const showProfile = () => document.documentElement.classList.remove('dr-pending');

  /** Calls `callback` with the profile's tab bar as soon as it exists (Bandcamp renders it client-side). */
  function whenTabsExist(callback) {
    const found = document.getElementById('grid-tabs');
    if (found) { callback(found); return; }
    const observer = new MutationObserver(() => {
      const tabs = document.getElementById('grid-tabs');
      if (!tabs) return;
      observer.disconnect();
      callback(tabs);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => { observer.disconnect(); showProfile(); }, WAIT_FOR_TABS_MS); // not a collection page: stop looking
  }

  function start(tabsContainer) {
  const state = { tab: null, tagEl: null, frame: null, bar: null, isOpen: false, lastNow: null };
  const isNumericId = (value) => /^\d{1,20}$/.test(String(value));

  // ── Page facts ────────────────────────────────────────────────────────────────────────────────────────────────

  function readPageData() {
    try { return JSON.parse(document.querySelector('#pagedata').dataset.blob); } catch { return null; }
  }

  async function isOwnPage(data) {
    if (!data || !data.fan_data) return false;
    if (data.fan_data.is_own_page) return true;
    try { // fallback: is the signed-in fan the owner of this page?
      const summary = await (await fetch('/api/fan/2/collection_summary', { credentials: 'include' })).json();
      return Boolean(summary) && !summary.error && String(summary.fan_id) === String(data.fan_data.fan_id);
    } catch { return false; }
  }

  /** The list of today was picked and none of its songs played yet: the tab says it is a new list. */
  async function hasNewList() {
    const { pickedDate: picked } = await chrome.storage.local.get('pickedDate');
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return Boolean(picked && picked.date === today && !picked.played);
  }

  const collectionGrids = () => [...(tabsContainer.closest('#grids') || document).querySelectorAll('.grid')]
    .filter((grid) => grid.parentElement && grid.parentElement.id === 'grids');

  /**
   * The "search your collection / hide all / unhide all" bars exist only for the owner and have no stable id. There is one
   * per tab (collection, wishlist), and only the active tab's is visible, so every one is found through its search box
   * and climbed up to the largest block that contains neither the tabs, nor the grids, nor our panel.
   */
  function findToolbars() {
    const grids = collectionGrids();
    const toolbars = new Set();
    for (const input of document.querySelectorAll('input[placeholder*="search" i]')) {
      if (input.closest('#fan-bio-vm')) continue;
      let el = input;
      while (el.parentElement) {
        const parent = el.parentElement;
        const containsOurs = parent === document.body || parent.contains(tabsContainer) || (state.frame && parent.contains(state.frame));
        if (containsOurs || grids.some((grid) => parent.contains(grid))) break;
        el = parent;
      }
      toolbars.add(el);
    }
    return [...toolbars];
  }

  /** Hides the search bars. Bandcamp may draw the other tab's bar a moment after the switch, so it is repeated. */
  function hideToolbars() {
    findToolbars().forEach((toolbar) => toolbar.classList.add('dr-hidden'));
    TOOLBAR_RECHECK_MS.forEach((delay) => setTimeout(() => { if (state.isOpen) findToolbars().forEach((toolbar) => toolbar.classList.add('dr-hidden')); }, delay));
  }

  /** Aligns the panel with the other tabs' column (width and left edge of the tab bar). */
  function alignFrame() {
    if (!state.frame) return;
    const tabs = tabsContainer.getBoundingClientRect();
    const parent = state.frame.parentElement.getBoundingClientRect();
    state.frame.style.width = `${tabs.width}px`;
    state.frame.style.marginLeft = `${tabs.left - parent.left}px`;
  }
  window.addEventListener('resize', alignFrame);

  // ── Messages to / from the iframe ─────────────────────────────────────────────────────────────────────────────

  const sendCommand = (cmd, v) => state.frame && state.frame.contentWindow.postMessage({ dr: 'cmd', cmd, v }, EXTENSION_ORIGIN);

  /** A confirmation (a song added, a wishlist change): one line that goes away by itself. */
  function showToast(message, icon, name) {
    DRNotice.show({
      id: 'toast',
      text: message,
      icon,
      name,
      closable: false,
      autoHide: TOAST_MS,
    });
  }

  async function forwardWishlistRequest({ rid, op, id, bandId, itemType }) {
    const reply = (result) => state.frame && state.frame.contentWindow.postMessage({ dr: 'wishResult', rid, ...result }, EXTENSION_ORIGIN);
    try {
      const result = await chrome.runtime.sendMessage({ type: WISHLIST_OP_MESSAGE, op, id, bandId, itemType });
      reply({ ok: Boolean(result && result.ok), error: result && result.error });
    } catch (error) {
      reply({ ok: false, error: String((error && error.message) || error) });
    }
  }

  /** Albums came above others: `cards` says where each one was and is ([top, bottom, new top], in the order of the page). The first one the user sees stays where it is on the screen. */
  function keepCardsInPlace({ h, cards }) {
    state.frame.style.height = `${Math.ceil(h)}px`;
    lastMoveAt = Date.now();
    const line = Math.max(0, tabsContainer.getBoundingClientRect().bottom) - state.frame.getBoundingClientRect().top;   // (what is above it is under the bar of the tabs)
    const all = cards.filter((card) => Array.isArray(card) && card.length === 3 && card.every(Number.isFinite));
    if (!all.length || line <= all[0][0]) return;   // (at the top of the list: the new ones show there)
    const seen = all.find(([, bottom]) => bottom > line);
    if (seen && seen[0] !== seen[2]) window.scrollBy({ top: seen[2] - seen[0], behavior: 'instant' });
  }

  function handleFrameMessage(event) {
    const message = event.data;
    if (!state.frame || event.source !== state.frame.contentWindow || event.origin !== EXTENSION_ORIGIN) return;
    if (!message || typeof message !== 'object') return;
    switch (message.dr) {
      case 'height':
        if (Number.isFinite(message.h) && message.h > 0 && message.h < 100000) { state.frame.style.height = `${Math.ceil(message.h)}px`; lastMoveAt = Date.now(); }
        break;
      case 'moved':
        if (Number.isFinite(message.h) && message.h > 0 && message.h < 100000 && Array.isArray(message.cards)) keepCardsInPlace(message);
        break;
      case 'wish':
        if (Number.isInteger(message.rid) && OPS.includes(message.op) && isNumericId(message.id) && isNumericId(message.bandId)) {
          forwardWishlistRequest({ ...message, itemType: message.itemType === 't' ? 't' : 'a' });
        }
        break;
      case 'notice':
        if (message.kind === 'reload') showReloadNotice();
        else if (message.kind === 'newday') showNewDayNotice();
        else if (message.kind === 'newday-over') DRNotice.hide('newday');
        else if (message.kind === 'review') showReviewNotice();
        else if (message.kind === 'news' && typeof message.key === 'string' && typeof message.title === 'string') showNewsNotice(message.key.slice(0, 200), message.title.slice(0, 240), typeof message.text === 'string' ? message.text.slice(0, 240) : '', Array.isArray(message.items) ? message.items.filter((i) => typeof i === 'string').slice(0, 8).map((i) => i.slice(0, 240)) : [], message.action);
        break;
      case 'toast':
        if (typeof message.msg === 'string') showToast(message.msg.slice(0, MAX_TOAST_LENGTH), typeof message.icon === 'string' && ICON_PATH.test(message.icon) ? message.icon : '', typeof message.name === 'string' ? message.name.slice(0, MAX_TOAST_LENGTH) : '');
        break;
      case 'backup':   // how an action of the window "Backup & export" went
        if (typeof message.action === 'string' && typeof message.msg === 'string') sayBackup(message.action, message.msg.slice(0, MAX_TOAST_LENGTH));
        break;
      case 'close': // a click inside the page: the menu of the player bar closes too
        if (state.bar) state.bar.closeMenus();
        break;
      case 'now':
        // Updates are partial: the queue and the Liked list are only included when they changed, so keep the last ones. (The Liked list only until the
        // bar has drawn it: the bar counts the songs from there on, and it must have seen the list before the first song is added, to animate it.)
        if (!state.lastNow) resumePlace();
        state.lastNow = {
          ...message,
          queue: message.queue !== undefined ? message.queue : state.lastNow ? state.lastNow.queue : undefined,
          savedList: message.savedList !== undefined ? message.savedList : state.lastNow && !state.bar ? state.lastNow.savedList : undefined,
        };
        renderBar();
        break;
      default:
    }
  }
  window.addEventListener('message', handleFrameMessage);
  // The extension was reloaded or updated while the Bandcamp tab was open: this copy of the script is cut off from it. It takes the player bar away
  // and stays quiet (a reload of the tab brings the new version).
  window.addEventListener('unhandledrejection', (event) => {
    if (!/Extension context invalidated/i.test(String((event.reason && event.reason.message) || event.reason || ''))) return;
    event.preventDefault();
    showReloadNotice();   // (the page and the bar stay as they are: only the notice says that a reload is needed)
  });

  // ── Player bar ────────────────────────────────────────────────────────────────────────────────────────────────

  let sayBackup = () => {};

  /** The window "Backup & export" of the Liked Songs list. The page of the extension (the iframe) makes and reads the files; this only asks. */
  function showBackup() {
    const picker = document.createElement('input');   // (never put in the page: only opened from the button)
    picker.type = 'file';
    picker.accept = '.json,application/json';
    picker.addEventListener('change', () => {
      const [file] = picker.files;
      if (file) sendCommand('importBackup', file);
      picker.value = '';   // (so the same file can be chosen again)
    });
    sayBackup = DRNotice.modal({
      id: 'backup',
      title: 'Backup & export',
      sections: [{
        text: 'Take what you have here to another browser, or keep a copy.',
        rows: [
          { id: 'export', title: 'Export backup', text: 'One file with your Liked Songs, what you played, skipped or hid, your genres and your numbers.', label: 'Export', primary: true, onClick: () => sendCommand('exportBackup') },
          { id: 'import', title: 'Import backup', text: 'Adds what is missing here.', strong: 'Nothing you have is overwritten.', label: 'Import', onClick: () => picker.click() },
          { id: 'csv', title: 'Export songs as CSV', text: "Just the list of songs, for a spreadsheet. It can't be imported.", label: 'Export', onClick: () => sendCommand('exportLiked') },
        ],
      }],
      onClose: () => { sayBackup = () => {}; },
    });
  }

  function ensureBar() {
    if (state.bar) return state.bar;
    state.bar = BCPlayer.create({
      onCmd: (cmd, v) => (cmd === 'backup' ? showBackup() : sendCommand(cmd, v)),
    });
    document.body.appendChild(state.bar.el);
    return state.bar;
  }

  function renderBar() {
    const show = state.isOpen && state.lastNow && state.lastNow.has;
    if (!state.bar && !show) return;
    ensureBar().update({ ...(state.lastNow || {}), has: Boolean(show) });
    document.body.classList.toggle('dr-player-on', Boolean(show));
  }

  // ── Opening and closing the panel ─────────────────────────────────────────────────────────────────────────────

  function createFrame() {
    const frame = document.createElement('iframe');
    frame.id = 'dr-frame';
    frame.allow = 'autoplay';
    frame.title = 'Daily Recs: your recommendations';
    frame.scrolling = 'no';
    frame.src = chrome.runtime.getURL('src/pages/recs/recs.html');
    const anchor = document.querySelector('.grid-tabs-anchor') || tabsContainer.parentElement;
    anchor.insertAdjacentElement('afterend', frame);
    return frame;
  }

  function openPanel() {
    state.isOpen = true;
    tabsContainer.querySelectorAll('li').forEach((tab) => tab.classList.toggle('active', tab === state.tab));
    collectionGrids().forEach((grid) => grid.classList.add('dr-hidden'));
    document.body.classList.add('dr-open');                                     // hides Bandcamp's own player (CSS)
    document.querySelectorAll('audio').forEach((audio) => audio.pause());       // ...and stops whatever it was playing
    if (!state.frame) state.frame = createFrame();
    state.frame.hidden = false; // hidden (not removed) on exit, so the music keeps playing
    alignFrame();
    hideToolbars();
    renderBar();
    history.replaceState(null, '', HASH);
    showProfile();
  }

  function closePanel() {
    state.isOpen = false;
    sendCommand('pause'); // the bar disappears, so don't leave it playing in the dark
    renderBar();
    document.querySelectorAll('.dr-hidden').forEach((el) => el.classList.remove('dr-hidden'));
    document.body.classList.remove('dr-open');
    state.tab.classList.remove('active');
    if (state.frame) state.frame.hidden = true;
  }

  async function injectTab() {
    if (tabsContainer.querySelector(`.${TAB_CLASS}`)) return;
    if (!(await isOwnPage(readPageData()))) { showProfile(); return; }
    const tab = document.createElement('li');
    tab.className = TAB_CLASS;
    tab.dataset.tab = 'dailyrecs';
    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = 'daily recs';
    const badge = document.createElement('span');
    badge.className = 'dr-new-tag'; // the look of Bandcamp's "NEW" tag on the playlists tab; it goes after the name
    title.append(badge);
    tab.append(title);
    tabsContainer.appendChild(tab);
    state.tab = tab;
    state.tagEl = badge;
    updateTabTag();
    if (location.hash === HASH || takeReopenFlag()) openPanel(); else showProfile();
    watchForUpdate();
  }

  const REOPEN_KEY = 'dr-reopen';
  const RESUME_KEY = 'dr-resume';
  const RESUME_MAX_AGE_MS = 60 * 1000;
  /** The song in the bar and the second it is at, kept for the page that comes after the reload (after an update the extension can save nothing itself). */
  function keepPlace() {
    const now = state.lastNow;
    if (!now || !isNumericId(now.curId) || !(now.trackNo > 0)) return;
    sessionStorage.setItem(RESUME_KEY, JSON.stringify({ id: String(now.curId), i: now.trackNo - 1, time: now.cur || 0, playing: Boolean(now.playing), liked: now.context === 'liked', at: Date.now() }));
  }
  /** Hands that song to the player, once, as soon as the player answers. */
  function resumePlace() {
    try {
      const kept = JSON.parse(sessionStorage.getItem(RESUME_KEY));
      sessionStorage.removeItem(RESUME_KEY);
      if (kept && Date.now() - kept.at < RESUME_MAX_AGE_MS) sendCommand('resume', kept);
    } catch { /* nothing was kept */ }
  }
  /** Reloads the page and, if the daily recs tab was open, brings it back open (the address may not keep #dailyrecs). */
  function reloadKeepingTab() {
    try { if (state.isOpen) { sessionStorage.setItem(REOPEN_KEY, '1'); keepPlace(); } } catch { /* the reload still works */ }
    location.reload();
  }
  function takeReopenFlag() {
    try {
      const found = sessionStorage.getItem(REOPEN_KEY) === '1';
      sessionStorage.removeItem(REOPEN_KEY);
      return found;
    } catch { return false; }
  }

  let applyingUpdate = false;   // the Update button was clicked: the page reloads by itself, no notice is needed
  let reloadNeeded = false;     // the extension was updated under this tab: its notice replaces the others

  /**
   * There is news in this version: a modal with what the newest block of What's new says (its name, its text, a button to try it when it has one, and the improvements), and an X. Closing it (X, Escape, the veil) marks the block as seen (it is not shown again until there is a new one) and
   * takes the dot off the toolbar icon.
   */
  function showNewsNotice(key, title, text, items, action) {
    const [version, ...rest] = title.split(' · ');   // "1.8 · Start from any artist": the number and what is new
    const name = rest.join(' · ');
    if (reloadNeeded) return;   // the page needs a reload first: the news come back with the new code, if they were not seen
    const markSeen = () => chrome.storage.local.set({ newsSeen: key }).then(() => chrome.storage.local.remove('whatsNew')).catch(() => {});
    const canTry = Boolean(action && action.open === 'artist' && typeof action.label === 'string' && action.label);
    DRNotice.modal({
      id: 'news',
      title: "What's new",
      caption: `Version ${version}`,
      sections: [
        {
          title: name, main: true, text,
          action: canTry ? { label: action.label.slice(0, 40), onClick: () => { state.frame.focus(); sendCommand('openMenu', action.open); } } : null,
        },
        ...(items.length ? [{ title: 'Improvements', items }] : []),
      ],
      foot: chrome.runtime && chrome.runtime.id
        ? { text: REVIEW_TEXT, label: REVIEW_ACTION, url: reviewUrl(), onClick: () => sendCommand('reviewAnswer', 'accepted') }
        : null,
      onClose: markSeen,
    });
  }

  /**
   * A request for a review in the store (the page decides when: a few days of use and a good moment). The button opens the reviews of the
   * extension and the request never comes back; the X closes it, and it may come back once, much later. The page is told which one it was.
   */
  function showReviewNotice() {
    if (reloadNeeded || !chrome.runtime || !chrome.runtime.id) return;
    DRNotice.show({
      id: 'review',
      text: REVIEW_TEXT,
      action: {
        label: REVIEW_ACTION,
        onClick: () => {
          window.open(reviewUrl(), '_blank', 'noopener');
          sendCommand('reviewAnswer', 'accepted');
          DRNotice.hide('review');
        },
      },
      onClose: () => sendCommand('reviewAnswer', 'dismissed'),
    });
  }

  /** The extension was updated or reloaded with this tab open: this copy of the script is cut off from it. Only a reload brings the new one. */
  function showReloadNotice() {
    if (applyingUpdate) return;
    reloadNeeded = true;
    DRNotice.hide('update');
    DRNotice.show({
      id: 'reload',
      text: 'Daily Recs was updated. Reload this page to keep using it.',
      closable: false,
      action: { label: 'Reload', onClick: reloadKeepingTab },
    });
  }

  // ── A new version is waiting ──────────────────────────────────────────────────────────────────────────────────

  /** The day changed with this tab open: the list stays as it is until the button asks for the new one. */
  function showNewDayNotice() {
    if (reloadNeeded) return;
    DRNotice.show({
      id: 'newday',
      text: 'A new day has started',
      action: { label: 'Get new recs', onClick: () => { DRNotice.hide('newday'); sendCommand('newDay'); } },
    });
  }

  const CALM_MS = 2000;
  const CALM_CHECK_MS = 250;
  const CALM_MAX_WAIT_MS = 10000;
  let lastMoveAt = 0;   // when the list last changed its height (0: it has not drawn yet)
  let calmTimer = null;

  /**
   * Calls `callback` once the page has stopped moving (loaded, and the list still for CALM_MS), so that a notice coming in is the only thing that moves.
   * It does not wait more than CALM_MAX_WAIT_MS for that, but the time only counts while the user can see it: the tab in front and no window open.
   */
  function whenCalm(callback) {
    clearInterval(calmTimer);
    let since = Date.now();
    let seenAt = document.readyState === 'complete' ? since : 0;
    calmTimer = setInterval(() => {
      const now = Date.now();
      if (document.hidden || document.querySelector('.dr-modal')) { since = now; seenAt = now; return; }
      if (!seenAt && document.readyState === 'complete') seenAt = now;
      const drawn = !state.isOpen || lastMoveAt > 0;
      const calm = seenAt && drawn && now - Math.max(seenAt, lastMoveAt) >= CALM_MS;
      if (!calm && now - since < CALM_MAX_WAIT_MS) return;
      clearInterval(calmTimer);
      callback();
    }, CALM_CHECK_MS);
  }

  /** The service worker keeps `updateAvailable` when the browser downloaded a new version: a notice with an Update button says so. */
  async function showUpdateNotice() {
    let stored = null;
    try { stored = (await chrome.storage.local.get('updateAvailable')).updateAvailable; } catch { return; }
    if (!stored || typeof stored.version !== 'string') { clearInterval(calmTimer); DRNotice.hide('update'); return; }
    whenCalm(() => { if (!reloadNeeded && !applyingUpdate) drawUpdateNotice(stored.version); });
  }

  function drawUpdateNotice(version) {
    DRNotice.show({
      id: 'update',
      text: `Daily Recs ${version.slice(0, 20)} is ready to install.`,
      closable: false,
      action: {
        label: 'Update',
        onClick: () => {
          applyingUpdate = true;
          chrome.runtime.sendMessage({ type: 'apply-update' }).catch(() => {});
          setTimeout(reloadKeepingTab, 1500);   // the extension reloads itself; the page then comes back with the new version
        },
      },
    });
  }

  /**
   * The moment the extension is updated or reloaded, `chrome.runtime.id` is gone for this copy of the script: the notice appears then,
   * before anything fails (the page and the bar are left as they are).
   */
  function watchContext() {
    const alive = () => { try { return Boolean(chrome.runtime && chrome.runtime.id); } catch { return false; } };
    const timer = setInterval(() => {
      if (alive()) return;
      clearInterval(timer);
      showReloadNotice();
    }, 2000);
  }

  function watchForUpdate() {
    watchContext();
    showUpdateNotice();
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.updateAvailable) showUpdateNotice(); });
  }

  /** "daily recs new list": from the moment the list of the day is on screen until a song of it plays. A page left open past midnight keeps its old list: the notice says that a new day started, not the tag. */
  async function updateTabTag() {
    if (!state.tagEl) return;
    state.tagEl.textContent = (await hasNewList()) ? 'new list' : '';
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.pickedDate) updateTabTag();
  });

  // The toolbar icon reuses the profile tab by changing only the hash (no reload), so listen for it.
  window.addEventListener('hashchange', () => { if (state.tab && location.hash === HASH) openPanel(); });

  // Captured before Bandcamp's own handlers: our tab must not go through them (they don't know "dailyrecs").
  document.addEventListener('click', (event) => {
    if (!state.tab) return;
    if (event.target.closest(`.${TAB_CLASS}`)) {
      event.stopPropagation();
      event.preventDefault();
      openPanel();
    } else if (event.target.closest('#grid-tabs li') && state.frame && !state.frame.hidden) {
      closePanel(); // another tab: let Bandcamp carry on
    }
  }, true);

  // Bandcamp may redraw the tab bar; put our tab back if it disappears.
  let reinjectTimer = null;
  new MutationObserver(() => {
    clearTimeout(reinjectTimer);
    reinjectTimer = setTimeout(() => {
      if (tabsContainer.querySelector(`.${TAB_CLASS}`)) return;
      state.tab = null;
      injectTab();
    }, REINJECT_DELAY_MS);
  }).observe(tabsContainer, { childList: true });

  injectTab();
  }

  whenTabsExist(start);
})();

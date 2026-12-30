// The artist picker: a field that asks Bandcamp's search as the user types, and the artists it finds. Used in the pop-up of the "Artists & labels" button, on
// the opening screen and on the list.
import { addressName, findArtistAt, isAtAddress, searchArtists } from '../../lib/bandcamp.js';
import { esc, safeUrl } from './dom.js';

const MIN_LETTERS = 2;
const TYPING_PAUSE_MS = 250;
const ADDRESS_PAUSE_MS = 600;   // more, before a page is asked for: a half-typed name is not one
const MAX_RESULTS = 20;   // (Bandcamp gives up to 50, but the last ones only look like the text)
const MAX_RECENT = 6;

const NOTHING_FOUND = 'No artists or labels found. Try the full name or username.';

const plain = (text) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim();

/**
 * The artists to show for `text`: those just `found`, and those of the `previous` search whose name still has the text (Bandcamp misses some
 * half-typed names). The same name comes first, then the names that start with the text, the one with the text as its address, and those that have it.
 */
export function rankArtists(text, found, previous = []) {
  const wanted = plain(text);
  const address = addressName(text);
  const place = (artist) => { const at = plain(artist.name).indexOf(wanted); return plain(artist.name) === wanted ? 0 : at === 0 ? 1 : isAtAddress(artist, address) ? 2 : at > 0 ? 3 : 4; };
  const all = new Map([...found, ...previous.filter((artist) => place(artist) < 4)].map((artist) => [artist.id, artist]));
  return [...all.values()].sort((a, b) => place(a) - place(b)).slice(0, MAX_RESULTS);
}

let pickers = 0;

/**
 * Fills `root` with the picker. `onPick(artist)` runs with the artist as the search gives it (see cleanArtist). `recent()` gives the artists to offer while the field is empty:
 * those whose list of today is a click away. One of them
 * with no details (a list made by an older version) is looked up once, and `onDetails(artist)` runs with what was found. Returns { focus, clear }.
 */
export function createArtistPicker(root, onPick, { recent = () => [], onDetails = () => {} } = {}, search = (text) => searchArtists((...args) => fetch(...args), text, { retries: 0 }), lookUp = (name) => findArtistAt((...args) => fetch(...args), name, { retries: 0 })) {
  const listId = `artist-results-${pickers += 1}`;
  root.innerHTML = `<input class="dr-field" type="search" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="${listId}" placeholder="Search for an artist or label" aria-label="Search for an artist or label" autocomplete="off" spellcheck="false">
    <div class="dr-menu-head" hidden><b>Today's artists &amp; labels</b></div>
    <div class="artist-results" id="${listId}" role="listbox" aria-label="Artists and labels"></div><p class="artist-message" role="status"></p>`;
  const field = root.querySelector('.dr-field');
  const box = root.querySelector('.artist-results');
  const head = root.querySelector('.dr-menu-head');
  const message = root.querySelector('.artist-message');
  let results = [];
  let active = -1;      // the row the arrows are on
  let timer = 0;
  let asked = 0;        // the search that counts: an answer to an older text is dropped
  let settled = true;   // false while what is shown may not be for the text in the field

  function draw() {
    box.innerHTML = results.map((artist, i) => `<div class="dr-menu-row artist-row" role="option" id="${listId}-${i}" aria-selected="false" data-index="${i}">
      ${artist.photo ? `<img src="${esc(safeUrl(artist.photo))}" alt="" loading="lazy">` : '<span class="artist-no-photo"></span>'}<span class="artist-text"><b>${esc(artist.name)}</b><span>${esc([artist.label && 'Label', artist.place, artist.genre].filter(Boolean).join(' · '))}</span></span></div>`).join('');
    box.scrollTop = 0;
    field.setAttribute('aria-expanded', String(results.length > 0));
    mark();
  }

  /** Shows which row the arrows are on, and scrolls the list (never the page) to it. */
  function mark() {
    [...box.children].forEach((row, i) => { row.classList.toggle('is-active', i === active); row.setAttribute('aria-selected', String(i === active)); });
    const row = box.children[active];
    if (row) {
      const [list, at] = [box.getBoundingClientRect(), row.getBoundingClientRect()];
      if (at.top < list.top) box.scrollTop -= list.top - at.top; else if (at.bottom > list.bottom) box.scrollTop += at.bottom - list.bottom;
    }
    if (active >= 0) field.setAttribute('aria-activedescendant', `${listId}-${active}`); else field.removeAttribute('aria-activedescendant');
  }

  function show(artists, text = '') {
    results = artists;
    active = -1;
    message.textContent = text;
    head.hidden = true;
    draw();
  }

  const details = new Map();   // artist id -> what the search said of it, or null while it is asked

  /** Nothing is typed: the artists of today, if any. */
  function showRecent() {
    show(recent().slice(0, MAX_RECENT).map((artist) => details.get(artist.id) || artist));
    head.hidden = !results.length;
  }

  /** Looks up the artists of today that have no details, one at a time. */
  async function completeRecent() {
    for (const { id, name } of results.filter((artist) => !artist.photo && !artist.place && !details.has(artist.id))) {
      details.set(id, null);
      try {
        const found = (await search(name)).find((artist) => artist.id === id);
        if (!found) continue;
        details.set(id, found);
        onDetails(found);
        if (!head.hidden) showRecent();
      } catch { /* the row stays with the name only */ }
    }
  }

  async function ask() {
    clearTimeout(timer);
    const text = field.value.trim();
    const mine = asked += 1;
    try {
      const found = await search(text);
      if (mine !== asked) return;
      const artists = rankArtists(text, found, head.hidden ? results : []);
      if (artists.length) show(artists);
      const name = addressName(text);
      if (name && !artists.some((artist) => isAtAddress(artist, name))) {   // the search leaves some pages out: the text may be the name in the address of one
        if (artists.length) { settled = true; await new Promise((resolve) => { setTimeout(resolve, ADDRESS_PAUSE_MS); }); }
        const there = mine === asked && active < 0 ? await lookUp(name) : null;
        if (mine !== asked || active >= 0) return;   // (typed on, or the arrows are on a row: nothing moves)
        if (there) artists.splice(0, artists.length, ...rankArtists(text, [...artists, there]));
        if (there || !artists.length) show(artists, artists.length ? '' : NOTHING_FOUND);
      } else if (!artists.length) show([], NOTHING_FOUND);
    } catch {
      if (mine !== asked) return;
      show([], "Couldn't search Bandcamp. Try again.");
    }
    settled = true;
  }

  function clear() {
    clearTimeout(timer);
    asked += 1;
    settled = true;
    field.value = '';
    showRecent();
  }

  function pick(artist) {
    if (!artist) return;
    clear();
    onPick(artist);
  }

  function onType() {
    clearTimeout(timer);
    asked += 1;
    const typed = field.value.trim();
    const long = typed.length >= MIN_LETTERS;
    settled = !long;
    if (long) timer = setTimeout(ask, TYPING_PAUSE_MS); else if (typed) show([]); else showRecent();
  }

  function onKey(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!results.length) return;
      active = event.key === 'ArrowDown' ? (active + 1) % results.length : (active <= 0 ? results.length : active) - 1;
      mark();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (active >= 0) pick(results[active]);
      else if (settled && results.length && head.hidden) pick(results[0]);   // (never one of the artists of today by a stray Enter)
      else if (field.value.trim().length >= MIN_LETTERS) ask();   // (what is shown may be for an older text: nothing is picked for the user)
    }
  }

  field.addEventListener('input', onType);
  field.addEventListener('keydown', onKey);
  box.addEventListener('error', ({ target }) => { if (target.tagName === 'IMG') target.replaceWith(Object.assign(document.createElement('span'), { className: 'artist-no-photo' })); }, true);   // (a photo that does not load: the grey box, not a broken image)
  box.addEventListener('mousedown', (event) => event.preventDefault());   // (the focus stays in the field)
  box.addEventListener('click', (event) => { const row = event.target.closest('.artist-row'); if (row) pick(results[Number(row.dataset.index)]); });

  return { focus: () => { field.focus({ preventScroll: true }); if (!head.hidden) completeRecent(); }, clear };
}

// The genre picker: scanned genres as check boxes (with how many of the user's albums have each), and a field to type one that
// isn't listed yet. Used in the pop-up of the "Tags" button and, inline, on the opening screen.
import { typedTagKey } from '../../lib/bandcamp.js';
import { scanProgress, selectableTags, tagName } from '../../lib/taste-profile.js';
import { esc, formatNumber } from './dom.js';
import { session } from './session.js';

const MAX_LISTED_TAGS = 80;
const LIST_PX = 260;   // height of the "My tags" block (heading and list) with no typed tag above it
const ROW_PX = 26;
const MIN_LIST_PX = 155;
const MAX_PICKED_TAGS = 5;
const customLabels = new Map();   // genres typed by the user that are not in the scanned list yet: key -> text

/**
 * True when the click happened inside an element that matches `selector`. It looks at the path the click took, not at where the target is
 * now: pressing "+ Add" redraws the list and removes the button, and a button that is no longer on the page has no parent to ask.
 */
export const clickedInside = (event, selector) => event.composedPath().some((node) => node.matches && node.matches(selector));

/**
 * The text the user typed for each of these tags (only for the ones they typed). The search needs it: a key has no hyphens ("hiphop"), and
 * Bandcamp's own spelling has them ("hip-hop", often with many times more albums).
 */
export const typedLabels = (keys) => Object.fromEntries(keys.filter((key) => customLabels.has(key)).map((key) => [key, customLabels.get(key)]));

export const labelOf = (state, key) => {
  const name = tagName(state, key);
  return name === key ? customLabels.get(key) || key : name;
};

/**
 * Fills `root` with the picker. `withButton`: add a "Find music" button (calls `onGo(keys)`); `onChange(keys)` runs whenever
 * the ticked genres change. Returns { render, open, getSelected, setSelected, focus }: `open` is for when the menu shows, `render` for when what is known changes.
 */
export function createTagPicker(root, { withButton = false, onGo = () => {}, onChange = () => {} } = {}) {
  // Top to bottom: the field, "+ Add" (when something new was typed), the ticked tags, and the "My tags" block (its heading and the genres
  // found in their albums). Only that last block scrolls.
  root.innerHTML = `<input class="dr-field" type="search" placeholder="Add a tag to your search…" aria-label="Add a tag to your search" autocomplete="off">
    <div class="tags-add"></div>
    <ul class="tags-typed"></ul><div class="tags-mine"><div class="dr-menu-head"></div><ul class="tags-list"></ul></div>${withButton ? '<div class="tags-foot"><button type="button" class="dr-button dr-button--primary tags-go">Find music</button><p class="tags-note">This will refresh your list with a new search.</p></div>' : ''}`;
  const $in = (selector) => root.querySelector(selector);
  let selected = new Set();
  let onTop = [];   // the ticked tags above "My tags". Set when the menu opens and when something is typed or added, never on a tick: no row moves under the pointer

  const update = () => {
    const go = $in('.tags-go');
    if (go) {
      go.disabled = !selected.size;
      go.textContent = selected.size > 1 ? `Find music (${selected.size} tags)` : 'Find music';
    }
    onChange([...selected].sort());
  };

  const countTitle = (count) => (count ? ` title="Found in ${formatNumber(count)} of your albums"` : '');   // (on the whole row)
  const rowHtml = (row) => `<li><label class="dr-menu-row"${countTitle(row.count)}>
        <input type="checkbox" value="${esc(row.key)}" data-label="${esc(row.label)}"${selected.has(row.key) ? ' checked' : ''}>
        <span class="tag-name">${esc(row.label)}</span>
        ${row.count ? `<span class="tag-count">${formatNumber(row.count)}</span>` : ''}</label></li>`;

  function render() {
    const state = session.state;
    const { scanned, total } = state ? scanProgress(state) : { scanned: 0, total: 0 };
    const typed = $in('.dr-field').value.trim();
    const typedKey = typedTagKey(typed);
    const known = state ? selectableTags(state) : [];
    const knownKeys = new Set(known.map((tag) => tag.key));
    // The ticked ones are above "My tags", and not in it too. One of them that is unticked stays there, to be ticked again, until the next time.
    const counts = new Map(known.map((tag) => [tag.key, tag.count]));
    const typedRows = onTop.map((key) => ({ key, label: labelOf(state, key), count: counts.get(key) || null }));
    const rows = known
      .filter((tag) => !onTop.includes(tag.key))
      .filter((tag) => !typed || tag.key.includes(typedKey) || tag.label.toLowerCase().includes(typed.toLowerCase()))
      .slice(0, MAX_LISTED_TAGS)
      .map((tag) => ({ key: tag.key, label: tag.label, count: tag.count }));
    // Anything the user types can be added, whatever it is: "+ Add" is the first thing under the field, so it is never lost in a long list.
    const canAdd = typed && typedKey && !knownKeys.has(typedKey) && !selected.has(typedKey);
    $in('.tags-add').innerHTML = canAdd
      ? `<button type="button" class="tags-add-button" data-key="${esc(typedKey)}" data-label="${esc(typed.toLowerCase())}">+ Add “${esc(typed.toLowerCase())}”</button>` : '';
    $in('.tags-typed').innerHTML = typedRows.map(rowHtml).join('');
    $in('.tags-mine').style.maxHeight = `${Math.max(MIN_LIST_PX, LIST_PX - typedRows.length * ROW_PX)}px`;   // (each typed tag takes a row above: the menu keeps about the same height)
    const section = $in('.dr-menu-head');
    const showSection = total && rows.length;   // (no albums to scan yet, or nothing of theirs matches what was typed: no heading either)
    section.hidden = !showSection;
    $in('.tags-mine').classList.toggle('is-first', !typedRows.length);   // (the separator belongs to the block, not to its heading: it stays in place while the block scrolls)
    section.innerHTML = showSection ? `<b>My tags</b><span>${formatNumber(scanned)} of ${formatNumber(total)} albums scanned.</span>` : '';
    $in('.tags-list').innerHTML = rows.length ? rows.map(rowHtml).join('')
      : (typedRows.length || canAdd) ? '' : `<li class="tags-empty">${typed ? 'No tags match.' : 'Type a tag to look for it. Your own tags will show up here as your albums are scanned.'}</li>`;
    update();
  }

  const raise = () => { onTop = [...selected]; render(); };
  const add = (key, label) => { selected.add(key); customLabels.set(key, label); };

  $in('.dr-field').addEventListener('input', raise);
  $in('.dr-field').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    // Enter takes the "+ Add" row when there is one, otherwise the first genre of the list that is not ticked yet
    const first = $in('.tags-add-button') || $in('.tags-list input[type=checkbox]:not(:checked)');
    if (first && selected.size < MAX_PICKED_TAGS) { add(first.value || first.dataset.key, first.dataset.label); $in('.dr-field').value = ''; raise(); }
  });
  $in('.tags-add').addEventListener('click', (event) => {
    const addButton = event.target.closest('.tags-add-button');
    if (!addButton || selected.size >= MAX_PICKED_TAGS) return;
    add(addButton.dataset.key, addButton.dataset.label);
    $in('.dr-field').value = '';
    raise();
  });
  root.addEventListener('change', (event) => {
    const box = event.target.closest('input[type=checkbox]');
    if (!box) return;
    if (box.checked && selected.size >= MAX_PICKED_TAGS) { box.checked = false; return; }
    if (box.checked) add(box.value, box.dataset.label); else selected.delete(box.value);
    update();
  });
  const go = $in('.tags-go');
  if (go) go.addEventListener('click', () => { if (selected.size) onGo([...selected].sort()); });

  return {
    render,
    open() { $in('.dr-field').value = ''; raise(); $in('.tags-mine').scrollTop = 0; },
    getSelected: () => [...selected].sort(),
    setSelected(keys) { selected = new Set(keys); this.open(); },
    focus: () => $in('.dr-field').focus({ preventScroll: true }), // (the menu opens under the button that was pressed: the page stays where it is)
  };
}

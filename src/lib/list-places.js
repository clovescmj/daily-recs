// Where playback is in each list. An album can be on two lists of the same day, so one place for all of them is not enough: after a switch the
// player would go on from that album in the middle of the new list, instead of starting from its top.
// A list goes by a name (see listName): Best matches and Surprise me by their day; a Tags or Artist list, which is kept on any day, by when it was made, so
// the list that "Refresh list" brings starts from its top, with nothing played.

import { hiddenIn, isKeptView, keptLists, listFor } from './state.js';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isId = (value) => /^\d+$/.test(String(value));

/** A song as storage has it, or null when it is not one we wrote. */
function cleanSong(raw) {
  if (!isObject(raw) || !isId(raw.id) || !Number.isInteger(raw.index) || raw.index < 0 || raw.index >= 1000) return null;
  return { id: String(raw.id), index: raw.index, title: typeof raw.title === 'string' ? raw.title.slice(0, 200) : '' };
}

export function createPlaces() {
  const places = new Map();   // list -> { at: id of the card it goes on from, ended: its song played to the end, openedAt: ms, chosen: ids that started from this list, played: id -> song that went on long enough for the mark "Played" }
  const placeOf = (list) => {
    if (!places.has(list)) places.set(list, { at: null, ended: false, openedAt: 0, chosen: new Set(), played: new Map() });
    return places.get(list);
  };
  return {
    /** The card the list goes on from, or null when nothing of it played yet (it starts from the top). */
    at: (list) => (places.has(list) ? places.get(list).at : null),
    /** True when the song of the card the list is at played to its end: the list then goes on from the next one. */
    ended: (list) => places.has(list) && places.get(list).ended,
    /** The list was put on screen (the Tags and Artist lists opened last are the ones kept). */
    open(list, now = Date.now()) { placeOf(list).openedAt = now; },
    /** The song of the card the list is at played to its end. */
    finish(list) { if (places.has(list)) places.get(list).ended = true; },
    /** A card of the list plays: the list goes on from it. */
    move(list, id, now = Date.now()) {
      const place = placeOf(list);
      place.at = id;
      place.ended = false;
      place.openedAt = now;
      place.chosen.add(id);
    },
    /** A song that played before plays again (the previous button): the list goes back to it only when it had played from this list. */
    goBack(list, id) {
      if (places.has(list) && places.get(list).chosen.has(id)) Object.assign(places.get(list), { at: id, ended: false });
    },
    /** A song of the list, { id (of its album), index, title }, went on long enough for the mark "Played" (see earnsPlayedMark). True when it was new, false also when the album is not of this list. */
    markPlayed(list, song) {
      const place = places.get(list);
      if (!place || !place.chosen.has(song.id) || place.played.has(song.id)) return false;
      place.played.set(song.id, { id: song.id, index: song.index, title: song.title });
      return true;
    },
    /** The songs that played from the list, in the order they did: { id, index, title }. */
    playedFrom: (list) => (places.has(list) ? [...places.get(list).played.values()] : []),
    /** True when the album played from any of the lists. */
    wasPlayed: (id) => [...places.values()].some((place) => place.played.has(id)),
    /** Adds what storage has (see dump) for the lists `keep(name)` accepts. A list that already moved here stays where it is. */
    load(raw, keep) {
      if (!isObject(raw)) return;
      for (const [list, saved] of Object.entries(raw)) {
        if (!isObject(saved) || !keep(list)) continue;
        const place = placeOf(list);
        if (place.at === null && isId(saved.at)) { place.at = String(saved.at); place.ended = saved.ended === true; }
        if (Number.isFinite(saved.openedAt)) place.openedAt = Math.max(place.openedAt, saved.openedAt);
        if (place.at !== null) place.chosen.add(place.at);
        for (const song of (Array.isArray(saved.played) ? saved.played : []).map(cleanSong)) {
          if (!song) continue;
          place.chosen.add(song.id);
          if (!place.played.has(song.id)) place.played.set(song.id, song);
        }
      }
    },
    /** What goes to storage: the lists `keep(name)` accepts, { name: { at, ended, openedAt, played: [songs] } }. */
    dump: (keep) => Object.fromEntries([...places].filter(([list]) => keep(list)).map(([list, { at, ended, openedAt, played }]) => [list, { at, ended, openedAt, played: [...played.values()] }])),
  };
}

/** The card a list starts from when play is pressed: the one it stopped at, the next one when its song had ended, or the first (also when all of it played). */
export function startingCard(ids, at, ended, order = ids) {
  const index = cursorIn(ids, order, at);
  return ids[ended || ids[index] !== at ? index + 1 : index] || ids[0];
}

/** Where the card `at` is in `ids`; when it was hidden, where the closest one before it is (`order`: the list with the hidden ones too). -1: at the start. */
export function cursorIn(ids, order, at) {
  if (ids.includes(at)) return ids.indexOf(at);
  const before = new Set(order.slice(0, Math.max(0, order.indexOf(at))));
  return ids.findLastIndex((id) => before.has(id));
}

/** What tells a kept list (Tags, Artist) from the one that "Refresh list" puts in its place: when it was made (its day, when an older version made it). */
const stampOf = (list) => String(list.made || list.date);

/** The name of a list: the view, what it was asked for when it is a kept one (`tagKeys`: its genres, or the id of its artist), and `day` (for a kept list, what stampOf gives). */
export const listName = ({ view, tagKeys = [], day }) => `${view}|${isKeptView(view) ? [...tagKeys].sort().join('+') : ''}|${day}`;

/** The name of the list of a view in `state` (a kept list that was not made has a name that no list answers to). */
export function currentName(state, { view, tagKeys = [], day }) {
  const list = isKeptView(view) ? listFor(state, view, tagKeys) : null;
  return listName({ view, tagKeys, day: isKeptView(view) ? (list ? stampOf(list) : '') : day });
}

/** True when `name` is of a list worth remembering on `day`: one of that day, or a Tags or Artist list that is still kept. */
export function isLiveList(state, name, day) {
  const [view, key, stamp] = name.split('|');
  if (!isKeptView(view)) return stamp === day;
  const list = state && keptLists(state, view)[key];
  return Boolean(list) && stampOf(list) === stamp;
}

/** When each kept list of a view was last opened, from what storage has: { "metal+noise": ms }. */
export function openedLists(raw, wanted) {
  const opened = {};
  for (const [name, saved] of Object.entries(isObject(raw) ? raw : {})) {
    const [view, key] = name.split('|');
    if (view === wanted && isObject(saved) && Number.isFinite(saved.openedAt)) opened[key] = Math.max(opened[key] || 0, saved.openedAt);
  }
  return opened;
}

/** The albums of the list called `name` (see listName), in the order of the page and without the hidden ones, or null when that list was not made. */
export function listAlbums(state, name) {
  const list = listCalled(state, name);
  return list && listOrder(state, name).filter((id) => state.pool[id] && !hiddenIn(state, id, list));
}

/** Every album of the list called `name`, the hidden ones too (see cursorIn). */
export function listOrder(state, name) {
  const list = listCalled(state, name);
  return list ? [...list.ids, ...(list.discover || [])] : [];
}

function listCalled(state, name) {
  if (!state || !name) return null;
  const [view, key, day] = name.split('|');
  const list = view === 'surprise' ? state.surprise : isKeptView(view) ? keptLists(state, view)[key] : state.today;
  if (!list || (isKeptView(view) ? stampOf(list) : list.date) !== day) return null;
  return list;
}

const MAX_TITLE_TAGS = 3;

/** What a list is called on the page: "Best matches", "Surprise me", "Related to {artist}" or "Tags: rock + jazz" (with more than three tags, the first two and how many more). */
export function listTitle({ view, labels = [] }) {
  if (view === 'artist') return `Related to ${labels[0] || 'an artist'}`;
  if (view !== 'tags') return view === 'surprise' ? 'Surprise me' : 'Best matches';
  const shown = labels.length > MAX_TITLE_TAGS ? [...labels.slice(0, MAX_TITLE_TAGS - 1), `${labels.length - MAX_TITLE_TAGS + 1} more`] : labels;
  return shown.length ? `Tags: ${shown.join(' + ')}` : 'Tags';
}

// Where playback is in each list. An album can be on two lists of the same day, so one place for all of them is not enough: after a switch the
// player would go on from that album in the middle of the new list, instead of starting from its top.
// A list goes by a name (see listName), which has its day: the list of the next day starts from its top, with nothing played.

import { hiddenIn, isSearchView, listFor } from './state.js';

/** The orders a list can be in: the one it was made in, or the albums that came out last first. */
export const RELEVANCE = 'relevance';
export const NEWEST = 'newest';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isId = (value) => /^\d+$/.test(String(value));

/** A song as storage has it, or null when it is not one we wrote. */
function cleanSong(raw) {
  if (!isObject(raw) || !isId(raw.id) || !Number.isInteger(raw.index) || raw.index < 0 || raw.index >= 1000) return null;
  return { id: String(raw.id), index: raw.index, title: typeof raw.title === 'string' ? raw.title.slice(0, 200) : '' };
}

export function createPlaces() {
  const places = new Map();   // list -> { at: id of the card it goes on from, ended: its song played to the end, chosen: ids that started from this list, known: the ids it had last time, early: ids that came above that card and play before the next one, aside: id that played that way -> the card the list was at, passed: ids that played before the order changed, which the list does not play again, own: it moved on this page (what storage has is older), played: id -> song that went on long enough for the mark "Played" }
  const placeOf = (list) => {
    if (!places.has(list)) places.set(list, { at: null, ended: false, chosen: new Set(), known: null, early: new Set(), aside: new Map(), passed: new Set(), own: false, played: new Map() });
    return places.get(list);
  };
  return {
    /** The card the list goes on from, or null when nothing of it played yet (it starts from the top). */
    at: (list) => (places.has(list) ? places.get(list).at : null),
    /** True when the song of the card the list is at played to its end: the list then goes on from the next one. */
    ended: (list) => places.has(list) && places.get(list).ended,
    /** The song of the card the list is at played to its end. */
    finish(list) { if (places.has(list)) places.get(list).ended = true; },
    /** A card of the list plays: the list goes on from it. */
    move(list, id) {
      const place = placeOf(list);
      place.own = true;
      if (place.chosen.has(id)) place.passed.clear();   // (one that already played is asked for: the list plays again from it, with all that comes after)
      place.at = id;
      place.ended = false;
      place.chosen.add(id);
      place.aside.delete(id);
      place.early.clear();
    },
    /**
     * The list has the albums `ids` now, in the order it plays. With `newest`, the ones that just came above the card it is at would never play: they are
     * kept apart, to play before the next card (see early).
     */
    arrived(list, ids, newest) {
      const place = placeOf(list);
      const { known } = place;
      place.known = new Set(ids);
      if (!newest || !known || place.at === null) return;
      for (const id of ids.slice(0, Math.max(0, ids.indexOf(place.at)))) if (!known.has(id) && !place.chosen.has(id)) place.early.add(id);
    },
    /** True when the album came above the card the list is at, and is still to play. */
    isEarly: (list, id) => places.has(list) && places.get(list).early.has(id),
    /** An album that came above is asked for: it is not offered again, even when it does not load. */
    takeEarly(list, id) { if (places.has(list)) places.get(list).early.delete(id); },
    /** The lists are in another order: where each one was says nothing now. They go on from their top, without what already played. */
    startOver() {
      for (const place of places.values()) {
        place.passed = new Set(place.chosen);
        Object.assign(place, { at: null, ended: false, own: true });
        place.early.clear();
        place.aside.clear();
      }
    },
    /** The albums of the list that played before its order changed. */
    passed: (list) => (places.has(list) ? places.get(list).passed : new Set()),
    /** The song of an album of the list plays without moving the place of the list, which goes on from the card it was at. */
    playAside(list, id) {
      const place = placeOf(list);
      place.chosen.add(id);
      place.aside.set(id, place.at);
    },
    isAside: (list, id) => places.has(list) && places.get(list).aside.has(id),
    /** A song that played before plays again (the previous button): the list goes back to it only when it had played from this list. */
    goBack(list, id) {
      const place = places.get(list);
      if (!place || !place.chosen.has(id)) return;
      if (place.passed.has(id)) Object.assign(place, { at: null, ended: false });   // (it played in the other order: after it comes the top of this one)
      else Object.assign(place, place.aside.has(id) ? { at: place.aside.get(id), ended: true } : { at: id, ended: false });   // (one that played aside: the list goes on from the card it was at then)
    },
    /** A song of the list, { id (of its album), index, title }, went on long enough for the mark "Played" (see earnsPlayedMark). True when it was new, false also when the album is not of this list. */
    markPlayed(list, song) {
      const place = places.get(list);
      if (!place || !place.chosen.has(song.id) || place.played.has(song.id)) return false;
      place.played.set(song.id, { id: song.id, index: song.index, title: song.title });
      return true;
    },
    /** True when the album played from any of the lists. */
    wasPlayed: (id) => [...places.values()].some((place) => place.played.has(id)),
    /** Adds what storage has (see dump) for the lists `keep(name)` accepts. A list that already moved here stays where it is. */
    load(raw, keep) {
      if (!isObject(raw)) return;
      for (const [list, saved] of Object.entries(raw)) {
        if (!isObject(saved) || !keep(list)) continue;
        const place = placeOf(list);
        if (!place.own && place.at === null) for (const id of (Array.isArray(saved.passed) ? saved.passed : []).filter(isId)) { place.passed.add(String(id)); place.chosen.add(String(id)); }
        if (!place.own && place.at === null && isId(saved.at)) { place.at = String(saved.at); place.ended = saved.ended === true; }
        if (place.at !== null) place.chosen.add(place.at);
        for (const song of (Array.isArray(saved.played) ? saved.played : []).map(cleanSong)) {
          if (!song) continue;
          place.chosen.add(song.id);
          if (!place.played.has(song.id)) place.played.set(song.id, song);
        }
      }
    },
    /** What goes to storage: the lists `keep(name)` accepts, { name: { at, ended, played: [songs], passed: [ids] } } (`passed` only when there are any). */
    dump: (keep) => Object.fromEntries([...places].filter(([list]) => keep(list)).map(([list, { at, ended, played, passed }]) => [list, { at, ended, played: [...played.values()], ...(passed.size ? { passed: [...passed] } : {}) }])),
  };
}

/**
 * True when the play button next to the title of the list `screen` is about the song in the bar (pause, go on), and not a start of that list:
 * the song is of the list, or there is none. The Liked Songs are not of any list.
 */
export const isSongOf = ({ id, list, context }, screen) => !id || (context === 'list' && (!list || list === screen));

/** What a list still plays after the card `at` (null: from its top), without the ones in `passed` (see startOver). */
export const comingAfter = (ids, order, at, passed) => ids.slice(cursorIn(ids, order, at) + 1).filter((id) => !passed.has(id));

/** The card a list starts from when play is pressed: the one it stopped at, the next one when its song had ended, or the first (also when all of it played). */
export function startingCard(ids, at, ended, order = ids, passed = new Set()) {
  if (!ended && ids.includes(at)) return at;
  return comingAfter(ids, order, at, passed)[0] || ids[0];
}

/** Where the card `at` is in `ids`; when it was hidden, where the closest one before it is (`order`: the list with the hidden ones too). -1: at the start. */
export function cursorIn(ids, order, at) {
  if (ids.includes(at)) return ids.indexOf(at);
  const before = new Set(order.slice(0, Math.max(0, order.indexOf(at))));
  return ids.findLastIndex((id) => before.has(id));
}

/** The name of a list: the view, what it was asked for when it is a Tags or Artist one (`tagKeys`: its genres, or the id of its artist), and the day. */
export const listName = ({ view, tagKeys = [], day }) => `${view}|${isSearchView(view) ? [...tagKeys].sort().join('+') : ''}|${day}`;

/** True when `name` is of a list of `day`: the ones worth remembering. */
export const isListOf = (name, day) => name.endsWith(`|${day}`);

/** `ids` in the order `sort`. In the newest first, the albums whose date is not known go last, and the ones of the same day stay as they were. */
export function sortIds(state, ids, sort) {
  if (sort !== NEWEST) return [...ids];
  const time = (id) => { const album = state.pool[id]; return (album && album.song && album.song.released) || 0; };
  return [...ids].sort((a, b) => time(b) - time(a));
}

/** The albums of the list called `name` (see listName), in the order of the page (`sort`) and without the hidden ones, or null when that list was not made. */
export function listAlbums(state, name, sort) {
  const list = listCalled(state, name);
  return list && listOrder(state, name, sort).filter((id) => state.pool[id] && !hiddenIn(state, id, list));
}

/** Every album of the list called `name`, the hidden ones too (see cursorIn). */
export function listOrder(state, name, sort) {
  const list = listCalled(state, name);
  return list ? sortIds(state, list.ids, sort) : [];
}

/** What the list called `name` is: { view, keys, artist, list }. `list` is null when it was not made, and `artist` is the one of that list. */
export function listRef(state, name) {
  const [view = '', key = '', day = ''] = String(name || '').split('|');
  const keys = key ? key.split('+') : [];
  const list = state && view ? listFor(state, view, keys, day) : null;
  return { view, keys, artist: (list && list.artist) || null, list };
}

const listCalled = (state, name) => listRef(state, name).list;

/** A list named in a few words, next to other text: "Best matches", "Artist: {artist}" or "Tags: rock + jazz". */
export const listLabel = ({ view, labels = [] }) => (view === 'artist' && labels[0] ? `Artist: ${labels[0]}` : listTitle({ view, labels }));

const MAX_TITLE_TAGS = 3;

/** The tags a title names: all of them, or with more than three the first two and how many more. */
export const titleTags = (labels) => (labels.length > MAX_TITLE_TAGS ? [...labels.slice(0, MAX_TITLE_TAGS - 1), `${labels.length - MAX_TITLE_TAGS + 1} more`] : labels);

/** What a list is called on the page: "Best matches", "Surprise me", "Music related to {artist}" (or label) or "Tags: rock + jazz" (see titleTags). */
export function listTitle({ view, labels = [] }) {
  if (view === 'artist') return `Music related to ${labels[0] || 'an artist'}`;
  if (view !== 'tags') return view === 'surprise' ? 'Surprise me' : 'Best matches';
  const shown = titleTags(labels);
  return shown.length ? `Tags: ${shown.join(' + ')}` : 'Tags';
}

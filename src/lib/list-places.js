// Where playback is in each list. An album can be on two lists of the same day, so one place for all of them is not enough: after a switch the
// player would go on from that album in the middle of the new list, instead of starting from its top.

import { hiddenIn } from './state.js';

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const isId = (value) => /^\d+$/.test(String(value));
const dayOf = (list) => list.slice(list.lastIndexOf('|') + 1);

/** A song as storage has it, or null when it is not one we wrote. */
function cleanSong(raw) {
  if (!isObject(raw) || !isId(raw.id) || !Number.isInteger(raw.index) || raw.index < 0 || raw.index >= 1000) return null;
  return { id: String(raw.id), index: raw.index, title: typeof raw.title === 'string' ? raw.title.slice(0, 200) : '' };
}

export function createPlaces() {
  const places = new Map();   // list -> { at: id of the card it goes on from, chosen: ids that started from this list, played: id -> song that went on long enough for the mark "Played" }
  const placeOf = (list) => {
    if (!places.has(list)) places.set(list, { at: null, chosen: new Set(), played: new Map() });
    return places.get(list);
  };
  return {
    /** The card the list goes on from, or null when nothing of it played yet (it starts from the top). */
    at: (list) => (places.has(list) ? places.get(list).at : null),
    /** A card of the list plays: the list goes on from it. */
    move(list, id) {
      const place = placeOf(list);
      place.at = id;
      place.chosen.add(id);
    },
    /** A song that played before plays again (the previous button): the list goes back to it only when it had played from this list. */
    goBack(list, id) {
      if (places.has(list) && places.get(list).chosen.has(id)) places.get(list).at = id;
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
    /** Adds what storage has for the lists of `day` (see dump). A list that already moved here stays where it is. */
    load(raw, day) {
      if (!isObject(raw)) return;
      for (const [list, saved] of Object.entries(raw)) {
        if (dayOf(list) !== day || !isObject(saved)) continue;
        const place = placeOf(list);
        if (place.at === null && isId(saved.at)) place.at = String(saved.at);
        if (place.at !== null) place.chosen.add(place.at);
        for (const song of (Array.isArray(saved.played) ? saved.played : []).map(cleanSong)) {
          if (!song) continue;
          place.chosen.add(song.id);
          if (!place.played.has(song.id)) place.played.set(song.id, song);
        }
      }
    },
    /** What goes to storage: the lists of `day`, { name: { at, played: [songs] } }. */
    dump: (day) => Object.fromEntries([...places].filter(([list]) => dayOf(list) === day).map(([list, { at, played }]) => [list, { at, played: [...played.values()] }])),
  };
}

/** The name of a list: the view, its genres when it is a Tags list, and the day. */
export const listName = ({ view, tagKeys = [], day }) => `${view}|${view === 'tags' ? [...tagKeys].sort().join('+') : ''}|${day}`;

/** The albums of the list called `name` (see listName), in the order of the page and without the hidden ones, or null when that list was not made. */
export function listAlbums(state, name) {
  if (!state || !name) return null;
  const [view, key, day] = name.split('|');
  const list = view === 'surprise' ? state.surprise : view === 'tags' ? (state.tagLists || {})[key] : state.today;
  if (!list || list.date !== day) return null;
  return [...list.ids, ...(list.discover || [])].filter((id) => state.pool[id] && !hiddenIn(state, id, list));
}

const MAX_TITLE_TAGS = 3;

/** What a list is called on the page: "Best matches", "Surprise me" or "Tags: rock + jazz" (with more than three tags, the first two and how many more). */
export function listTitle({ view, labels = [] }) {
  if (view !== 'tags') return view === 'surprise' ? 'Surprise me' : 'Best matches';
  const shown = labels.length > MAX_TITLE_TAGS ? [...labels.slice(0, MAX_TITLE_TAGS - 1), `${labels.length - MAX_TITLE_TAGS + 1} more`] : labels;
  return shown.length ? `Tags: ${shown.join(' + ')}` : 'Tags';
}

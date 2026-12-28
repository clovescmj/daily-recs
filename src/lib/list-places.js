// Where playback is in each list. An album can be on two lists of the same day, so one place for all of them is not enough: after a switch the
// player would go on from that album in the middle of the new list, instead of starting from its top.

import { hiddenIn } from './state.js';

export function createPlaces() {
  const places = new Map();   // list -> { at: id of the card it goes on from, played: ids that played from this list }
  return {
    /** The card the list goes on from, or null when nothing of it played yet (it starts from the top). */
    at: (list) => (places.has(list) ? places.get(list).at : null),
    /** A card of the list plays: the list goes on from it. */
    move(list, id) {
      const place = places.get(list) || { at: null, played: new Set() };
      place.at = id;
      place.played.add(id);
      places.set(list, place);
    },
    /** A song that played before plays again (the previous button): the list goes back to it only when it had played from this list. */
    goBack(list, id) {
      if (places.has(list) && places.get(list).played.has(id)) places.get(list).at = id;
    },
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

/** What a list is called on the page: "Best matches", "Surprise me" or "Tags: post-punk + goth" (with more than three tags, the first two and how many more). */
export function listTitle({ view, labels = [] }) {
  if (view !== 'tags') return view === 'surprise' ? 'Surprise me' : 'Best matches';
  const shown = labels.length > MAX_TITLE_TAGS ? [...labels.slice(0, MAX_TITLE_TAGS - 1), `${labels.length - MAX_TITLE_TAGS + 1} more`] : labels;
  return shown.length ? `Tags: ${shown.join(' + ')}` : 'Tags';
}

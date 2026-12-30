// What the user did with the songs of the lists, counted on this computer for the About page: songs played (for at least
// PLAYED_SECONDS), heard to the end, liked (added to Liked Songs from the lists, the heart included) and albums hidden. Pure functions; the service worker keeps the record
// under LISTENING_KEY, so the page and the worker never write it at the same time. It is never sent anywhere.

import { mainGenre } from './ranking.js';

export const PLAYED_SECONDS = 10;   // a song that went on this long counts as played
export const PLAYED_AFTER_S = 2;    // a song that went on this long keeps its album and artist out of the next days' lists (two seconds are often enough to know)

/**
 * True when the user leaves a song of the lists before PLAYED_AFTER_S: a quick "no", so its album and artist are not shown again. `nextId` is the album
 * chosen instead (null: the next button). A song that never started or could not be played says nothing.
 */
export const isQuickSkip = ({ id, nextId = null, context, waiting, seconds, failed }) => !waiting && !failed && context === 'list'
  && /^\d+$/.test(String(id)) && String(nextId) !== String(id) && seconds > 0 && seconds < PLAYED_AFTER_S;

/** True when the song went on long enough for its card to say "Played" (a shorter song: when it ends). Only the mark: what stays out of the next days' lists goes by PLAYED_AFTER_S. */
export const earnsPlayedMark = ({ seconds, ended }) => ended || seconds >= PLAYED_SECONDS;

export const LISTEN_KINDS = Object.freeze(['played', 'heard', 'liked', 'unliked']);   // what the page reports (hides come with the feedback)

/** How each report changes the count. A song liked from the lists counts once, however it got there (the + or the heart). */
const LISTEN_COUNTS = Object.freeze({ played: ['played', 1], heard: ['heard', 1], liked: ['saved', 1], unliked: ['saved', -1] });

/** How each feedback changes the count: a hide is taken back by its opposite. Likes are counted by the page (see LISTEN_COUNTS). */
const FEEDBACK_COUNTS = Object.freeze({ dislike: ['hidden', 1], undislike: ['hidden', -1] });

export const emptyListening = (now = Date.now()) => ({ since: now, played: 0, heard: 0, saved: 0, hidden: 0 });

// Where the songs played and liked came from, kept beside the totals (not shown yet): which list, and the main genre of the album. In a
// few weeks they say which list, and which genres, the user likes most, so the weights can follow that instead of a guess.
const LISTEN_LISTS = Object.freeze(['best', 'surprise', 'tags', 'artist']);
const GENRE_KEY = /^[\p{L}\p{N}&'+]{1,40}$/u;
const MAX_GENRES = 150;   // the genres kept apart; past that, a new one is counted under ''
const BREAKDOWN = Object.freeze({ played: 'played', saved: 'liked' });   // the totals that are also counted per list and per genre

/** Where a song came from, for the counts: the list on screen ('best', 'surprise', 'tags' or 'artist') and the main genre of its album ('' when not known). */
export const listenSource = (view, album) => ({ list: LISTEN_LISTS.includes(view) ? view : '', genre: mainGenre(album) });

/** The source as the message carries it: anything unexpected is dropped. */
export function cleanSource(raw = {}) {
  return {
    list: LISTEN_LISTS.includes(raw.list) ? raw.list : '',
    genre: typeof raw.genre === 'string' && GENRE_KEY.test(raw.genre) ? raw.genre : '',
  };
}

/** The record with the per-list and per-genre count of `field` changed by `delta` too (never below zero). */
function bumpSource(record, field, delta, source) {
  const name = BREAKDOWN[field];
  if (!name || !source) return record;
  const { list, genre } = cleanSource(source);
  const next = { ...record };
  const change = (group, key) => {
    const counts = { ...(next[group] || {}) };
    const key2 = group === 'genres' && !(key in counts) && Object.keys(counts).length >= MAX_GENRES ? '' : key;
    const entry = { played: 0, liked: 0, ...(counts[key2] || {}) };
    counts[key2] = { ...entry, [name]: Math.max(0, (Number(entry[name]) || 0) + delta) };
    next[group] = counts;
  };
  if (list) change('lists', list);
  change('genres', genre);
  return next;
}

/** The record with `field` changed by `delta` (never below zero). A record that is missing or broken starts again at `now`. */
function bump(record, field, delta, now) {
  const base = record && typeof record === 'object' && Number.isFinite(record.since) ? { ...emptyListening(record.since), ...record } : emptyListening(now);
  return { ...base, [field]: Math.max(0, (Number(base[field]) || 0) + delta) };
}

/**
 * A report of the page: a song played, heard to the end, liked or unliked from the lists. Anything else leaves the record as it is.
 * `source` ({ list, genre }, see listenSource) also counts a song played or liked under its list and genre.
 */
export function countListen(record, kind, now = Date.now(), source = null) {
  const change = LISTEN_COUNTS[kind];
  return change ? bumpSource(bump(record, change[0], change[1], now), change[0], change[1], source) : record;
}

/** A feedback of the user: a hide, or taking it back. Other kinds leave the record as it is. */
export function countFeedback(record, kind, now = Date.now()) {
  const change = FEEDBACK_COUNTS[kind];
  return change ? bump(record, change[0], change[1], now) : record;
}

export const RATE_AFTER_PLAYED = 20;   // below this, one or two saves would give a misleading share

/**
 * What About shows. `empty` before anything was counted (the section is one notice then); otherwise the taste match as text
 * ('–' until RATE_AFTER_PLAYED songs played, with how many are left), the line under it and the four counts.
 */
export function listeningSummary(record) {
  const r = { ...emptyListening(0), ...(record && typeof record === 'object' ? record : {}) };
  const rate = r.played >= RATE_AFTER_PLAYED ? hitRate(r) : null;
  const left = RATE_AFTER_PLAYED - r.played;
  let detail = 'Out of the songs you played, how many you liked.';
  if (rate === null) detail += ` Shows up after ${RATE_AFTER_PLAYED} songs played (${left} to go).`;
  const empty = !(r.played || r.heard || r.saved || r.hidden);
  return { empty, rate: rate === null ? '–' : `${Math.round(rate * 100)}%`, detail, played: r.played, heard: r.heard, saved: r.saved, hidden: r.hidden, since: r.since || null };
}

/** The share of the songs played that the user saved, from 0 to 1, or null before any song played. */
export function hitRate(record) {
  const played = (record && record.played) || 0;
  return played ? Math.min(1, ((record && record.saved) || 0) / played) : null;
}

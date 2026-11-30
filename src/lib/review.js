// The request for a review in the store: when it may be shown. Pure functions on a small record kept on the user's computer
// (REVIEW_KEY): the days the page was opened, when it was first used, whether the user did something good with it, and how the
// request fared. The numbers are here so they are easy to tune.
import { todayKey } from './state.js';

const REVIEW_MIN_DAYS = 3;             // days (distinct) in which the page was opened
const REVIEW_MIN_INSTALL_DAYS = 7;     // days since the first use
const REVIEW_RETRY_DAYS = 30;          // wait before asking again after it was closed without an answer
const REVIEW_MAX_SHOWN = 2;            // the request is shown at most this many times
const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_DAYS = 30;                         // more than the minimum is never needed

export const emptyReview = () => ({ installedAt: 0, days: [], positive: false, shown: 0, lastShownAt: 0, done: false });

const clean = (review) => ({ ...emptyReview(), ...(review && typeof review === 'object' ? review : {}) });

/** The page was opened (or used): today counts as a day of use, and the first time is remembered. */
export function recordUse(review, now = Date.now()) {
  const next = clean(review);
  const today = todayKey(new Date(now));
  if (!next.installedAt) next.installedAt = now;
  if (!next.days.includes(today)) next.days = [...next.days, today].slice(-KEPT_DAYS);
  return next;
}

/** The user did something that shows they like it (liked a song, wishlisted one, heard a song to the end). */
export const recordPositive = (review) => ({ ...clean(review), positive: true });

/** Whether the request may be shown now. */
export function shouldAsk(review, now = Date.now()) {
  const r = clean(review);
  if (r.done || !r.positive || !r.installedAt) return false;
  if (r.days.length < REVIEW_MIN_DAYS) return false;
  if (now - r.installedAt < REVIEW_MIN_INSTALL_DAYS * DAY_MS) return false;
  if (r.shown >= REVIEW_MAX_SHOWN) return false;
  return r.shown === 0 || now - r.lastShownAt >= REVIEW_RETRY_DAYS * DAY_MS;
}

export const markShown = (review, now = Date.now()) => ({ ...clean(review), shown: clean(review).shown + 1, lastShownAt: now });

/** 'accepted': the link was opened, never again. 'dismissed': closed with the X, it may come back once more, later. */
export function answer(review, kind) {
  const r = clean(review);
  if (kind === 'accepted') return { ...r, done: true };
  return r.shown >= REVIEW_MAX_SHOWN ? { ...r, done: true } : r;
}

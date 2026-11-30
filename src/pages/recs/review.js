// The request for a review in the store (rules in lib/review.js). The page counts its days of use and the good moments (a song liked or
// wishlisted, a song heard to the end); at a good moment, when the rules allow, the Bandcamp tab shows a notice with a link to the reviews.
import { answer, markShown, recordPositive, recordUse, shouldAsk } from '../../lib/review.js';
import { REVIEW_KEY } from '../../lib/storage-keys.js';
import { postToHost } from './host-bridge.js';

const SHOW_DELAY_MS = 5000;   // after the confirmation of the click (a toast lasts 4.5 s): the notice must not take its place

let queue = Promise.resolve();   // one change at a time: each reads what the previous one wrote
let scheduled = false;

function update(change) {
  queue = queue.then(async () => {
    const stored = (await chrome.storage.local.get(REVIEW_KEY))[REVIEW_KEY];
    const next = change(stored);
    if (next) await chrome.storage.local.set({ [REVIEW_KEY]: next });
    return next;
  }).catch(() => null);   // a courtesy: the page works without it
  return queue;
}

/** The page was opened: today is a day of use. */
export const noteUse = () => update((review) => recordUse(review));

/** A good moment: the user liked or wishlisted a song, or heard one to the end. The request may come, a few seconds later. */
export async function noteGoodMoment() {
  const review = await update((stored) => recordPositive(recordUse(stored)));
  if (!review || scheduled || !shouldAsk(review)) return;
  scheduled = true;
  setTimeout(() => {
    update((stored) => (shouldAsk(stored) ? markShown(stored) : null)).then((shown) => {
      scheduled = false;
      if (shown && shown.lastShownAt) postToHost({ dr: 'notice', kind: 'review' });
    });
  }, SHOW_DELAY_MS);
}

/** The notice was answered: 'accepted' (the link was opened) or 'dismissed' (the X). */
export const answerReview = (kind) => update((review) => answer(review, kind));

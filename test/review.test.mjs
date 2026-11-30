import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { answer, emptyReview, markShown, recordPositive, recordUse, shouldAsk } from '../src/lib/review.js';

const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date(2026, 10, 1, 12).getTime();
const at = (days) => T0 + days * DAY;

/** A user who opened the page on the given days (counted from T0) and did something good. */
function user(days, { positive = true } = {}) {
  let review = emptyReview();
  for (const d of days) review = recordUse(review, at(d));
  return positive ? recordPositive(review) : review;
}

describe('recordUse', () => {
  test('remembers the first use, and counts each day once', () => {
    const review = recordUse(recordUse(recordUse(emptyReview(), at(0)), at(0) + 1000), at(1));
    assert.equal(review.installedAt, at(0));
    assert.equal(review.days.length, 2);
  });
});

describe('shouldAsk', () => {
  test('needs 3 days of use, 7 days since the first use and a good moment', () => {
    assert.equal(shouldAsk(user([0, 1, 2]), at(2)), false);          // too soon
    assert.equal(shouldAsk(user([0, 1]), at(8)), false);              // only 2 days of use
    assert.equal(shouldAsk(user([0, 1, 8], { positive: false }), at(8)), false);   // nothing good yet
    assert.equal(shouldAsk(user([0, 1, 8]), at(8)), true);
  });

  test('never for a record that was just created', () => {
    assert.equal(shouldAsk(undefined, at(30)), false);
    assert.equal(shouldAsk(emptyReview(), at(30)), false);
  });

  test('after it was closed, it waits 30 days, and comes back at most once', () => {
    let review = markShown(user([0, 1, 8]), at(8));
    assert.equal(shouldAsk(review, at(9)), false);
    review = answer(review, 'dismissed');
    assert.equal(review.done, false);
    assert.equal(shouldAsk(review, at(37)), false);
    assert.equal(shouldAsk(review, at(38)), true);
    review = answer(markShown(review, at(38)), 'dismissed');
    assert.equal(review.done, true);
    assert.equal(shouldAsk(review, at(200)), false);
  });

  test('the link opened: never again', () => {
    const review = answer(markShown(user([0, 1, 8]), at(8)), 'accepted');
    assert.equal(shouldAsk(review, at(400)), false);
  });
});

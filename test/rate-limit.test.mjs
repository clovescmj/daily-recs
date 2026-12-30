// When Bandcamp says "slow down", the extension waits and tries again by itself, a few times, with growing pauses.
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const session = {};
const alarms = [];
globalThis.chrome = {
  storage: {
    session: {
      get: async (key) => ({ [key]: session[key] }),
      set: async (values) => Object.assign(session, values),
      remove: async (key) => { delete session[key]; },
    },
    local: { get: async () => ({}), set: async () => {} },
  },
  alarms: { create: async (name, info) => { alarms.push({ name, ...info }); } },
  action: { setBadgeText: async () => {} },
};

const { planRetry } = await import('../src/background/jobs.js');
const MIN = 60 * 1000;
const setStatus = (status) => { session.status = { updatedAt: Date.now(), ...status }; };

describe('rate limit retry', () => {
  beforeEach(() => { alarms.length = 0; for (const key of Object.keys(session)) delete session[key]; });

  test('schedules a retry in 5 minutes and publishes the time for the countdown', async () => {
    setStatus({ running: false, error: 'rate_limited', scope: 'list', mode: 'best' });
    const before = Date.now();
    await planRetry();
    assert.equal(alarms.length, 1);
    assert.ok(Math.abs(alarms[0].when - (before + 5 * MIN)) < 2000);
    assert.equal(session.status.retryAt, alarms[0].when);
    assert.equal(session.status.error, 'rate_limited');
  });

  test('waits longer each time and gives up after three attempts', async () => {
    const delays = [];
    for (let attempt = 1; attempt <= 4; attempt++) {
      setStatus({ running: false, error: 'rate_limited', scope: 'list', mode: 'best' });
      const before = Date.now();
      await planRetry();
      delays.push(alarms.length ? Math.round((alarms[alarms.length - 1].when - before) / MIN) : null);
      if (attempt < 4) alarms.length = 0;
    }
    assert.deepEqual(delays.slice(0, 3), [5, 10, 15]);
    assert.equal(session.status.retryAt, undefined, 'no retry planned after giving up');
  });

  test('does nothing for other errors, and forgets the attempts after a success', async () => {
    setStatus({ running: false, error: 'not_logged_in', scope: 'list' });
    await planRetry();
    assert.equal(alarms.length, 0);
    session.retryAttempt = 2;
    setStatus({ running: false, finishedAt: Date.now(), scope: 'list' });
    await planRetry();
    assert.equal(session.retryAttempt, undefined);
  });

  test('does not plan a second retry while one is already waiting', async () => {
    setStatus({ running: false, error: 'rate_limited', retryAt: Date.now() + 3 * MIN, scope: 'list' });
    await planRetry();
    assert.equal(alarms.length, 0);
  });

  test('Surprise me that was asked to slow down is what the retry builds, not Best matches', async () => {
    const { refresh } = await import('../src/lib/recommender.js');
    const { createFakeBandcamp } = await import('./helpers/fake-bandcamp.js');
    const { createMemoryStore } = await import('./helpers/memory-store.js');
    for (const mode of ['surprise', 'best']) {
      const bandcamp = createFakeBandcamp();
      bandcamp.failures.push({ match: /collection_summary/, status: 429 });
      const store = createMemoryStore();
      await refresh({ fetch: bandcamp.fetch, store, mode, tuning: { delayMs: 0, stagePauseMs: 0, retryDelayMs: 1, pageDelayMs: 0 } });
      assert.equal(store.getStatus().error, 'rate_limited');
      assert.equal(store.getStatus().mode, mode);
    }
  });
});

describe('Bandcamp asks to slow down while the genres of the albums are read', () => {
  const tuning = { delayMs: 0, stagePauseMs: 0, retryDelayMs: 1, pageDelayMs: 0 };
  const start = async (options) => {
    const { refresh } = await import('../src/lib/recommender.js');
    const { createFakeBandcamp } = await import('./helpers/fake-bandcamp.js');
    const { createMemoryStore } = await import('./helpers/memory-store.js');
    const bandcamp = createFakeBandcamp(options); const store = createMemoryStore();
    return { bandcamp, store, run: (extra) => refresh({ fetch: bandcamp.fetch, store, tuning, ...extra }) };
  };
  const listOf = (state, mode) => (mode === 'surprise' ? state.surprise : state.today);

  for (const mode of ['best', 'surprise']) {
    test(`${mode}: no short list is made; the next try makes the whole one and keeps the pages already read`, async () => {
      const { bandcamp, store, run } = await start();
      let pages = 0;
      const slow = async (url, options) => (/\/\/cand\d+/.test(String(url)) && ++pages > 10
        ? { ok: false, status: 429, headers: { get: () => null }, text: async () => '' } : bandcamp.fetch(url, options));
      await run({ mode, fetch: slow });
      assert.equal(store.getStatus().error, 'rate_limited');
      assert.equal(store.getStatus().mode, mode);
      const waiting = await store.load();
      assert.ok(!listOf(waiting, mode));
      assert.ok(Object.keys(waiting.tagCache).length >= 10);
      await run({ mode });
      assert.equal(store.getStatus().error, undefined);
      assert.equal(listOf(await store.load(), mode).ids.length, 50);
    });

    test(`${mode}: the last try makes the list with what it could read`, async () => {
      const { bandcamp, store, run } = await start();
      bandcamp.failures.push({ match: /\/\/cand\d+/, status: 429 });
      await run({ mode, waits: false });
      assert.equal(store.getStatus().error, undefined);
      assert.ok(listOf(await store.load(), mode).ids.length > 0);
    });
  }

  test('pages that only fail do not make the list wait', async () => {
    const { bandcamp, store, run } = await start();
    bandcamp.failures.push({ match: /\/\/cand\d+/, status: 503 });
    await run({ mode: 'best' });
    assert.equal(store.getStatus().error, undefined);
    assert.ok((await store.load()).today.ids.length > 0);
  });

  test('the retries wait, and the third one is the last: its list comes out even if Bandcamp still asks to slow down', async (t) => {
    const { runRefresh } = await import('../src/background/jobs.js');
    const { createFakeBandcamp } = await import('./helpers/fake-bandcamp.js');
    const { STATE_KEY } = await import('../src/lib/storage-keys.js');
    const bandcamp = createFakeBandcamp();
    bandcamp.failures.push({ match: /\/\/cand\d+/, status: 429 });
    const [realFetch, realTimeout, realLocal] = [globalThis.fetch, globalThis.setTimeout, globalThis.chrome.storage.local];
    t.after(() => { globalThis.fetch = realFetch; globalThis.setTimeout = realTimeout; globalThis.chrome.storage.local = realLocal; });
    globalThis.fetch = bandcamp.fetch;
    globalThis.setTimeout = (fn, _ms, ...args) => realTimeout(fn, 0, ...args);   // (the polite pauses, without the wait)
    for (const [attempt, made] of [[0, false], [2, false], [3, true]]) {
      const local = {};
      globalThis.chrome.storage.local = {
        get: async (keys) => structuredClone(Object.fromEntries([keys].flat().filter((key) => key in local).map((key) => [key, local[key]]))),
        set: async (values) => { Object.assign(local, structuredClone(values)); },
      };
      for (const key of Object.keys(session)) delete session[key];
      if (attempt) session.retryAttempt = attempt;
      await runRefresh({ mode: 'best' });
      assert.equal(Boolean(local[STATE_KEY].today), made, `after ${attempt} retries`);
      assert.equal(Boolean(session.status.retryAt), !made);
    }
  });
});

test('a task keeps the worker awake while it runs, and only then', async (t) => {
  const { enqueue } = await import('../src/background/jobs.js');
  let calls = 0;
  globalThis.chrome.runtime = { getPlatformInfo: () => { calls += 1; } };
  t.mock.timers.enable({ apis: ['setInterval'] });
  let finish;
  const job = enqueue(() => new Promise((resolve) => { finish = resolve; }));
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(60_000);
  assert.equal(calls, 2);
  finish('done');
  assert.equal(await job, 'done');
  t.mock.timers.tick(60_000);
  assert.equal(calls, 2);
});

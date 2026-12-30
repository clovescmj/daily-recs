import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, markPlayed, migrateState, rollShownOver } from '../src/lib/state.js';
import { hashSource } from '../src/lib/taste-sync.js';
import { createSourceWeigher } from '../src/lib/taste-profile.js';
import {
  TIED_ENOUGH, candidateNet, genreTies, isOwned, markShown, mayShow, pickBest, pickDiscover, pickSources, pickSurprise, score, sourceNet, spreadByGenre, tagJudge,
} from '../src/lib/ranking.js';

const candidate = (id, artistId, srcs) => ({ id, artistId, title: `T${id}`, artist: `A${artistId}`, url: `https://c.bandcamp.com/album/${id}`, srcs });
const owned = { ids: ['1'], bandIds: ['9'], urls: ['https://owned.bandcamp.com/x'], sources: [] };

function stateWith(candidates) {
  const state = emptyState();
  state.owned = { ...owned };
  for (const c of candidates) state.pool[c.id] = c;
  return state;
}

describe('ownership', () => {
  test('matches by album id, by artist, and by URL', () => {
    assert.ok(isOwned({ id: '1', artistId: '5', url: 'u' }, owned));
    assert.ok(isOwned({ id: '2', artistId: '9', url: 'u' }, owned));
    assert.ok(isOwned({ id: '3', artistId: '5', url: 'https://owned.bandcamp.com/x' }, owned));
    assert.ok(!isOwned({ id: '4', artistId: '5', url: 'u' }, owned));
  });

  test('owning an album of a label keeps out its artist, not the other artists of the page', () => {
    const library = { ids: ['1'], bandIds: ['9'], artistKeys: ['9:artist a'], urls: [], sources: [] };
    assert.ok(isOwned({ id: '2', artistId: '9', artist: 'Artist  A', url: 'u' }, library));
    assert.ok(!isOwned({ id: '3', artistId: '9', artist: 'Artist B', url: 'u' }, library));
  });

  test('a library saved by an older version still goes by the page', () => {
    assert.ok(isOwned({ id: '3', artistId: '9', artist: 'Artist B', url: 'u' }, { ids: ['1'], bandIds: ['9'], urls: [], sources: [] }));
  });
});

describe('scoring and the taste thermometer', () => {
  const state = emptyState();
  const a = candidate('10', '1', { s1: 5, s2: 3 });
  const b = candidate('11', '2', { s3: 5 });

  test('more sources score higher', () => assert.ok(score(a, state) > score(b, state)));

  test('likes raise and dislikes lower the sources of a candidate', () => {
    const tuned = emptyState();
    tuned.sourceLikes[hashSource('s3')] = 3;
    assert.equal(sourceNet(tuned, 's3'), 3);
    assert.ok(score(b, tuned) > score(b, state));
    tuned.sourceDislikes[hashSource('s3')] = 5;
    assert.equal(candidateNet(b, tuned), -2);
    assert.ok(score(b, tuned) < score(b, state));
  });
});

describe('pickBest', () => {
  test('excludes owned, shown, liked and disliked albums and takes one per artist', () => {
    const state = stateWith([
      candidate('1', '5', { s: 9 }),                  // owned id
      candidate('2', '9', { s: 9 }),                  // owned artist
      candidate('3', '6', { s: 9, t: 9, u: 9 }),      // best
      candidate('4', '6', { s: 9 }),                  // same artist as 3 -> skipped while there are alternatives
      candidate('5', '7', { s: 9, t: 9 }),
      candidate('6', '8', { s: 9 }),                  // shown
      candidate('7', '10', { s: 9 }),                 // disliked
    ]);
    state.shown = ['6']; state.dismissed = ['7'];
    const picks = pickBest(state, 2);
    assert.equal(picks.length, 2);
    assert.ok(picks.every((id) => ['3', '4', '5'].includes(id)), 'never an owned, shown or disliked album');
    assert.equal(new Set(picks.map((id) => state.pool[id].artistId)).size, 2, 'one per artist while there are alternatives');
  });

  test('completes with a repeated artist only when it has to', () => {
    const state = stateWith([candidate('3', '6', { s: 9, t: 9 }), candidate('4', '6', { s: 9 })]);
    assert.deepEqual(pickBest(state, 2).sort(), ['3', '4']);
  });
});

describe('pickSurprise', () => {
  test('stays away from the top and from sources the thermometer rejected', () => {
    const state = stateWith(Array.from({ length: 12 }, (_, i) => candidate(String(100 + i), String(200 + i), { [`s${i}`]: 1, ...(i < 3 ? { shared: 5, shared2: 5 } : {}) })));
    state.sourceDislikes[hashSource('s11')] = 4; // the weakest candidate comes from a rejected source
    const picks = pickSurprise(state, 3);
    assert.equal(picks.length, 3);
    assert.ok(!picks.includes('111'), 'rejected source excluded');
    assert.ok(picks.every((id) => state.pool[id].surprise === true));
  });
  const tagged = (id, tags, srcs, extra = {}) => ({ ...candidate(id, `a${id}`, srcs), tags, ...extra });
  test('goes deeper in the ranking, but the better albums there still have the better chance', () => {
    let close = 0;
    for (let run = 0; run < 40; run++) {
      const state = stateWith([]);
      state.tasteTags = { darkwave: 40, goth: 20 };
      state.albumTags = { a: 'darkwave|goth', b: 'darkwave|goth' };
      for (let i = 0; i < 20; i++) state.pool[`top${i}`] = tagged(`top${i}`, ['darkwave', 'goth'], { a: 9, b: 9, c: 9 });
      for (let i = 0; i < 40; i++) state.pool[`close${i}`] = tagged(`close${i}`, ['darkwave', 'goth'], { a: 9, b: 9 });
      for (let i = 0; i < 120; i++) state.pool[`far${i}`] = tagged(`far${i}`, ['darkwave', 'polka', 'ska'], { a: 1 });
      close += pickSurprise(state, 20).filter((id) => id.startsWith('close')).length;
    }
    assert.ok(close / 40 > 8, `close: ${close / 40} of 20`);   // (a plain draw gives 5)
  });
  test('albums made mostly of genres the user does not have stay out, wherever their tags are (Bandcamp sorts them)', () => {
    const outside = ['house', 'reggae', 'ska', 'trance', 'salsa', 'cumbia', 'funk', 'soul', 'disco', 'emo', 'trap', 'blues'];
    let close = 0;
    for (let run = 0; run < 20; run++) {
      const state = stateWith([]);
      state.tasteTags = { darkwave: 60, goth: 30, ebm: 10 };
      for (let i = 0; i < 60; i++) state.albumTags[`d${i}`] = i % 2 ? 'darkwave|goth' : 'darkwave';
      for (let i = 0; i < 10; i++) state.albumTags[`e${i}`] = 'ebm';
      for (let i = 0; i < 60; i++) state.pool[`close${i}`] = tagged(`close${i}`, ['alternative', 'coldwave', 'darkwave', i % 2 ? 'goth' : 'ebm'], { a: 9, b: 9 });
      for (let i = 0; i < 120; i++) state.pool[`far${i}`] = tagged(`far${i}`, ['alternative', ...[outside[i % 12], outside[(i + 5) % 12], 'darkwave'].sort()], { a: 1 });   // one genre of the user's in three
      close += pickSurprise(state, 50).filter((id) => id.startsWith('close')).length;
    }
    assert.ok(close / 20 > 40, `close: ${close / 20} of 50`);
  });
  test('albums found one step beyond the collection only fill what its own recommendations leave empty', () => {
    const state = stateWith([]);
    state.tasteTags = { darkwave: 40 };
    state.albumTags = { a: 'darkwave', b: 'darkwave' };
    for (let i = 0; i < 12; i++) state.pool[`own${i}`] = tagged(`own${i}`, ['darkwave'], { a: 1 });
    for (let i = 0; i < 80; i++) state.pool[`hop${i}`] = tagged(`hop${i}`, ['darkwave'], { h: 20, k: 20 }, { hop: true });
    const picks = pickSurprise(state, 20);
    assert.equal(picks.length, 20);
    assert.equal(picks.slice(0, 12).filter((id) => id.startsWith('own')).length, 12);
  });
});

describe('pickSources', () => {
  const source = (n) => ({ url: `https://s${n}.bandcamp.com/album/x`, title: `S${n}`, artist: `artist ${n}` });

  test('never reads sources that produced lots of dislikes, and reads unread ones first', () => {
    const state = emptyState();
    state.owned = { ...owned, sources: Array.from({ length: 10 }, (_, i) => source(i)) };
    state.sourceDislikes[hashSource(source(0).url)] = 5;
    for (let i = 1; i < 5; i++) state.sampled[source(i).url] = Date.now();
    const picked = pickSources(state, 5);
    assert.ok(!picked.some((s) => s.url === source(0).url));
    assert.deepEqual(new Set(picked.map((s) => s.url)), new Set([5, 6, 7, 8, 9].map((i) => source(i).url)));
  });

  test('liked albums become sources, and sources that produced likes get priority slots', () => {
    const state = emptyState();
    state.owned = { ...owned, sources: Array.from({ length: 30 }, (_, i) => source(i)) };
    state.pool['77'] = { id: '77', title: 'Liked', artist: 'x', url: 'https://liked.bandcamp.com/album/z', srcs: {} };
    state.liked = ['77'];
    state.sourceLikes[hashSource(source(4).url)] = 2;
    const picked = pickSources(state, 10);
    assert.equal(picked[0].url, 'https://liked.bandcamp.com/album/z');
    assert.ok(picked.some((s) => s.url === source(4).url));
  });
});

test('markShown remembers albums and their artists for today; tomorrow only the ones that were played stay out', () => {
  const state = stateWith([candidate('3', '6', { s: 1 }), candidate('4', '7', { s: 1 })]);
  markShown(state, ['3', '4']);
  assert.deepEqual(state.shownToday, ['3', '4']);
  assert.deepEqual(state.shownArtistsToday, ['6', '7']);
  assert.ok(pickBest(state, 2).includes('3'), 'another list of the same day may show it again');
  assert.equal(markPlayed(state, '3'), true);
  assert.equal(markPlayed(state, '3'), false, 'the second time changes nothing');
  assert.equal(markPlayed(state, '999'), false, 'an album the pool does not know is ignored');
  rollShownOver(state, '2026-10-09');
  assert.deepEqual(state.shown, ['3']);
  assert.deepEqual(state.shownArtists, ['6:a6']);
  assert.deepEqual(state.playedToday, []);
  assert.deepEqual(pickBest(state, 2), ['4'], 'the played one stays out on the next day; the one only shown comes back');
});

test('an album skipped before 1.8.0 was kept without its artist: skipping or playing it again keeps the artist out too', () => {
  const state = stateWith([candidate('3', '6', { s: 1 }), candidate('5', '6', { s: 1 }), candidate('4', '7', { s: 1 })]);
  state.playedToday = ['3'];
  assert.equal(markPlayed(state, '3'), true);
  assert.equal(markPlayed(state, '3'), false);
  assert.deepEqual(state.playedToday, ['3']);
  rollShownOver(state, '2026-10-09');
  assert.deepEqual(pickBest(state, 3), ['4']);
});

describe('a page with several artists (a label)', () => {
  const on = (id, page, artist) => ({ ...candidate(id, page, { s: 1 }), artist });
  const nextDay = (state, ...played) => { played.forEach((id) => markPlayed(state, id)); rollShownOver(state, '2026-10-09'); };

  test('playing one of its albums keeps out that artist, not the others of the page', () => {
    const state = stateWith([on('3', '6', 'Band One'), on('4', '6', 'band  one '), on('5', '6', 'Band Two')]);
    nextDay(state, '3');
    assert.deepEqual(pickBest(state, 3), ['5']);
    const found = { rock: [{ ...on('7', '6', 'Band One'), discover: true }, { ...on('8', '6', 'Band Three'), discover: true }] };
    assert.deepEqual(pickDiscover(state, found, ['rock'], 5).map((album) => album.id), ['8']);
  });

  test('playing a compilation keeps out only that compilation', () => {
    const state = stateWith([on('3', '6', 'Various Artists'), on('4', '6', 'Various Artists')]);
    assert.equal(markPlayed(state, '3'), true);
    assert.equal(markPlayed(state, '3'), false, 'the second time changes nothing');
    nextDay(state);
    assert.deepEqual(state.shownArtists, []);
    assert.deepEqual(pickBest(state, 2), ['4']);
  });

  test('what an older version kept (the page only) still counts', () => {
    const state = stateWith([on('3', '6', 'Band One'), on('4', '7', 'Band Two')]);
    state.shownArtists = ['6'];
    assert.deepEqual(pickBest(state, 2), ['4']);
  });
});

/** The albums of the pool that carry a tag of `keys`, in the order a Tags list puts them. */
const ordered = (state, keys) => { const judge = tagJudge(state, keys); return judge.order(Object.values(state.pool).filter(judge.carries)).map(({ id }) => id); };

describe('tagJudge', () => {
  const album = (n, tags, srcs = { s: 1 }) => ({ id: String(n), artistId: `a${n}`, title: `T${n}`, artist: `A${n}`, url: `https://c.bandcamp.com/album/${n}`, srcs, tags });
  test('an album carries the tags or not, and the ones with more of them come first', () => {
    const state = stateWith([
      album(1, ['pop'], { s: 9, t: 9 }), album(2, ['metal'], { s: 1 }), album(3, ['metal', 'doom'], { s: 1 }),
      album(4, undefined, { s: 1 }), album(5, ['doom'], { s: 2 }),
    ]);
    const picks = ordered(state, ['metal', 'doom']);
    assert.equal(picks[0], '3', 'the one with both genres first');
    assert.deepEqual(picks.slice(1).sort(), ['2', '5'], 'then those with one; not the one of another genre, nor the one with no tags known');
  });
  test('among albums of the genre, the closest to the taste come first: sources, fans, thermometer and the other tags', () => {
    const state = stateWith([]);
    state.tasteTags = { metal: 20, doom: 20, sludge: 20 };
    for (let i = 0; i < 10; i++) {
      state.pool[`strong${i}`] = album(`strong${i}`, ['metal', 'doom', 'sludge'], { s: 15 });
      state.pool[`late${i}`] = album(`late${i}`, ['polka', 'ska', 'house', 'metal'], { s: 15 });      // nothing else in common with the taste
      state.pool[`rejected${i}`] = album(`rejected${i}`, ['metal', 'doom'], { bad: 15 });             // from an album whose suggestions were turned down
    }
    state.sourceDislikes[hashSource('bad')] = 6;
    const picks = ordered(state, ['metal']);
    assert.equal(picks.length, 30, 'the taste only orders: nothing is left out');
    assert.ok(picks.slice(0, 10).every((id) => id.startsWith('strong')), picks.join(' '));
  });
  test('with several genres each one gets its turn: the one with more albums does not leave the others out', () => {
    const state = stateWith([]);
    for (let i = 0; i < 80; i++) state.pool[`i${i}`] = album(`i${i}`, ['industrial'], { s: 9, t: 9 });
    for (let i = 0; i < 40; i++) state.pool[`g${i}`] = album(`g${i}`, ['goth'], { s: 1 });
    const picks = ordered(state, ['industrial', 'goth']).slice(0, 50);
    assert.equal(picks.filter((id) => id.startsWith('g')).length, 25);
  });
  test('the genre counts wherever it is among the tags', () => {
    const state = stateWith([album(11, ['alternative', 'coldwave', 'darkwave', 'ebm', 'goth', 'shoegaze']), album(12, ['alternative', 'coldwave'])]);
    assert.deepEqual(ordered(state, ['shoegaze']), ['11']);
  });
  describe('how tied an album is to the genres of the list', () => {
    // ebm usually comes with industrial; sludge, hardcore and doom with metal
    const mixed = () => {
      const state = stateWith([]);
      for (let i = 0; i < 12; i++) state.albumTags[`own-i${i}`] = 'industrial|ebm';
      for (let i = 0; i < 30; i++) state.albumTags[`own-m${i}`] = 'metal|sludge|hardcore|doom';
      return state;
    };
    const close = album('close', ['ebm', 'industrial']);
    const loose = album('loose', ['doom', 'hardcore', 'industrial', 'metal', 'sludge'], { s: 90, t: 90, u: 90 });
    test('the genres that usually come with the tag tie the album to it, the others loosen it, and the most tied come first', () => {
      const state = mixed();
      Object.assign(state.pool, { close, loose });
      const tied = genreTies(state, ['industrial']);
      assert.ok(tied(close) > 0.7, String(tied(close)));
      assert.ok(tied(loose) < TIED_ENOUGH, String(tied(loose)));
      const { fits } = tagJudge(state, ['industrial']);
      assert.ok(fits(close) && !fits(loose), 'however many albums point at the loose one');
    });
    test('when nearly every album known has the tag, the genres that come with it still tie an album to it', () => {
      const state = mixed();
      for (let i = 0; i < 200; i++) state.albumTags[`read-${i}`] = i % 4 ? 'industrial|ebm' : 'industrial';
      const { fits } = tagJudge(state, ['industrial']);
      assert.ok(fits(close));
      assert.ok(!fits(loose));
    });
    test('an umbrella tag and a tag that is no known genre can be the one of the list too', () => {
      const state = mixed();
      for (const key of ['ambient', 'myscene']) {
        const only = album(`only-${key}`, [key]);
        state.pool[only.id] = only;
        assert.equal(genreTies(state, [key])(only), 1);
      }
    });
    test('a genre seen too few times says nothing for or against, and neither does a collection of a single genre', () => {
      const state = mixed();
      const rare = album('rare', ['industrial', 'polka', 'ska', 'house', 'trance']);
      state.pool.rare = rare;
      assert.equal(genreTies(state, ['industrial'])(rare), 1);
      const single = stateWith([]);
      for (let i = 0; i < 12; i++) single.albumTags[`x${i}`] = 'metal|sludge|doom|hardcore';
      single.pool.a = album('a', ['metal', 'sludge', 'doom', 'hardcore']);
      assert.equal(genreTies(single, ['metal'])(single.pool.a), 1);
    });
  });
});

describe('how much each album counts', () => {
  const src = (n, extra = {}) => ({ url: `https://s${n}.bandcamp.com/album/x`, title: `S${n}`, artist: `artist ${n}`, ...extra });

  test('saved albums count a little less than purchases, and recent ones more than old ones', () => {
    const state = emptyState();
    state.owned = { ...owned, sources: [src(1, { kind: 'collection', recent: 1 }), src(2, { kind: 'wishlist', recent: 1 }), src(3, { kind: 'collection', recent: 0 })] };
    const weigh = createSourceWeigher(state);
    assert.ok(weigh(src(2).url) < weigh(src(1).url), 'saved < purchased');
    assert.ok(weigh(src(2).url) > 0.7 * weigh(src(1).url), 'but only a little');
    assert.ok(weigh(src(3).url) < weigh(src(1).url), 'old < recent');
    assert.ok(weigh(src(3).url) >= 0.7, 'old items still count');
  });

  test('albums liked in the extension count the most', () => {
    const state = emptyState();
    state.owned = { ...owned, sources: [src(1, { kind: 'collection', recent: 1 }), src(2, { kind: 'wishlist', recent: 1 })] };
    state.pool['9'] = { id: '9', url: src(2).url };
    state.liked = ['9'];
    const weigh = createSourceWeigher(state);
    assert.ok(weigh(src(2).url) > weigh(src(1).url));
  });

  test('more fans in common raise the score', () => {
    const state = stateWith([]);
    const few = { id: 'a', artistId: 'a', url: 'a', srcs: { u: 2 } };
    const many = { id: 'b', artistId: 'b', url: 'b', srcs: { u: 40 } };
    assert.ok(score(many, state) > score(few, state));
  });

  test('tags: a fitting album outranks an unrelated one with the same sources, and dislikes never touch tags', () => {
    const state = stateWith([]);
    state.tasteTags = { metal: 5, noise: 3 };
    const fitting = { id: 'a', artistId: 'a', url: 'a', srcs: { u: 3 }, tags: ['metal'] };
    const unrelated = { id: 'b', artistId: 'b', url: 'b', srcs: { u: 3 }, tags: ['schlager'] };
    assert.ok(score(fitting, state) > score(unrelated, state));
    const before = { ...state.tasteTags };
    state.sourceDislikes.x = 3;
    assert.deepEqual(state.tasteTags, before);
  });

  test('"don\'t show music like this": the artist of a hidden album and the albums Bandcamp pairs with it do not come back', () => {
    const state = stateWith([candidate('a', 'x', { u: 3 }), candidate('b', 'y', { u: 3 }), candidate('c', 'z', { u: 3 }), candidate('d', 'x', { u: 3 })]);
    assert.equal(pickBest(state, 4).length, 4);
    state.avoid = { 99: { artistId: 'x', near: ['b'] } };
    assert.deepEqual(pickBest(state, 4), ['c'], 'the artist x and the neighbour b are out');
  });

  describe('hidden albums of a label', () => {
    const label = () => stateWith([{ ...candidate('a', '7', { u: 3 }), artist: 'Artist A' }, { ...candidate('b', '7', { u: 3 }), artist: 'Artist B' }]);
    test('hiding one keeps out its artist only', () => {
      const state = label();
      state.avoid = { 99: { artistId: '7', artist: '7:artist a', near: [] } };
      assert.deepEqual(pickBest(state, 5), ['b']);
    });
    test('hiding a compilation keeps out no artist', () => {
      const state = label();
      state.avoid = { 99: { artistId: '7', artist: '', near: [] } };
      assert.deepEqual(pickBest(state, 5).sort(), ['a', 'b']);
    });
    test('what an older version hid still goes by the page', () => {
      const state = label();
      state.avoid = { 99: { artistId: '7', near: [] } };
      assert.deepEqual(pickBest(state, 5), []);
    });
  });

  test('hidden from a genre list: out of lists of that genre (album, artist, neighbours), still there in lists of others', () => {
    const tagged = (id, artist, tags) => ({ ...candidate(id, artist, { u: 3 }), tags });
    const state = stateWith([tagged('a', 'x', ['ebm']), tagged('b', 'y', ['ebm']), tagged('c', 'z', ['ebm']), tagged('d', 'x', ['ebm', 'metal'])]);
    state.scoped = { 99: { keys: ['ebm'], artistId: 'x', near: ['b'] } };
    const shown = (keys) => ordered(state, keys).filter((id) => mayShow(state, { keys })(state.pool[id])).sort();
    assert.deepEqual(shown(['ebm']), ['c'], 'artist x and the neighbour b are out of the ebm list');
    assert.deepEqual(shown(['ebm', 'industrial']), ['c'], 'and of a list that shares ebm');
    assert.ok(shown(['metal']).includes('d'), 'but not of a list of another genre');
    assert.deepEqual(pickBest(state, 4).sort(), ['a', 'b', 'c', 'd'], 'nor of the daily lists');
  });

  test('in a genre list, an album recommended by more of the user\'s albums comes first', () => {
    const one = { ...candidate('a', 'a', { u: 3 }), tags: ['ebm'] };
    const three = { ...candidate('b', 'b', { u: 3, v: 3, w: 3 }), tags: ['ebm'] };
    const state = stateWith([one, three]);
    assert.deepEqual(ordered(state, ['ebm']), ['b', 'a']);
  });

  test('pickSources never picks pages the extension cannot read (labels on their own domain)', () => {
    const state = emptyState();
    state.owned = { ...owned, sources: [
      { url: 'https://listen.20buckspin.com/album/x', title: 'T', artist: 'A' },
      { url: 'https://ok.bandcamp.com/album/y', title: 'U', artist: 'B' },
    ] };
    assert.deepEqual(pickSources(state, 5).map((s) => s.url), ['https://ok.bandcamp.com/album/y']);
  });

  test('pickSources keeps at most two albums per artist', () => {
    const state = emptyState();
    state.owned = { ...owned, sources: Array.from({ length: 20 }, (_, i) => ({ url: `https://s${i}.bandcamp.com/a`, title: `T${i}`, artist: i < 10 ? 'same artist' : `artist ${i}` })) };
    const picked = pickSources(state, 20);
    assert.ok(picked.filter((s) => s.artist === 'same artist').length <= 2);
  });
});

describe('the genres take turns', () => {
  const album = (n, tags, srcs) => ({ id: String(n), artistId: `a${n}`, title: `T${n}`, artist: `A${n}`, url: `https://c.bandcamp.com/album/${n}`, srcs, tags });

  function crowdedState() {
    const state = stateWith([]);
    state.tasteTags = { electronic: 50, industrial: 40, ebm: 30, darkwave: 8 };      // darkwave is a small part of this library
    for (let i = 0; i < 100; i++) state.sampled[`https://s${i}.bandcamp.com/a`] = 1; // 100 albums were read
    // 25 darkwave albums that Bandcamp recommends a lot (they rank first), then 40 albums of the user's main genres
    for (let i = 0; i < 25; i++) state.pool[`d${i}`] = album(`d${i}`, ['darkwave', 'electronic'], { s1: 9, s2: 9, s3: 9 });
    for (let i = 0; i < 40; i++) state.pool[`m${i}`] = album(`m${i}`, i % 2 ? ['industrial', 'electronic'] : ['ebm', 'electronic'], { s1: 3 });
    return state;
  }
  const withTag = (state, ids, tag) => ids.filter((id) => state.pool[id].tags.includes(tag)).length;

  test('a genre that ranks first does not take over the list', () => {
    const state = crowdedState();
    const picks = pickBest(state, 30);
    assert.equal(picks.length, 30);
    // three genres take turns: ten albums each
    assert.equal(withTag(state, picks, 'darkwave'), 10);
  });

  test('the genres most of the collection carries get no more room than the others', () => {
    const state = stateWith([]);
    // industrial, ebm and techno are on most of the user's albums; coldwave, noise and synthpop on a few
    state.tasteTags = { industrial: 90, ebm: 80, techno: 70, coldwave: 10, noise: 10, synthpop: 10 };
    for (let i = 0; i < 100; i++) state.sampled[`https://s${i}.bandcamp.com/a`] = 1;
    const big = ['industrial', 'ebm', 'techno'];
    for (let i = 0; i < 60; i++) state.pool[`b${i}`] = album(`b${i}`, [big[i % 3], big[(i + 1) % 3]], { s1: 9, s2: 9, s3: 9 });   // rank first
    for (const genre of ['coldwave', 'noise', 'synthpop']) for (let i = 0; i < 10; i++) state.pool[`${genre}${i}`] = album(`${genre}${i}`, [genre], { s1: 2 });
    const picks = pickBest(state, 30);
    const main = (genre) => picks.filter((id) => state.pool[id].tags[0] === genre).length;   // (an album counts for its main genre)
    for (const genre of [...big, 'coldwave', 'noise', 'synthpop']) assert.equal(main(genre), 5, genre);
  });

  test('a genre the collection has more of gets more turns, by the square root of its size', () => {
    const state = stateWith([]);
    state.tasteTags = { industrial: 80, goth: 20 };
    for (let i = 0; i < 100; i++) state.sampled[`https://s${i}.bandcamp.com/a`] = 1;
    // 400 of the user's albums are industrial and 100 goth: 4 times as many, so 2 times the turns (the square root), not 4
    state.albumTags = {};
    for (let i = 0; i < 400; i++) state.albumTags[`i${i}`] = 'industrial';
    for (let i = 0; i < 100; i++) state.albumTags[`g${i}`] = 'goth';
    for (let i = 0; i < 40; i++) state.pool[`pi${i}`] = album(`pi${i}`, ['industrial'], { s1: 3 });
    for (let i = 0; i < 40; i++) state.pool[`pg${i}`] = album(`pg${i}`, ['goth'], { s1: 3 });
    const picks = pickBest(state, 30);
    assert.equal(picks.filter((id) => id.startsWith('pi')).length, 20);
    assert.equal(picks.filter((id) => id.startsWith('pg')).length, 10);
  });

  test('the turns are taken among the best-ranked albums: a small genre does not bring albums from the bottom of the ranking', () => {
    const state = stateWith([]);
    state.tasteTags = { industrial: 80, goth: 20 };
    state.albumTags = {};
    for (let i = 0; i < 80; i++) state.albumTags[`i${i}`] = 'industrial';
    for (let i = 0; i < 20; i++) state.albumTags[`g${i}`] = 'goth';
    // 30 industrial albums (the top 3 x 10) that four albums point at, then goth ones that a single album points at
    for (let i = 0; i < 30; i++) state.pool[`pi${i}`] = album(`pi${i}`, ['industrial'], { s1: 9, s2: 9, s3: 9, s4: 9 });
    for (let i = 0; i < 20; i++) state.pool[`pg${i}`] = album(`pg${i}`, ['goth'], { s1: 1 });
    const picks = pickBest(state, 10);
    assert.equal(picks.length, 10);
    assert.equal(picks.filter((id) => id.startsWith('pg')).length, 0);
    // the rest of the ranking still fills a list that the top alone cannot
    for (let i = 5; i < 30; i++) state.pool[`pi${i}`].artistId = 'api0';
    assert.equal(new Set(pickBest(state, 10).map((id) => state.pool[id].artistId)).size, 10);
  });

  test('albums found one step beyond the collection fill the list, they never take the place of its own recommendations', () => {
    const state = stateWith([]);
    state.tasteTags = { industrial: 80, goth: 20 };
    state.albumTags = {};
    for (let i = 0; i < 80; i++) state.albumTags[`i${i}`] = 'industrial';
    for (let i = 0; i < 20; i++) state.albumTags[`g${i}`] = 'goth';
    for (let i = 0; i < 12; i++) state.pool[`own${i}`] = album(`own${i}`, ['industrial'], { s1: 1 });
    for (let i = 0; i < 60; i++) state.pool[`hop${i}`] = { ...album(`hop${i}`, [i % 2 ? 'goth' : 'industrial'], { h1: 20, h2: 20, h3: 20, h4: 20 }), hop: true };
    state.pool.hop0.artistId = 'aown0';   // an artist already in the list
    const picks = pickBest(state, 20);
    assert.equal(picks.length, 20);
    assert.ok(picks.slice(0, 12).every((id) => id.startsWith('own')), picks.join(' '));
    assert.equal(new Set(picks.map((id) => state.pool[id].artistId)).size, 20);
  });

  test('two spellings of one genre count and take turns as one ("gothic" is goth)', () => {
    const state = stateWith([]);
    state.tasteTags = { industrial: 50, goth: 50 };
    for (let i = 0; i < 100; i++) state.sampled[`https://s${i}.bandcamp.com/a`] = 1;
    state.albumTags = {};
    for (let i = 0; i < 100; i++) state.albumTags[`i${i}`] = 'industrial';
    for (let i = 0; i < 50; i++) state.albumTags[`g${i}`] = 'goth';
    for (let i = 0; i < 50; i++) state.albumTags[`h${i}`] = 'gothic';   // 100 goth albums in all: the same weight as industrial
    for (let i = 0; i < 30; i++) state.pool[`pi${i}`] = album(`pi${i}`, ['industrial'], { s1: 3 });
    for (let i = 0; i < 15; i++) state.pool[`pg${i}`] = album(`pg${i}`, ['goth'], { s1: 3 });
    for (let i = 0; i < 15; i++) state.pool[`ph${i}`] = album(`ph${i}`, ['gothic'], { s1: 3 });
    const picks = pickBest(state, 20);
    assert.equal(picks.filter((id) => id.startsWith('pi')).length, 10);
    assert.equal(picks.filter((id) => id.startsWith('pg') || id.startsWith('ph')).length, 10);
  });

  test('a genre gets more than the others only when the others have nothing left', () => {
    const state = stateWith([]);
    state.tasteTags = { industrial: 90, noise: 10 };
    for (let i = 0; i < 100; i++) state.sampled[`https://s${i}.bandcamp.com/a`] = 1;
    for (let i = 0; i < 40; i++) state.pool[`i${i}`] = album(`i${i}`, ['industrial'], { s1: 3 });
    for (let i = 0; i < 2; i++) state.pool[`n${i}`] = album(`n${i}`, ['noise'], { s1: 1 });
    const picks = pickBest(state, 20);
    assert.equal(picks.length, 20);
    assert.equal(picks.filter((id) => id.startsWith('n')).length, 2);
  });

  test('the limit is relaxed instead of returning a short list', () => {
    const state = stateWith([]);
    state.tasteTags = { electronic: 50, darkwave: 8 };
    for (let i = 0; i < 100; i++) state.sampled[`https://s${i}.bandcamp.com/a`] = 1;
    for (let i = 0; i < 10; i++) state.pool[`d${i}`] = album(`d${i}`, ['darkwave'], { s1: 3 });
    assert.equal(pickBest(state, 8).length, 8);
  });

  test('without a taste profile nothing is limited', () => {
    const state = stateWith([]);
    for (let i = 0; i < 10; i++) state.pool[`d${i}`] = album(`d${i}`, ['darkwave'], { s1: 3 });
    assert.equal(pickBest(state, 8).length, 8);
  });

  test('stored profiles merge old spellings of the same tag', () => {
    const state = emptyState();
    state.tasteTags = { 'e.b.m': 6, ebm: 29, 'electronic body music': 4, 'dark wave': 2, darkwave: 8 };
    migrateState(state);
    assert.equal(state.tasteTags.ebm, 39);
    assert.equal(state.tasteTags.darkwave, 10);
    assert.equal(Object.keys(state.tasteTags).length, 2);
  });
});

describe('a list that fits and varies', () => {
  const album = (n, tags, srcs = { s1: 3 }) => ({ id: String(n), artistId: `a${n}`, title: `T${n}`, artist: `A${n}`, url: `https://c.bandcamp.com/album/${n}`, srcs, tags });
  const profileState = () => {
    const state = stateWith([]);
    state.tasteTags = { postpunk: 20, darkwave: 20, ebm: 20, synthpop: 20 };
    for (let i = 0; i < 100; i++) state.sampled[`https://s${i}.bandcamp.com/a`] = 1;
    return state;
  };

  test('an album that shares no genre with the taste, or whose tags were not read, does not get in', () => {
    const state = profileState();
    for (let i = 0; i < 6; i++) state.pool[`f${i}`] = album(`f${i}`, ['postpunk']);
    state.pool.x1 = album('x1', ['bossa nova'], { s1: 9, s2: 9, s3: 9 });   // ranks high, but nothing to do with the taste
    state.pool.x2 = album('x2', undefined, { s1: 9, s2: 9, s3: 9 });        // tags not read
    const picks = pickBest(state, 6);
    assert.equal(picks.length, 6);
    assert.ok(!picks.includes('x1') && !picks.includes('x2'));
  });

  test('without a single album with known tags, the ranking alone is used', () => {
    const state = profileState();
    for (let i = 0; i < 4; i++) state.pool[`n${i}`] = album(`n${i}`, undefined);
    assert.equal(pickBest(state, 4).length, 4);
  });

  test('one genre does not take more than the others while they have albums', () => {
    const state = profileState();
    for (let i = 0; i < 40; i++) state.pool[`p${i}`] = album(`p${i}`, ['postpunk'], { s1: 9, s2: 9 });   // ranks first
    for (let i = 0; i < 10; i++) state.pool[`d${i}`] = album(`d${i}`, ['darkwave']);
    for (let i = 0; i < 10; i++) state.pool[`e${i}`] = album(`e${i}`, ['ebm']);
    for (let i = 0; i < 10; i++) state.pool[`y${i}`] = album(`y${i}`, ['synthpop']);
    const picks = pickBest(state, 20);
    assert.equal(picks.length, 20);
    const first = picks.filter((id) => id.startsWith('p')).length;
    assert.ok(first <= 7, `postpunk: ${first}`);   // the genres in the top of the ranking (60 albums here) take turns: a third of 20 at most, though it fills two thirds of the top
  });

  test('two albums of the same genre are not put next to each other when it can be avoided', () => {
    const genre = { a: 'x', b: 'x', c: 'y', d: 'x', e: 'y' };
    const spread = spreadByGenre(['a', 'b', 'c', 'd', 'e'], (id) => genre[id]);
    assert.deepEqual([...spread].sort(), ['a', 'b', 'c', 'd', 'e']);
    for (let i = 1; i < spread.length; i += 1) assert.notEqual(genre[spread[i]], genre[spread[i - 1]]);
  });
});

describe('what is close enough to get in', () => {
  const album = (n, tags, srcs = { s1: 3 }) => ({ id: String(n), artistId: `a${n}`, title: `T${n}`, artist: `A${n}`, url: `https://c.bandcamp.com/album/${n}`, srcs, tags });
  // 100 of the user's albums with known tags: post-punk and darkwave are theirs; trap is on one of them; "female vocals" on ten
  function collectionState() {
    const state = stateWith([]);
    for (let i = 0; i < 100; i++) {
      const tags = ['electronic', i % 2 ? 'postpunk' : 'darkwave'];
      if (i === 0) tags.push('trap');
      if (i < 10) tags.push('femalevocals');
      state.albumTags[hashSource(`https://s${i}.bandcamp.com/a`)] = tags.join('|');
      for (const tag of tags) state.tasteTags[tag] = (state.tasteTags[tag] || 0) + 1;
    }
    for (let i = 0; i < 6; i++) state.pool[`f${i}`] = album(`f${i}`, ['postpunk']);
    return state;
  }
  const strangers = {
    'a genre of a single album of theirs': ['trap'],
    'only a word that is not a genre, however common': ['femalevocals'],
    'only an umbrella genre': ['electronic'],
    'one genre of theirs among several others': ['darkwave', 'disco', 'reggae', 'salsa'],
  };

  test('where a genre is among the tags does not matter: Bandcamp gives them in alphabetical order', () => {
    const state = collectionState();
    state.pool.two = album('two', ['alternative', 'black metal', 'coldwave', 'dream pop', 'darkwave', 'post-punk'], { s1: 9, s2: 9, s3: 9 });   // two genres of theirs, the last ones
    state.pool.half = album('half', ['alternative', 'electronic', 'experimental', 'rock', 'coldwave', 'post-punk'], { s1: 9, s2: 9, s3: 9 }); // one of its two real genres
    for (const id of ['two', 'half']) {
      assert.ok(pickBest(state, 8).includes(id), `best: ${id}`);
      assert.ok(pickSurprise(state, 8).includes(id), `surprise: ${id}`);
    }
  });

  test('a subgenre of a genre of theirs does not count against the album, and is not enough by itself', () => {
    const state = collectionState();
    for (let i = 0; i < 100; i += 10) state.albumTags[hashSource(`https://s${i}.bandcamp.com/a`)] += '|metal';
    state.pool.sub = album('sub', ['metal', 'brutal death metal', 'death metal', 'progressive metal', 'technical death metal'], { s1: 9, s2: 9, s3: 9 });
    state.pool.only = album('only', ['death metal', 'progressive metal'], { s1: 9, s2: 9, s3: 9 });
    const picks = pickBest(state, 8);
    assert.ok(picks.includes('sub'));
    assert.ok(!picks.includes('only'));
  });

  test('an album with several genres of theirs takes the turn of the rarest one, not of the first in the alphabet', () => {
    const state = stateWith([]);
    state.tasteTags = { ebm: 90, techno: 10 };
    for (let i = 0; i < 90; i++) state.albumTags[`e${i}`] = 'ebm';
    for (let i = 0; i < 10; i++) state.albumTags[`t${i}`] = 'techno';
    for (let i = 0; i < 40; i++) state.pool[`e${i}`] = album(`e${i}`, ['ebm']);
    for (let i = 0; i < 40; i++) state.pool[`t${i}`] = album(`t${i}`, ['ebm', 'techno']);
    const techno = pickBest(state, 20).filter((id) => id.startsWith('t')).length;
    assert.equal(techno, 5);   // the square root of 90 against 10: three turns to one
  });

  for (const [what, tags] of Object.entries(strangers)) {
    test(`${what} is not enough, in "best matches" or "surprise me"`, () => {
      const state = collectionState();
      state.pool.x = album('x', tags, { s1: 9, s2: 9, s3: 9 });
      assert.ok(!pickBest(state, 7).includes('x'), 'best');
      assert.ok(!pickSurprise(state, 7).includes('x'), 'surprise');
    });
  }

  test('"surprise me" reaches the smaller genres of the collection, which "best matches" leaves out', () => {
    const state = collectionState();
    for (let i = 0; i < 2; i++) state.albumTags[hashSource(`https://s${i}.bandcamp.com/a`)] += '|drone';   // 2% of the albums
    state.tasteTags.drone = 2;
    state.pool.x = album('x', ['drone'], { s1: 9, s2: 9, s3: 9 });
    assert.ok(pickSurprise(state, 7).includes('x'), 'surprise');
    assert.ok(!pickBest(state, 7).includes('x'), 'best');
  });

  test('a list is short, or empty, rather than filled with albums that are not close', () => {
    const state = collectionState();
    state.pool = { x: album('x', ['trap']), y: album('y', ['schlager']) };
    assert.deepEqual(pickBest(state, 5), []);
  });

  test('a collection with no genre in common between its albums keeps the old rule (any tag in common)', () => {
    const state = stateWith([]);
    for (let i = 0; i < 100; i++) state.albumTags[hashSource(`https://s${i}.bandcamp.com/a`)] = `scene${i}`;
    state.tasteTags = { scene1: 1 };
    state.pool.x = album('x', ['scene1']);
    assert.deepEqual(pickBest(state, 5), ['x']);
  });
});

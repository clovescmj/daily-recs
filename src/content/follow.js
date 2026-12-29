// Whether the Bandcamp page scrolls to the row of the card that plays, and where to. Classic script (content scripts cannot import): it adds
// `DRFollow` for profile-tab.js. Nothing of the page is read here, so the rules can be tested.
globalThis.DRFollow = (() => {
  const GAP = 24;   // between the fixed bar at the top and the row

  /**
   * The position the page scrolls to, or null to stay. `mode` is why another card plays: 'auto' (the song ended), 'go' (next, previous or a row
   * of the queue) or 'play' (a card or the play button of the page). `row` and `prev` (the card that played before, or null) are { top, bottom }
   * from the top of the frame; `frameTop` is where the frame is in the window; `topBar` and `bottomBar` are the heights of what covers it.
   */
  function target({ mode, row, prev, frameTop, viewHeight, topBar, bottomBar, scrollY }) {
    const from = topBar;
    const to = viewHeight - bottomBar;
    const onScreen = ({ top, bottom }) => frameTop + bottom > from && frameTop + top < to;
    // (in a window shorter than a row, any part of it is enough: the page must not move under the pointer)
    const fits = (it) => (it.bottom - it.top > to - from ? onScreen(it) : frameTop + it.top >= from && frameTop + it.bottom <= to);
    const sameRow = Boolean(prev) && prev.top === row.top;
    if (mode === 'auto' && (!prev || sameRow || !onScreen(prev))) return null;   // (the user is looking at something else)
    if (mode === 'go' && sameRow && fits(row)) return null;
    if (mode === 'play' && fits(row)) return null;
    return Math.max(0, scrollY + frameTop + row.top - topBar - GAP);
  }

  return { target };
})();

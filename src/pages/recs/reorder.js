// The cards go from one order to the other: they fade out, change places while they are not seen, and fade in. Only when the user picks an order:
// the albums that arrive by themselves come in without it, so the page does not blink while a song plays.
import { $ } from './dom.js';

const LONGEST_MS = 400;   // (a page in the background may never say that a fade is over)
let turn = 0;

/** `draw` puts the cards in the new order. A second change during the fade takes the place of the first one. */
export async function reorderCards(draw) {
  const grid = $('album-grid');
  const mine = ++turn;
  grid.classList.add('is-reordering');
  const faded = Promise.allSettled(grid.getAnimations().map((animation) => animation.finished));   // (none when the system asks for less motion)
  await Promise.race([faded, new Promise((resolve) => setTimeout(resolve, LONGEST_MS))]);
  if (mine !== turn) return;
  try { draw(); } finally { grid.classList.remove('is-reordering'); }
}

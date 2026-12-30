// Album card markup and the in-place updates of its wishlist / dislike controls.
import { CARD_COVER, coverUrl } from '../../lib/covers.js';
import { esc, safeUrl } from './dom.js';
import { ADD_CIRCLE, BLOCK, CHECK_CIRCLE, HEART, HEART_FILLED, decorativeIcon, dislikeLabel, labelledIcon, saveLabel, wishlistLabel } from './icons.js';

// A cover that is missing or does not load: a transparent pixel, so the grey box of the cover stays and the browser shows no broken image over it
const NO_COVER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
/** Call once: `error` does not bubble, so it is caught on the way down. */
export function replaceBrokenCovers(root = document) {
  root.addEventListener('error', ({ target }) => {
    if (target.tagName === 'IMG' && target.closest('.dr-card-cover') && target.getAttribute('src') !== NO_COVER) target.src = NO_COVER;
  }, true);
}

/** The page of the artist (or label) that published an album: the root of the site of the album. '#' when the address is not a page we can link to. */
function artistPage(albumUrl) {
  try {
    const { protocol, origin } = new URL(albumUrl);
    return protocol === 'https:' ? `${origin}/` : '#';
  } catch { return '#'; }
}

/**
 * `album`: a candidate from the state pool. `flags`: { wished (in the wishlist), saved (the song of the card is in Liked Songs), disliked }.
 * A card is for one song, the one the radio plays from that album: its title, the artist and the album under it. The heart and the +
 * are for that song. An album whose song is not known yet (a list made by an older version) shows the album as before.
 */
export function cardHtml(album, { wished = false, saved = false, disliked }) {
  const url = esc(safeUrl(album.url));   // the page of the album
  const albumTitle = esc(album.title);
  const song = album.song && album.song.title ? album.song : null;
  const songUrl = esc(safeUrl(song && song.url ? song.url : album.url));   // the page of the song (the album's when it has none)
  const artistUrl = esc(safeUrl(artistPage(album.url)));                    // the page of the artist or label that published it
  const title = esc(song ? song.title : album.title);
  const wishlistText = wishlistLabel(wished);
  const saveText = saveLabel(saved, Boolean(song));
  const dislikeText = dislikeLabel(disliked);
  return `<article class="dr-card${disliked ? ' is-disliked' : ''}" data-id="${album.id}" data-title="${title}" data-album="${albumTitle}">
    <div class="dr-card-cover">
      <a href="${url}" target="_blank" rel="noopener" data-open><img src="${album.art ? esc(safeUrl(coverUrl(album.art, CARD_COVER))) : NO_COVER}" alt="Cover of ${albumTitle} by ${esc(album.artist)}" loading="lazy"></a>
      <button type="button" class="dr-card-play" data-play title="Play" aria-label="Play ${title} by ${esc(album.artist)}">▶</button>
      <span class="dr-card-played">Played</span>
      <span class="dr-card-hidden" title="This album won't be shown again" aria-hidden="true">${decorativeIcon(BLOCK)}</span>
    </div>
    <div class="dr-card-body">
      <a class="dr-card-title" href="${song ? songUrl : url}" target="_blank" rel="noopener" data-open title="Open ${song ? 'song' : 'album'} on Bandcamp">${title}</a>
      <span class="dr-card-line">by <a class="dr-card-artist" href="${artistUrl}" target="_blank" rel="noopener" data-open title="Open artist on Bandcamp">${esc(album.artist)}</a></span>
      ${song ? `<span class="dr-card-line">from <a class="dr-card-album" href="${url}" target="_blank" rel="noopener" data-open title="Open album on Bandcamp">${albumTitle}</a></span>` : ''}
      <div class="dr-card-actions">
        <a href="#" class="dr-act dr-act--wish action-wishlist${wished ? ' is-on' : ''}" data-wish title="${wishlistText}" aria-label="${wishlistText}: ${title}">${labelledIcon(wished ? HEART_FILLED : HEART, wishlistText)}</a>
        <a href="#" class="dr-act dr-act--save action-save${saved ? ' is-on' : ''}" data-save title="${saveText}" aria-label="${saveText}: ${title}">${labelledIcon(saved ? CHECK_CIRCLE : ADD_CIRCLE, saveText)}</a>
        <a href="#" class="dr-act dr-act--dislike${disliked ? ' is-on' : ''}" data-dislike title="${dislikeText}" aria-label="${dislikeText}: ${albumTitle}">${labelledIcon(BLOCK, dislikeText)}</a>
      </div>
    </div>
  </article>`;
}

export const findCard = (id) => document.querySelector(`.dr-card[data-id="${id}"]`);
export const visibleCardIds = () => [...document.querySelectorAll('.dr-card:not(.is-disliked)')].map((card) => card.dataset.id);

/** Updates the state of one control of a card: its colour, its icon and its label. */
function paintControl(card, selector, on, path, label, name = card.dataset.title) {
  const link = card.querySelector(selector);
  if (link.title === label && link.classList.contains('is-on') === on) return;   // (called for every card each time the page is drawn)
  link.classList.toggle('is-on', on);
  link.querySelector('path').setAttribute('d', path);
  link.title = label;
  link.setAttribute('aria-label', `${label}: ${name}`);
  link.querySelector('title').textContent = label;
}

/** The button over the cover: what a click does to the song of the card. */
export function paintPlay(card, playing) {
  const button = card.querySelector('.dr-card-play');
  const label = playing ? 'Pause' : 'Play';
  if (button.title === label) return;
  button.title = label;
  button.setAttribute('aria-label', `${label} ${card.dataset.title} by ${card.querySelector('.dr-card-artist').textContent}`);
}

export const paintSave = (card, on) => paintControl(card, '[data-save]', on, on ? CHECK_CIRCLE : ADD_CIRCLE, saveLabel(on, card.querySelector('.dr-card-album') !== null));
export const paintWish = (card, on) => paintControl(card, '[data-wish]', on, on ? HEART_FILLED : HEART, wishlistLabel(on));

/** Dislike: the album is dimmed (the wishlist is not touched). */
export function paintDislike(card, on) {
  card.classList.toggle('is-disliked', on);
  paintControl(card, '[data-dislike]', on, BLOCK, dislikeLabel(on), card.dataset.album);   // (it is the album that is hidden, not only the song)
}

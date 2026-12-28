// Cover images in the size each place shows. Bandcamp serves every cover in fixed sizes, named by the end of the address
// (a<id>_16.jpg), and the ones its pages give us vary: the thumbnails under an album are 120 px, too small for a card.
// The size is chosen when the cover is drawn, so albums saved before get it too.

export const CARD_COVER = '16';    // 700 px: the cards (about 220 px, twice that on a dense screen) and the system's media controls
export const SMALL_COVER = '7';    // 150 px: the player bar (60 px), the queue (40 px) and the cover that flies to Liked Songs (72 px)

const ALBUM_COVER = /^(https:\/\/[a-z0-9-]+\.bcbits\.com\/img\/a\d+)_[a-z0-9_]+(\.[a-z]+)$/i;

/** The same cover in another size. An address that is not a Bandcamp album cover is returned as it is ('' when there is none). */
export const coverUrl = (url, size) => String(url || '').replace(ALBUM_COVER, `$1_${size}$2`);

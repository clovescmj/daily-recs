// Who an artist is, for the rules that keep artists out (played, owned, hidden).

const SEVERAL_ARTISTS = /^(various|various artists|v\.?\/?a\.?|compilation)$/;

/**
 * How an artist is remembered: the Bandcamp page with the name on the album, because the page of a label has albums of many artists.
 * Older versions kept the page only. '' for a compilation: it has no artist to keep out.
 */
export function artistKey(album) {
  const name = String(album.artist || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!album.artistId || SEVERAL_ARTISTS.test(name)) return '';
  return name ? `${album.artistId}:${name}` : album.artistId;
}

// The fake Bandcamp of the other tests, with an artist on top: their page, the search, and the pages of the albums related to them.
import { createFakeBandcamp } from './fake-bandcamp.js';

export const NOVA = { id: '71', name: 'Nova', url: 'https://nova.bandcamp.com/' };
const answer = (body, url) => ({ ok: true, status: 200, url, headers: { get: () => null }, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => body });
const album = (n) => ({ id: String(6000 + n), artistId: String(7000 + n), title: `Related ${n}`, artist: `Neighbour ${n}`, url: `https://rel${n}.bandcamp.com/album/related-${n}` });

/**
 * `related`: how many albums are related to the artist, each one linked to three more. `tagsOf(n)`: the genres of related album n; `ownTags`: of the artist's two
 * albums; `extra`: { url: { tags, recs, by } }, more pages; `music`: more links on the artist's page; `found`: what the album search gives.
 */
export function createFakeArtist({ related = 30, ownTags = ['shoegaze', 'dream pop'], tagsOf = () => ownTags, extra = {}, music = [], found = [], ...base } = {}) {
  const albums = Array.from({ length: related }, (_, n) => album(n));
  const pages = { ...extra };
  for (const title of ['one', 'two']) pages[`${NOVA.url}album/${title}`] = { tags: ownTags, recs: albums.slice(0, 3), by: 'Nova', ...(extra[`${NOVA.url}album/${title}`] || {}) };
  albums.forEach((item, n) => { pages[item.url] = { tags: tagsOf(n), recs: [3 * n + 3, 3 * n + 4, 3 * n + 5, n - 1].map((k) => albums[k]).filter(Boolean), by: item.artist }; });
  const fake = createFakeBandcamp({ libraryCount: 3, wishlistCount: 0, ...base });

  const html = ({ tags, recs = [], by = '' }) => `<script type="application/ld+json">${JSON.stringify({ byArtist: { name: by } })}</script>${
    tags.map((tag) => `<a class="tag" href="https://bandcamp.com/discover/${tag.replace(/ /g, '-')}?from=tralbum">${tag}</a>`).join('\n')}${
    recs.map((rec) => `<li class="recommended-album footer-cc" data-albumtitle="${rec.title}" data-albumid="${rec.id}" data-artist="${rec.artist}" data-artistid="${rec.artistId}">
      <a class="album-link" href="${rec.url}?from=footer"></a></li>`).join('')}`;

  async function fetch(url, options = {}) {
    const broken = fake.failures.some(({ match }) => match.test(String(url)));
    if (!broken && url === `${NOVA.url}music`) { fake.calls.push({ url }); return answer([`${NOVA.url}album/one`, `${NOVA.url}album/two`, ...music].map((link) => `<a href="${link}">x</a>`).join(''), url); }
    if (!broken && String(url).endsWith('/music')) { // the page of a related artist links to every album of theirs
      const links = Object.keys(pages).filter((page) => new URL(page).host === new URL(url).host);
      if (links.length) { fake.calls.push({ url }); return answer(links.map((link) => `<a href="${link}">x</a>`).join(''), url); }
    }
    if (!broken && String(url).includes('autocomplete_elastic')) { fake.calls.push({ url, body: options.body, credentials: options.credentials }); return answer({ auto: { results: found } }, url); }
    if (!broken && pages[url]) { fake.calls.push({ url }); return answer(html(pages[url]), url); }
    return fake.fetch(url, options);
  }
  return { ...fake, fetch, albums, pages };
}

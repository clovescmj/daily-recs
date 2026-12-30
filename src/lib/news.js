// The notice of what is new: the first block of the What's new page (its title, its text and its items), read as text (no DOM: this also runs in tests).

const decode = (text) => text
  .replace(/<[^>]*>/g, '')
  .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

const MAX_ITEMS = 8;
const MAX_LENGTH = 240;

const cut = (html) => decode(html).slice(0, MAX_LENGTH);

/**
 * `{ title, text, items, action }` of the first block of the page (what is new, the sentence under it, the improvements and the button to try it,
 * { open, label } or null), or null when there is none.
 */
export function latestNews(html) {
  const block = /<h2([^>]*)>([\s\S]*?)<\/h2>([\s\S]*?)(?=<h2[ >]|<p class="links">|$)/.exec(String(html || ''));
  if (!block) return null;
  const title = cut(block[2]);
  const text = cut((/<p>([\s\S]*?)<\/p>/.exec(block[3]) || [])[1] || '');
  const items = [...block[3].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => cut(m[1])).filter(Boolean).slice(0, MAX_ITEMS);
  const attribute = (name) => cut((new RegExp(`${name}="([^"]*)"`).exec(block[1]) || [])[1] || '');
  const [open, label] = [attribute('data-open'), attribute('data-label')];
  return title && (text || items.length) ? { title, text, items, action: open && label ? { open, label } : null } : null;
}

/**
 * Whether the notice is shown. It is when the block is not the one the user closed last time. A user who has not used the extension yet
 * (nothing seen, nothing of theirs saved) has nothing that is new to them: the block is only marked as seen.
 */
export function newsAction({ title, seen, hasLibrary }) {
  if (seen === title) return 'none';
  if (seen === undefined && !hasLibrary) return 'mark';
  return 'show';
}

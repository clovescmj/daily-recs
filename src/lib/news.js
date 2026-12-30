// The notice of what is new: the first block of the What's new page (its title and its items), read as text (no DOM: this also runs in tests).

const decode = (text) => text
  .replace(/<[^>]*>/g, '')
  .replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ')
  .trim();

const MAX_ITEMS = 8;
const MAX_LENGTH = 240;

const TAGGED = /^\s*<span class="dr-new-tag">[\s\S]*?<\/span>\s*<strong>([\s\S]*?)<\/strong>([\s\S]*)$/;
const cut = (html) => decode(html).slice(0, MAX_LENGTH);

/** An item of the list: its text, or { name, text } when it has the tag "New". */
function itemOf(html) {
  const tagged = TAGGED.exec(html);
  return tagged ? { name: cut(tagged[1]), text: cut(tagged[2]) } : cut(html);
}

/** `{ title, items }` of the first block of the page, or null when there is none. An item is its text or, with the tag "New", { name, text }. */
export function latestNews(html) {
  const block = /<h2>([\s\S]*?)<\/h2>\s*<ul>([\s\S]*?)<\/ul>/.exec(String(html || ''));
  if (!block) return null;
  const title = decode(block[1]).slice(0, MAX_LENGTH);
  const items = [...block[2].matchAll(/<li>([\s\S]*?)<\/li>/g)].map((m) => itemOf(m[1])).filter(Boolean).slice(0, MAX_ITEMS);
  return title && items.length ? { title, items } : null;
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

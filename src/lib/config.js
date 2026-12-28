// Extension-wide configuration.
export const PROJECT_NAME = 'Daily Recs';

/**
 * Page of this extension in the Chrome Web Store. `tab` is "support" (questions, bugs, ideas), "reviews" or omitted.
 * The store accepts the extension id alone and redirects to the full address, and an extension installed from the
 * store has the store's id as `chrome.runtime.id`, so nothing needs to be configured. (Unpacked copies get a 404.)
 */
const storeUrl = (extensionId, tab = '') => `https://chromewebstore.google.com/detail/${extensionId}${tab ? `/${tab}` : ''}`;

const BUG_FORM_URL = 'https://docs.google.com/forms/d/e/1FAIpQLScHZ8KaCRS7tWZKhFJgsBWV_M5PV1aIHKRD__HASU1awwfOgw/viewform';
const BUG_FORM_VERSION = 'entry.2130037802';   // the "Version and browser" question of the form

/** "Report a bug": a form that needs no account, with the version and browser already filled in (nothing personal). */
export function reportBugUrl(version, userAgent = '') {
  const params = new URLSearchParams({ usp: 'pp_url', [BUG_FORM_VERSION]: [`Daily Recs v${version}`, userAgent].filter(Boolean).join(' · ') });
  return `${BUG_FORM_URL}?${params}`;
}

export const supportUrl = (extensionId) => storeUrl(extensionId, 'support');

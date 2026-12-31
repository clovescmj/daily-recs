# Daily Recs for Bandcamp

New music on Bandcamp every day, picked for your taste, from artists who aren't in your collection yet.

A Chrome extension that adds a **daily recs** tab to your Bandcamp profile: a new list of albums each day, starting from what you own and what you've saved, and never showing what you already have. You can also search by genre, or start from an artist or a label.

## Install
From the [Chrome Web Store](https://chromewebstore.google.com/detail/fefclbgoafhlnelkmbhcjbafoimgnako), or by hand from a file. Step by step, for someone who is not a developer: [INSTALL.md](INSTALL.md). By hand, in short:

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder (or the folder you extracted a [release](https://github.com/clovescmj/daily-recs/releases/latest) zip into).
3. Sign in to bandcamp.com as usual (the extension uses your existing session and never sees your password).
4. Open your profile: a **daily recs** tab appears next to collection / wishlist / followers. The toolbar icon takes you there (and asks you to sign in first if needed).

## How it works
- Starts from what you own and what you've saved on Bandcamp, and follows what the fans of those albums also own.
- When everything those albums point at has been heard, it looks one step further (what the albums close to your taste recommend). Only a list still under 20 albums gets albums of Bandcamp's discover page, in the genres of your collection, up to 20: best sellers whose own page passes the same genre rule.
- Shows only what's new to you: nothing you own, nothing repeated (an album you played or skipped does not come back, nor does it enter another list that day; one that was only shown may complete another list, after the new ones). An album only gets in if at least two of its genres, or half of them, are yours, the genres take turns (the ones most of your albums carry lead, by the square root of their size, without crowding out the rest), and albums of the same genre are not played one after the other. A list can be shorter than 50 when few albums fit.
- The **heart** adds the song of a card to your Bandcamp wishlist and to Liked Songs, the **+** saves it to Liked Songs only (kept in your browser, with a backup and a CSV export), and the **⊘** hides an album at once: that album, its artist and the albums Bandcamp pairs with it stop coming.
- **Best matches:** the albums that the most fans of your albums also own.
- **Surprise me:** albums from deeper in the same ranking, further from what you own but still in your genres.
- **Artists & labels:** albums by artists related to the one you choose. It starts from the "you may also like" of the artist's own albums and goes on from the albums that get in, which must be linked and also share precise genres with the artist: your collection does not count, except to leave out the artists you already have. The next day the search goes on from where it stopped (the last ten artists are remembered). The menu of the button keeps the artists you chose today, one click away. When the links end, it reads the other albums of the related artists, closest first, to find new ones; at the very end come the albums that almost got in: linked, and with a precise genre in common. When nothing is left, the list says so. A label works too: one album of each of its artists, over the whole catalog, taking turns with related music from outside it.
- **Tags:** albums in the genres you choose; type any tag. It starts from your own albums with the tag and from the albums of the tag on Bandcamp's discover page, and goes on from what all of them point at. An album gets in when it is really of the genre, not when it only carries the tag among many others; your taste puts the closest ones first and leaves nothing out. When the links end, it goes on with the next pages of the discover page. When nothing is left, the list says so.
- **Sort any list** by relevance or by release date. The row over the cards also says how many songs were found so far.
- Every list is of its day: it stays the same until midnight, with what you played marked and play going on from where you stopped, and the next day there is a new one, without what you played.
- A player bar in Bandcamp's style (queue, Liked Songs, media keys). Each card is one song: the player plays it and then the next card, in the order of the page; a song played from Liked Songs goes on with the Liked Songs. 50 more albums are asked for in the background when a list loads and again when 20 or fewer are left (up to 300 in a list).
- A tab left open past midnight shows a notice at the bottom to get the new day's list; a small dot on the toolbar icon says that a version with news was installed.

## Project layout
```
manifest.json            MV3 manifest (kept at the root: load this folder unpacked)
icons/                   extension icons: app-*.png (extensions page, favicon, store) and the toolbar pair
                         icon-*.png (dark symbol) / dark/icon-*.png (white symbol, for dark toolbars)
design/                  sources of the symbol (SVG); the icons and store images are generated from these. system.html: the design system, to open in a browser
store/                   Chrome Web Store: LISTING.md (texts to paste) and images/ (icon, promo tile, banner)
src/
  lib/                   pure logic, no Chrome APIs except where noted
    bandcamp.js          Bandcamp requests and HTML parsing (retry, rate limits, pagination)
    ranking.js           scoring, which albums get in (genre fit, genres taking turns and spread out), surprise mode
    recommender.js       refresh / feedback use cases (store + fetch injected)
    related.js, artist-list.js  the Artist list: which albums are related and in what order, and the reading of their pages
    taste-sync.js        hidden albums + source scores <-> chrome.storage.sync (chunked, last-write-wins)
    taste-profile.js     genres of the user's albums and which ones are offered (genres.js: known genres, places.js: places that are never genres)
    list-places.js       where playback is in each list, and what played from it
    queue-rows.js        which rows the queue shows (the cards after the one that plays, or the Liked Songs after the song that plays)
    liked.js, liked-csv.js   the Liked Songs list, and its CSV export
    backup.js            the backup file: what goes in it, and how it is added to what is already there
    decisions.js         the local record of what was hidden, wishlisted or liked (to tune the lists)
    pending.js, versions.js  a list that was asked for; major updates (the dot on the icon)
    state.js, messages.js, storage-keys.js, config.js
  background/            service worker (registers every listener synchronously at top level)
    service-worker.js    entry point
    jobs.js, messages.js, storage.js, navigation.js, menu.js, wishlist-in-page.js
  content/               tab injected into the user's own Bandcamp profile
  player/                Bandcamp-style player bar (classic script + CSS)
  styles/                design tokens (tokens.css) and shared components (components.css), used by the page, the player bar and the tab; page.css is the base of our own pages
  pages/
    recs/                the recommendations page (ES modules, one concern per file; main.js wires them)
    about/               About page and the "What's new" page (one short note per release: keep it up to date when you ship)
    shared/
  assets/                the logo of the About page (the player icons are inline SVG)
test/                    node:test suites with an offline fake Bandcamp
INSTALL.md               how to install from a release zip, for someone who is not a developer
CHANGELOG.md, PRIVACY.md  history by version, and the privacy policy the store links to
```

## Development
```bash
npm test          # offline tests (Node 20+), no network, no browser
npm run check     # syntax check of every source file
npm run package   # zip for the Chrome Web Store (excludes tests and dev files)
```
After changing `manifest.json`, reload the extension in `chrome://extensions`.

## Design notes
- **Service worker:** listeners are registered synchronously at top level; long work is queued and never relies on in-memory state. Run progress lives in `chrome.storage.session`, so a worker killed mid-run can't leave the page "loading" forever.
- **Messages:** every message is parsed strictly and the sender is checked: only the content script (on bandcamp.com) may ask for a wishlist change; everything else must come from the extension's own pages.
- **Storage:** big state in `storage.local` (written twice per run); the Liked Songs under their own key, `likedSongs`, written by the page at once and never by a run (see `src/lib/liked.js`); the record of decisions under `decisions` (up to 1000 entries); hidden albums and source scores in `storage.sync`, chunked to stay inside the quota.
- **The radio:** the player asks the service worker for 50 more albums at a time (`extend-list` with a count), which reads more of the leftovers' genres and applies the same rules as the list. See `maintainRadio` in `src/pages/recs/player.js`.
- **Privacy:** see [PRIVACY.md](PRIVACY.md).

# Chrome Web Store listing

Paste these into the developer dashboard. Not shipped inside the extension package.

## Store listing tab

**Name:** Daily Recs for Bandcamp

**Summary (max 132 characters):**
New music on Bandcamp every day, picked for your taste, from artists who aren't in your collection yet.

**Category:** Entertainment (or the closest music option available)

**Language:** English

**Description:**

> New music on Bandcamp every day, from artists who aren't in your collection yet.
>
> Daily Recs adds a "daily recs" tab to your Bandcamp profile, with new songs picked for your taste. You can also start from any artist, label or genre you like.
>
> PICK WHERE TO START
> • Best matches: the closest to what you own.
> • Surprise me: less obvious, still in your genres.
> • Artists & labels: music related to any artist or label you choose.
> • Tags: music in the genres you choose.
> • Sort any list by relevance or release date.
>
> PRESS PLAY AND LISTEN
> • One song from each album, and more music loads as you go.
> • Like a song? Add it to your Bandcamp wishlist or to your Liked Songs.
> • Not your thing? Hide it, and you'll see less like it.
> • A player in Bandcamp's style, with a queue and media keys.
>
> KEEP WHAT YOU FIND
> • Back up everything to a file and use it in another browser.
> • Export your Liked Songs as a spreadsheet (CSV).
>
> PRIVATE
> • It runs in your browser and only talks to Bandcamp. No ads, no analytics, no new account.
> • It never sees your password.
> • The albums you hide can sync between your computers through your Google account.
>
> You need to be signed in to Bandcamp. This is an independent project, not made, endorsed or supported by Bandcamp.

**Support URL:** https://docs.google.com/forms/d/e/1FAIpQLScHZ8KaCRS7tWZKhFJgsBWV_M5PV1aIHKRD__HASU1awwfOgw/viewform  (or leave the store's own Support tab on)
**Homepage URL:** https://github.com/clovescmj/daily-recs

## Graphics (you need to make these with the extension running)
- Icon 128×128: already in the package (`icons/icon-128.png`).
- Screenshots, 1280×800 (at least 1, up to 5). Done, in this order. Each one has the logo and a headline on the dark background; the first shows the page in a browser frame, the others show the feature alone. Made from a real profile (`store/images/source-profile-1280x800.png`) by `node tools/store-shots/build.mjs` (local, not in git):
  1. `store/images/screenshot-1-daily-1280x800.png`: the recommendations list ("New music every day, for your taste"). The bar of the lists and the row with the count and the sort are drawn over the capture, which is of an older version.
  2. `store/images/screenshot-2-modes-1280x800.png`: Best matches, Surprise me, Artists & labels and Tags ("Start where you want").
  3. `store/images/screenshot-3-liked-1280x800.png`: Liked Songs and its Backup & export link ("Keep the songs you love").
  4. `store/images/screenshot-4-queue-1280x800.png`: the queue ("Always know what's next").
  5. `store/images/screenshot-5-wishlist-1280x800.png`: the heart adds to the Bandcamp wishlist ("Straight to your wishlist").
- Small promo tile 440×280 (required) and marquee 1400×560: already in `store/images/`.

## Privacy practices tab

**Single purpose:**
Show a daily list of new music recommendations (one song per album) on the user's own Bandcamp profile, based on their collection and wishlist, or on a genre, an artist or a label they choose.

**Permission justifications**
- `storage`: keeps the library snapshot, the recommendations and the user's taste on this computer, and syncs the albums the user hides (with a score per source of recommendations) through the user's Google account.
- `alarms`: about every 30 minutes, reads up to 20 pages of the user's own albums in the background, until all of them were read, only to learn their genre tags (it pauses when Bandcamp asks to slow down), and schedules a retry after such a request. A few times a day it also asks the browser whether a new version of the extension is ready, so the page can offer to update.
- `offscreen`: opens a hidden page that only checks whether the browser is in dark or light mode, so the toolbar icon can use the symbol that is visible on the user's toolbar (the service worker cannot check this itself). It reads and sends no other data.
- `contextMenus`: adds the right-click menu on the toolbar icon (Open Daily Recs, Feedback, Report a bug, What's new, About).
- `scripting`: when the user clicks the heart, runs Bandcamp's own "add to wishlist" function in the user's Bandcamp tab, so the wishlist changes exactly as if they had clicked Bandcamp's button.
- Host access `https://*.bandcamp.com/*`: reads the user's collection and wishlist, and the "you may also like" section, tags and songs of album pages (these live on artists' subdomains). When the user searches for an artist or a label, it also asks Bandcamp's search and reads the pages of that artist or label, of related albums and of the artists who made them. For a list of tags, it also asks Bandcamp's discover page for albums with those tags, and reads the pages of the albums it finds. Nothing else is accessed. The audio and covers it plays come from Bandcamp's own media servers (`bcbits.com`), loaded by the page as any image or audio; no access is needed for that.
- Content script on `https://bandcamp.com/*`: adds the "daily recs" tab and the player bar to the user's own profile page. It is not loaded on the sign-in, account settings, cart and checkout, or purchases pages.

**Remote code:** No, I am not using remote code.

**Data usage (check what applies, and be accurate)**
- The extension reads website content (the user's Bandcamp library and album pages) and stores the albums the user hides and wishlists from the extension, the user's Liked Songs, what played today, a short record of what the user hid, wishlisted or liked, and counts (songs played, heard to the end, added to Liked Songs, albums hidden, also by list and by genre) for the About page. All of it stays on the device or in the user's own Chrome sync; none is sent to the developer or to any third party.
- Certify: the data is not sold to third parties, not used for purposes unrelated to the single purpose, and not used for creditworthiness or lending.

**Privacy policy URL:** https://github.com/clovescmj/daily-recs/blob/main/PRIVACY.md

## Before submitting
- [x] The code is on GitHub (so the privacy policy URL exists).
- [x] The 5 screenshots and the promo tiles are in `store/images/` (replace the old screenshots in the dashboard with these 5).
- [ ] For 1.8.3: paste again the description, and replace screenshots 1 and 2. The summary, the privacy texts and the other images are the ones of 1.8.2.
- [x] For 1.8.2: paste again the description, the single purpose and the justification of the host access, and replace screenshot 2. The summary and the other images are the ones of 1.8.0.
- [ ] Upload `dist/daily-recs-<version>.zip` (run `npm run package`; the version is the one in `manifest.json`).
- [ ] Choose visibility: Public, or Unlisted (only people with the link).
- [ ] Re-read the Bandcamp terms about automated access.

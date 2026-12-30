# Privacy policy: Daily Recs for Bandcamp

Last updated: December 2026

Daily Recs for Bandcamp is an independent extension. It is not made, endorsed or supported by Bandcamp.

## What it does with your data
- It uses the Bandcamp session you are already signed in with to read **your collection and wishlist** and the "you may also like" section and genre tags of album pages on `bandcamp.com`. It never sees or stores your password.
- It stores, **on your computer** (`chrome.storage.local`): a snapshot of your library (titles, artists and links), the recommendations it found, and a profile of the genre tags of your albums.
- It stores your **Liked Songs** (the songs you save with the + button: the song and album titles and the album link) on your computer too, in `chrome.storage.local`. They are never synced or sent anywhere.
- It keeps, **on your computer** (`chrome.storage.local`), a short record of what you did with the albums of the lists (hid, added to the wishlist, liked a song), with how close each album was to your taste. It is used to tune the lists. It also keeps which albums you played or skipped, so they are not shown again. None of it is ever sent anywhere.
- It keeps, **on your computer** (`chrome.storage.local`), what played today (the songs, their names and the position of the song that was playing), so the player can show it again after a reload. It only counts for the day it was kept, and it is replaced by the next day's. The last **Artist** lists (up to ten) are kept for longer, with the name, the Bandcamp address, the address of the photo, the place and the genre of the artist you chose, so the next list of the same artist goes on from there; they go when ten others take their place or when you clear the saved data.
- It keeps, **on your computer** (`chrome.storage.local`), four counts for the About page: songs played for at least 10 seconds, songs heard to the end, songs added to Liked Songs and albums hidden (the songs played and liked also by list and by genre), with the date counting started. Only numbers, no titles. They are never sent anywhere.
- It stores the **albums you hide**, and a score for each source of recommendations, in `chrome.storage.sync`, which Chrome syncs through your own Google account, so they follow you to your other computers (only ids and codes, no titles or links). This is controlled by your Chrome sync settings. Your Liked Songs stay on your computer, and so does a record of the albums you added to your wishlist from the extension. The wishlist itself is in your Bandcamp account.
- To play music it loads the audio and the cover images straight from Bandcamp's own servers (`bandcamp.com` and `bcbits.com`, the network Bandcamp uses for its media), the same way Bandcamp's own pages do. The "song while waiting" is a random song of your own collection, read from the page of one of your albums, and only starts when you press play.
- While the browser is open, it reads pages of your own albums in the background (up to 20 about every half hour, until all of them were read) only to learn their genre tags, using your Bandcamp session like any visit. It pauses by itself when Bandcamp asks to slow down.
- While you listen, it reads more album pages from Bandcamp to add albums to the list (up to 50 at a time, and up to 300 albums in a list), at a slow pace and with your Bandcamp session, like any visit. It pauses by itself when Bandcamp asks to slow down.
- When a **Tags** list has few albums from your collection, it asks Bandcamp's public discover page (`bandcamp.com`) for albums with the genre tag(s) you picked, to show them in a section of their own. It does the same for a **Best matches** or **Surprise me** list with fewer than 20 albums, with genres of your collection, and then opens the pages of the albums it found, to check their genres. Only the genre names go in the request to the discover page, with your Bandcamp session like any visit. The albums it finds are kept on your computer as long as the list they are in.
- When you search for an **artist**, what you type goes to Bandcamp's own search (`bandcamp.com`), without your Bandcamp session, and the photos of the artists it finds are loaded from Bandcamp's servers. What you type is not kept. For the artist you choose, it reads their Bandcamp page and the pages of their albums and of related albums, asks the same search for other albums with that artist's name, and asks the discover page for albums with their genres. Those pages are read with your Bandcamp session, like any visit.
- It keeps, **on your computer** (`chrome.storage.local`), a small counter for the one-time request for a review in the Chrome Web Store: the days you opened the page, when you first used it, and whether the request was shown or answered. It is never sent anywhere. The request is a notice with a link, shown after a few days of use; the link opens the store only when you click it.
- It adds or removes a song (or an album, when its song is not known) from your Bandcamp wishlist **only when you click** the heart. Hiding an album never changes your Bandcamp account.
- **Export songs as CSV** (under "Backup & export" in the Liked Songs list) saves a CSV file on your computer, through the browser's own download. Nothing is uploaded.
- **Export backup** (in the same window, and on the About page) saves a file on your computer with your Liked Songs, the albums you played, skipped, hid or added to the wishlist, the genres read from your collection and the counts of the About page, so you can take them to another browser with **Import backup**. The file is not encrypted, and nothing is uploaded.
- You can remove everything it saved from **About → Clear saved data** (the data in your Google account too), or by uninstalling the extension.

## What it does not do
- It does not send your data to the developer or to any server other than Bandcamp's (`bandcamp.com` and its media servers).
- It does not use analytics, advertising or trackers.
- It does not sell or share data with anyone.
- It does not load or run remote code.
- It does not run on Bandcamp's sign-in, account settings, cart and checkout, or purchases pages, nor on artist subdomains (`artist.bandcamp.com`), where it only fetches album pages, and the page of an artist you chose, in the background.

## Links
The "Feedback" and "Report a bug" links open the Chrome Web Store and a Google Forms page in a new tab, only when you click them. The bug form comes with the extension version and your browser's name filled in, which you can edit or delete. Nothing is sent until you submit it. What you write there goes to the developer, through Google, and is used only to look into the problem; your email is optional, for a reply.

## Contact
Use the [bug form](https://docs.google.com/forms/d/e/1FAIpQLScHZ8KaCRS7tWZKhFJgsBWV_M5PV1aIHKRD__HASU1awwfOgw/viewform) (no account needed), or open an issue at https://github.com/clovescmj/daily-recs/issues

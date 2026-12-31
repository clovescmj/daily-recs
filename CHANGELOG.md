# Changelog

Versions follow the improvements, one step at a time (`MAJOR.MINOR.PATCH`): a new capability raises the minor number, a fix or
a small adjustment raises the patch number.

## 1.8.3
- A row under the header, over the cards, says how many songs the list has so far, and sorts it: "Relevance" (as before) or "Newest", by the release date of the album. It works on every list, and the choice is kept.
- While more albums are being found, that line says so next to the count ("Finding more…").
- In "Newest", an album that comes while you listen goes to the place of its date. One that comes above the song that plays is next, and then the list goes on from where it was. What you are looking at stays in place on the screen.
- The cards fade out and back in, in their new places, when another order is picked.
- When the order changes, the song that plays goes on, and after it comes the top of the list in its new order, without what already played.
- The loading banner becomes that row when the list is ready, instead of closing: its bar gets thin and grey until it is the line under the row, and a music note takes the place of the spinner.
- When more albums come, only the new cards are drawn: the ones on the page stay as they are.
- Fixed: labels with few albums were taken for artists, so their list was short and had none of the label's own albums. In big labels, the newest albums were left out.
- Fixed: the list of a label could open with albums of the label alone, when the closest artists from outside were ones you already have or heard. Now it goes on looking until there are others, and they take turns from the top of the list.
- Fixed: in a list of two or more tags, albums you already have or heard took the turns of their tag, so the tag you know less filled the top of the list.
- When Bandcamp asks to slow down after a part of the albums came, the end of the list says that more are on their way, and the search goes on by itself in a few minutes. Before, it just stopped.
- The icons of the cards, the list buttons, the player bar and the queue sit on whole pixels, so they are sharper on screens that are not high density.
- The search of the Artist list shows up to 20 artists and labels, in a list that scrolls, instead of 6. It also finds the pages that Bandcamp's own search leaves out, by the name in their address (the "name" of name.bandcamp.com).
- The Artist button is now called "Artists & labels", until you choose one.

## 1.8.2
- The Artist button finds labels too, marked "Label" in the search. The list has one album of each artist of the label, from its whole catalog, taking turns with related music from outside it. A label with the account of an artist is recognised by its page.
- Tags lists were made again, and they go much further. They start from your albums with the tag and from Bandcamp Discover at the same time, and follow what all of those albums point at, in one list: the section "From Bandcamp Discover" and its button are gone. An album still has to be really of the genre, and the ones that only touch it no longer complete a short list. Your taste orders the list and leaves nothing out. It keeps growing while you listen, up to 300 albums a day, and says so when there is nothing left.
- Lists of artists and labels have one title, "Music related to…", and the texts for loading, the end and nothing found say the same.
- Artist lists: an album that shares a single style with the artist, and is mostly of others, no longer gets in through links alone. Very popular albums used to show up in lists they had little to do with.
- The button "Play a song while waiting" of the first load is gone.
- When Bandcamp asks to slow down while a list looks for more albums, the line under the list says so and it tries again by itself in 5 minutes. It used to stop without a word, and to try again only when another song played.
- Fixed: when you went to another list while the one before was still looking for more albums, the new one stayed at the few it opened with, without a word, until a song played. Now it looks for more as soon as the other one ends.
- The top bar no longer moves 1px down on Artist and Tags lists.
- "50 more albums added", under the list, waits until you get to the end of the list and then stays for 4 seconds. It used to go away even when it was not on screen. It also shows when the answer to the request gets lost after albums came.

## 1.8.1
- The Artist and Tags buttons keep what you chose during the day. From another list, a click goes back to that artist or those tags, ready or still being made; on the list itself, the click opens the menu to choose others.
- The button of a list shows what the list is doing: a spinner, with the name blinking, while it is being made (also when you went to another one), and a small wave while it plays, still when the song is paused. The loading banner has the same spinner.
- Looking at another list no longer changes what plays next: the music goes on in the list where you pressed play, until you press play in another one. The top of the queue says which list it is from.
- The tooltips were reviewed: shorter, and they say what the click does now (Play or Pause, Mute or Unmute, Open or Close queue). The play button next to the title has one too while its list is being made.
- The windows (What's new, Backup & export, Clear all saved data) share the same head, body and foot. On a short screen only the middle scrolls: the title, the X and the buttons at the end stay in sight.
- An Artist list keeps looking: when the links of its albums end, it reads the other albums of the related artists to find new ones, and at the very end come the albums that almost got in. Everything is on one list, of related artists only, so the section "More in this style" is gone. When nothing is left, the list says so.
- When Bandcamp asks to slow down, a song that does not load is asked for again by itself, and play asks at once. A notice says so, in place of an error code in the player bar. Next skips a song that does not load (it used to come back to it).
- Tags menu: the tags you ticked are at the top when it opens again, also when you closed it without searching, and stay in sight while you type another one.
- The notice of a new version comes in when the page has finished loading and the tab is in front, so it is not missed among everything else that appears.

## 1.8.0
- New list: **Artist**. Search for any artist on Bandcamp (with photo, city and genre, so you pick the right one) and get "Artists related to {artist}": albums linked to theirs, and to each other, that also share their genres, one for each artist. It does not depend on your collection. Like the other lists it is new every day, without what you already played: the search goes on from where it stopped the day before (the last ten artists are remembered). It grows while you listen. When there are few related albums, or the list ends, a second section, "More in this style", brings albums of Bandcamp's discover page with the artist's styles.
- Tags lists stay closer to the genre: albums that only carry the tag among many of other genres are left out, and come in, at the end, only while the list has fewer than 20. The ones most tied to the genre come first.
- The menu of the Artist button shows "Today's artists" while the field is empty: the artists whose list you already made today, but not the one on the page. A click opens the list at once.
- A text field with the focus has a single blue border.
- Picking another list goes to it at once: its title, and placeholders until its albums come. What was playing goes on, and the next song comes from the new list once it is there. Before, the old list stayed on the page until then, and the buttons were off: now you can go back, or to another list, at any time, and the one that was being made is finished in the background.
- What is being loaded is a low banner over the albums, one line that opens and closes smoothly (it was a box twice as tall).
- The play button next to the title plays the list on the page. It used to pause or go on with the song in the bar, even one of another list. While the list is being made the button is off.
- Each list goes on from where it stopped when you come back to it during the day, also after a reload.
- A Tags list waits when Bandcamp asks to slow down, instead of coming out shorter.
- The four list buttons are one group, in the order Best matches, Surprise me, Artist, Tags. The title says which list is on the page, with the artist or the tags in bold, under a small "Today's recommendations". The descriptions of the lists (on the opening screen and when you point at a button) and of the extension were rewritten, and About and What's new are shorter and simpler. What's new has what is new as the title of each version, one sentence, and the rest under "Improvements"; its window has a button that opens the search for an artist.
- While the menu of Artist or Tags is open, its button is the dark one, as on the opening screen.
- The "Recommendations queue" is now called "Queue".
- The play buttons of the cards, of the list and of the player change when you point at them.
- The buttons at the top of a list are centred in the bar, and no button is underlined.
- The albums that already played (ten seconds or more, or a shorter song to its end) have a softer cover with "Played" in its top left corner, in every list and also after a reload. The cover comes back when you point at it.
- A song skipped before two seconds now keeps out the artist too, not only the album: it is the clearest "no" of all, and it counted for less than listening. Albums skipped before this version keep out only themselves.
- Fixed: owning, playing or hiding an album of a label kept out everything else on the label's page. Now it keeps out the artist of that album only. Albums played or hidden before this version still keep out the whole page.
- Fixed: compilations ("Various Artists") were dropped from every list. They are now recommended like any other album, and one that you play or hide keeps out only itself.
- The buttons, boxes, windows, icons and links look the same on every screen. Text links are a darker blue, easier to read, and everything that can be pressed shows the same ring when you reach it with the keyboard.
- Fixed: in the queue and in Liked Songs, Enter on a cover worked twice (the song paused and played again), and the player bar lost the keyboard focus each time a song started or stopped. Escape now closes the two panels.
- Fixed: Escape on the page moved the focus to the Tags button even with its menu closed.
- Fixed: with "reduce motion" on, the Liked Songs icon and the cover of an added song still moved.
- Fixed: when Bandcamp asked to slow down while Surprise me was being made, the automatic retry made Best matches instead.
- When Bandcamp asks to slow down while Best matches or Surprise me is being made, the list now waits and is tried again by itself (after 5, 10 and 15 minutes) instead of coming out shorter. The last try makes the list with what it could read.
- Fixed: a request to Bandcamp that never answered held everything behind it, hearts and hidden albums too. Each one now has 20 seconds, and is then tried again.
- Fixed: Chrome could stop a long search for more albums half way.
- Fixed: choosing another album while an expired song was being loaded again could mix up the two.
- Fixed: a cover that does not load is an empty box, not a broken image, a very long word no longer runs out of its card, and a long song name no longer touches the time in the player bar.
- The icons are easier to hit: the area to click on is larger, the icons look the same.

## 1.7.2
- The Reload and Update buttons of the update notices bring the song back at the exact point of the click, and playing if it was. Before, it came back paused, where it was when the extension was updated. If the browser does not let the page play by itself, it waits at that point.
- Fixed: updating or reloading the extension with the Bandcamp page open could leave "message channel closed" errors in Chrome's list of errors. Requests cut off by the update are now handled.
- The texts (What's new, this file, the store images) no longer use genres or numbers of one collection as examples.
- The links of About and What's new are a darker blue, easier to read, and the tag search field has the same focus ring as the other controls.

## 1.7.1
- "Report a bug" opens a form instead of GitHub, so no account is needed. The version and the browser come filled in.
- Fixed: when a song ended while a Tags list was still being made, the player started the list that happened to be open on the page. It now goes on with the list that was playing, also in the queue, until the new one is ready. The same when a tag brings no albums, and when you hide the song that plays while another list is open.
- Fixed: the name of a tag was the shortest spelling found in your albums, so one album that writes a genre as a single word was enough to lose the hyphen or the space of all the others. Each known genre now has one name, also for what was already saved.
- Fixed: Bandcamp's discover page takes each spelling as another tag, and when the name was the joined one, the spelling with more albums was never asked for. Now every spelling of a known genre is: usually one more request for a genre of two words, none for a genre of one.

## 1.7.0
- "Export liked songs", at the bottom of the Liked Songs list, is now "Backup & export": a window to export a backup, import one, or save the songs as a CSV file, as before. It says how each one went. The link is there with an empty list too, since a new browser is where you import.
- New on the About page, under "Your data": Export backup and Import backup. The file has your Liked Songs, the albums you played, skipped or hid, the genres read from your collection and the numbers of "Your listening". Importing only adds: what you already have stays as it is, and the same file can be imported again without counting anything twice.
- Clear saved data now asks in a window that says what will be removed, with a button to export a backup first.
- A song skipped before two seconds is a no: from the next day on its album is not shown again. Its artist may still come with another album. It counts only when you press next or choose another album in the lists, not when a song fails to play, and it does not change your taste. As before, two seconds or more keep out both the album and the artist.
- Fixed: the lists judged an album by its first four tags, but Bandcamp gives an artist's tags in alphabetical order, after one to three general genres. So genres at the start of the alphabet got in easily, and the ones at the end almost never did. Now where a tag is on the page does not matter. An album gets into Best matches and Surprise me when at least two of its genres are yours, or half of them. A subgenre of one of yours does not count against it. A Tags list takes any album that has the genre, the closest to your taste first. The genres still take turns: an album takes the turn of the rarest of your genres it has.
- Fixed: only the first eight tags of a page were kept, so the genres at the end of the alphabet could be lost. Now all of them are kept (up to 20), and the albums of your collection that may have lost some are read again in the background.
- Fixed: the background scan of your collection read a few albums every half hour but did not save what it learned (since 0.3.3). Your genres came only from the albums read while making lists. It now reads 20 albums each time (it was 8) and saves every 5, so a big collection is known sooner.
- Fixed: the Tags menu left out genres that are rarely among the first three tags of a page. A tag that is not a known genre must now be on at least 4 of your albums, and on 1% of them in a big collection.
- Fixed: a Tags list of a big genre always started from the same 60 of your albums. Now it starts from the ones not read yet, or read longest ago, so each day looks at another part of your collection.
- Fixed: a Tags list did not tell a close album from a distant one. Now, among the albums of the genre, the ones closest to your taste come first (how many of your albums recommend them, fans in common, what you hid or liked, the other genres they carry). With several tags, each one gets its turn: before, the one with more albums could leave the others out.
- Fixed: Surprise me took albums that have little to do with your collection. Besides the genre rule above, the better albums of the deeper part of the ranking have the better chance, and what your albums recommend comes before what was found one step beyond them.
- When a Best matches or Surprise me list is still under 20 albums, only best sellers come from Bandcamp's discover page, and the page of each one is read first: it must pass the same genre rule as the rest of the list. The discovery section of Tags does not change.
- Fixed: after switching lists while a song played, the next song could come from the middle of the new list (when the album that played was on both). Each list now has its own place: a new one starts from its top, and going back to the other one goes on from where it was. When playback moves to another list, a short notice says which one ("Now playing Surprise me"), with the icon of the list.
- An album you played or skipped today no longer shows up in another list made the same day, nor in the albums added to one (before, it only stayed out from the next day on). An album that was only shown in one list can come up in another, but the new ones always come first: it only completes the list. This is the same for Tags, Best matches and Surprise me, which until now never repeated Best matches.
- Fixed: a Tags list used the copy of your library made by the last Best matches or Surprise me, so it could show an album you had bought since. It now checks your library first, like the other lists (one request when nothing changed).
- Fixed: with more than 300 hidden albums, the one forgotten was not the oldest, and could be the one just hidden. In a Tags list that album then came back.
- Fixed: when Bandcamp asked to slow down while your library was read, the run stopped with an error, or asked you to sign in. It now waits and tries again by itself. When it happened in "Load more albums", the pages still to read were lost and the button could go away.
- Fixed: in a small collection the same albums were read twice in a run, and in any collection the radio could leave out albums not read that day before it looked one step further.
- Fixed: when you chose an album while another one was still loading, the first one could start playing over the one you chose.
- The step beyond your albums no longer starts from albums you hid (also the ones hidden from a Tags list), albums tied to them, or albums that came from sources you turned down. In Tags it can start from albums already heard, as in Best matches.
- Fixed: the covers of the cards were blurry. Bandcamp's pages give the recommendations a 120 px thumbnail, and it was stretched to the size of the card. The cards now show the 700 px cover, and the player bar, the queue and Liked Songs the 150 px one, also for the albums already saved.

## 1.6.8
- Fixed: Best matches got worse in 1.6.7. When the list came out short and the extension looked one step beyond your albums, the whole list was picked again and those albums could take the place of the ones your own collection recommends. Now what your albums recommend always comes first, and the step beyond only fills what is missing, at the end of the list.
- Fixed: the genres took turns over the whole ranking, so a small genre brought albums from the bottom of it. Now they take turns among the best-ranked albums (the top 150 for a list of 50), and the rest is used only when those are not enough. The turns by the square root of each genre stay as they were. Surprise me does not change.

## 1.6.7
- Fixed: Best matches and Surprise me came with only a few albums after a few weeks of listening. The albums that your collection's recommendations point at had nearly all been heard, and a heard album never comes back. Now, when a list or a radio batch comes out short, the extension looks one step beyond your albums: the "you may also like" of the albums close to your taste (the ones already heard too). A source that is not yours counts half as much as one of yours, and it goes no further than that step. The radio reads your albums not read today first, and takes this step once they are all read.
- Only when a list still has fewer than 20 albums, and only up to 20: albums of Bandcamp's discover page in the genres of your collection, the ones the list has least of first. Same rules as always: nothing you own, have heard or saw today in another list, one album per artist.
- The genres take turns in Best matches and Surprise me, and the ones most of your albums carry lead without crowding out the rest: a genre gets turns by the square root of how many of your albums carry it. A genre with 100 times the albums of another gets about 10 turns for each one of it, not 100. Before, a genre could take up to 1.5 times its share of your collection, and a genre on more than 40% of it had no limit at all. An album counts for its main genre (the first real genre among its first four tags). The second step and the discover page take your genres in turn.
- Two names of the same genre are one genre now: they count, and take turns, together.
- Fixed: the songs of an album whose Bandcamp address redirects to the label's own site (listen.label.com) did not load: the browser blocks that redirect. Bandcamp's embedded player is used for them, as for the albums on a label's domain.
- New on the About page, "Your listening": the taste match (the share of the songs you played from your lists that you liked) and four counts: songs played (at least 10 seconds), songs heard start to finish, songs liked (added to Liked Songs from your lists, one per click, even when a whole album goes in) and albums hidden. The taste match shows up after 20 songs played; before anything is counted, the section says so. The counts start with this version and stay on this computer. The songs played and liked are also counted by list and by genre (not shown yet): in a few weeks they will say which list and which genres you like most, so the lists can follow that. An album still leaves the next lists after 2 seconds of play, as before.
- The heart now adds the song to Liked Songs too, besides your Bandcamp wishlist (when the song of the card is known and not there yet). Taking the heart off leaves the song in Liked Songs: Bandcamp takes an album out of the wishlist when you buy it, and the song should stay.
- The texts say who picks the songs: "New music Daily Recs picks for you every day", "Picking 50 for you".

## 1.6.6
- Fixed: the radio brought fewer albums each time. The genres were checked only on the top of the ranking, which filled up with albums already turned down for their genres, so the new albums further down were never checked. Now only albums still to check are counted. The first Surprise me list of the day comes full more often too.
- The radio reads more of your albums before it gives up (up to six rounds), and always checks the genres of what it just read.
- The next batch is asked for when 20 albums are left to play (it was 10): a batch takes a few minutes.
- The albums of a batch show up round by round, as soon as they are found, instead of all at the end. The line under the list says how many came so far ("Finding more albums… 12 so far"), with a placeholder where they will come; then how many were added; and, when nothing more fits, "That's all for today".

## 1.6.5
- WebScrobbler now picks up what plays in Daily Recs. The sound lives in a frame of the extension, which WebScrobbler cannot see, so the bar now tells the page when a song starts, pauses and moves on (through a silent `<audio>` that does not play anything), marks itself as playing, and carries the album, the artist and the song where the Bandcamp connector looks for them. The bar looks the same.

## 1.6.4
- Fixed: Surprise me could come with only a few songs when the Best matches list of the day was already long (the radio makes it longer): the genres were checked mostly on albums that Surprise me cannot repeat. Now only albums that can still get into the list are counted, there and when more albums are loaded.
- Surprise me reaches more of the collection: a genre counts when at least 1% of your albums carry it (Best matches stays at 5%), so the smaller genres come in too. A genre of a single album still does not.

## 1.6.3
- Fixed: Best matches and Surprise me let in albums that had little to do with the collection (one tag in common was enough, even a word that is not a genre, or a genre found on a single album). Now one of the album's first four tags must be a genre that at least 5% of your albums carry (and never just one). A list can be shorter than before, or empty, instead of being filled with albums that are not close. A collection where no genre reaches that keeps the old rule. Lists by tags do not change.

## 1.6.2
- Fixed: the orange dot of the toolbar icon did not go away after opening the news, and a light toolbar did not get the dark icon (the icon files were asked for with a path Chrome could not load).

## 1.6.1
- The cover of the Liked Songs animation is bigger (72 px, it was 44) and comes in from above: it drops down, stops, and then goes to the icon (before, it rose a little). The timing is the same.
- The notices at the bottom of the page fit their text (they had a minimum width of 344 px). With an action or the X there is 24 px between the text and them; a notice with only text has 16 px on both sides.

## 1.6.0
- One set of design tokens (`--dr-*`) for everything: the shorter copies in `recs.css` (`--text`, `--muted`, `--bg`...) are gone, and colours, spacing (a 4 px scale: `--dr-space-*`), layers (`--dr-z-*`), the focus ring (`--dr-focus-outline`) and the width of the bar's panels (`--dr-panel-w`) are tokens. The notices use inverse tokens for a dark surface. The test `test/tokens.test.mjs` fails when a style writes one of them as a loose value. The spacing that was off the scale was rounded to it (6 to 4, 10 to 8, 14 to 12, 20 to 16, 28 to 24, 36 to 32; 7, 18, 22 and 26 to the nearest): pages, menus, the status box, the cards, the notices and the modal are a few pixels tighter (the player bar keeps Bandcamp's own spacing). The room at the bottom of a page for the bar is one token, 96 px (it was 92 on the profile). Small visible changes: the hover and pressed states of the notices are a little stronger (16% and 24% white), the focus ring of the notice action is white (it was light blue), and the covers of the queue darken with the same veil as the others.
- Typography is one scale now: sizes, weights and line heights come only from `tokens.css` (the `--bc-*` copies in `recs.css` are gone, and the numbers that were written in the styles became tokens: `--dr-line-normal`, `--dr-line-body`, `--dr-line-label`; `--dr-line-title` is now `--dr-line-m-tight`). A test (`test/tokens.test.mjs`) fails when a style writes one as a number. Two small visible changes: the text of About and What's new has a line height of 1.5 (it was 1.55), and the section titles use the bold weight (they were 600, which the font shows as bold).
- A request for a review in the Chrome Web Store: a notice at the bottom of the Bandcamp page, with a "Leave a review" button and an X. It only shows after 3 different days of use, at least 7 days after the first use, and right after a good moment (a song liked or wishlisted, or heard to the end). The button opens the reviews and the request never comes back; closed with the X, it may come back once, 30 days later. A small counter is kept on your computer for this (nothing is sent).
- After an update with news, a window shows what is new (the title and the items of the newest block of What's new), with an X at the top right and a "See all changes" button. It closes with the X, Escape or a click outside, and does not come back until there is a new block. It replaces the small line at the bottom.
- The list button is now called "Tags", and its menu starts with the field: "Add a tag to your search". Any tag you type can be added (also the broad ones like rock or electronic), and the albums found in your collection are listed under "My tags" below the field. When neither your albums nor Bandcamp have the tag, the page says "No albums found for ..." and asks to check the spelling.
- The sections of a genre list have headings with an icon each: "From your collection" (Bandcamp's collection icon) and "From Bandcamp Discover" (the compass of Material Symbols), and a line above the second one tells it apart from the first.
- In the menu of Tags, the tags you typed stay on top (they leave it when unticked); only the "My tags" block scrolls, with its separator in place. Each tag of your albums shows "Found in N of your albums" when you point at its row.
- A tag you type is asked for on Bandcamp's discover page the way Bandcamp spells it ("hip-hop", "drum-and-bass"), and also as the key without hyphens, as before. Before, only the key was asked for, and the joined spelling often has far fewer albums on Bandcamp. The text you typed travels with the request (up to 40 characters, only for the tags of the request) and is kept as the name of the tag, unless one of your albums already gave it. Tags with a sign, like r&b, rock'n'roll or c+c, are no longer dropped before the search.
- Tags: when your collection has fewer than 20 albums of a genre, the list gets a second section, "From Bandcamp Discover": up to 20 albums of that genre from Bandcamp's discover page (best sellers or the newest, picked at random), never what you own, one per artist. With several genres, each one is asked for.
- When your collection gives nothing new for the genre, the page says so ("Nothing new for ... from your collection") and shows the discovery section.
- The albums of that section work like the others (play, wishlist, Liked Songs, hide). Hiding one does not bring a new one in its place, and they never go into the other lists.
- The labels of all buttons are centred by their ink, not by their line box: the buttons (Find music, Start digging, Load more albums, the ones in the notices) have the height of every control (32 px, 40 px the large one), a line height of 1 and, for the large one, a label raised by 1 px (token `--dr-label-lift`). Measured on the rendered pixels, every label is within 0.4 px of the centre; "Start digging" was 2 px low.
- A "Load more albums" button ends the discovery section: it adds up to 20 more albums each time (first what was already read, then the next pages of Bandcamp's discover page), by the same rules. When there is nothing more, the button goes away.
- If Bandcamp's discover page does not answer, the section says so and your own list stays as it is.
- A short list of today that was built without the discovery section (by an older version, or when Bandcamp did not answer) gets it the next time you pick it, without changing its albums.
- A list with the discovery section plays what is loaded: the radio does not ask for more albums for it (and "Loading more albums…" does not show), since the list is short and the extra albums rarely came.
- The loading box shows as soon as you ask for a list (Tags, Best matches or Surprise me). Before, it only came when the background worker had started it, which could take a while if it was busy.

## 1.5.24
- Each click gets its own confirmation: the one on screen fades out and the new one comes in (also for the same kind: add then remove). Before, the text of the same one was changed in place.
- The cover of the Liked Songs animation starts to fade only when it is close to the icon.

## 1.5.23
- Adding a song to Liked Songs is slower and softer: the cover comes in, fades out on its way down and then the icon jumps.
- The confirmation followed each click in place (changed in 1.5.24).

## 1.5.22
- The confirmations (a song added or removed, a wishlist change) no longer have an Undo button: to undo, press the icon again.

## 1.5.21
- Only one notice is on screen at a time: the current one fades out before the next comes in (they overlapped when you added and removed a song quickly). A notice that asks for something (update, reload) comes back after a passing one.

## 1.5.20
- The "new list" tag shows once the list of the day is on screen (after Get new recs, too) and goes away when a song of that list plays.

## 1.5.19
- A page left open past midnight no longer gets the "new list" tag while it still shows the old list: the notice "A new day has started" says it, and the tag is for the tab when the list of the day was not picked yet.

## 1.5.18
- The tag of the daily recs tab says "new list" until you pick the list of the day (it was the number of albums not opened yet).
- The record of opened albums is gone (it only fed the number on the tab and on the icon).

## 1.5.17
- The tooltip and the menu of the toolbar icon no longer say "N new albums for today" (the lists are songs now, and nothing counts on the icon).
- The orange dot of the news also goes away when the news were already seen (it stayed on the icon in that case).

## 1.5.16
- The number of unopened albums is no longer drawn on the toolbar icon (the tooltip and the menu still say it).

## 1.5.15
- Only the albums you played (a song for a few seconds) are kept out of the next days' lists; albums that were shown and not played can come back.
- "A new day has started" is a notice at the bottom of the page with a Get new recs button, like the other notices (it was a banner in the page).

## 1.5.14
- After the Update or Reload button, the page comes back on the daily recs tab (it went back to the profile's first tab).

## 1.5.13
- The right-click menu of the icon shows About again: Chrome keeps only 6 items there, and the separator was taking the place of the last one.

## 1.5.4
- When the extension is updated or reloaded with the tab open, the page and the player bar stay as they are and a notice at the bottom right says "Daily Recs was updated. Reload this page to keep using it." with a Reload button (before: the list was replaced by a message and the music was stopped).

## 1.5.3
- About: "Every day you get a new list of songs." (the extra "the list of the day" is gone).

## 1.5.2
- About: "the list of the day" instead of a number of songs (the list grows while you listen, and can be shorter when few albums fit).

## 1.5.1
- About: the texts say "songs" where the cards are songs, say that lists can be switched at any time (not once a day), describe the genre rule and the radio in plain words, and say that Liked Songs stay in this browser.

## 1.5.0
- **A card is one song.** It shows the song (the one the artist highlights, or the first), the artist and the album ("People who own…" is gone). The heart adds that song to the Bandcamp wishlist (an item of type "t") and the + adds it to Liked Songs. A list made by an older version, with no song known, shows the album as before.
- **No Shuffle, no Full album.** The player plays the song of the card and then the next card, in the order of the page (that order already spreads the genres). The only other sequence is Liked Songs: a song played from there goes on with the Liked Songs, and when they run out the list goes on from where it was. The queue is the cards after the one that plays (up to 100 rows) and what played; the play plan, the window of songs of the queue and the two modes are gone.
- The heart of the bar is for the song that plays; taking it out takes out the song that was put in.
- The first line of the list buttons, the hover of the heart (Bandcamp's orange) and the texts (About, README, INSTALL, store listing) follow the cards.
- A small window at the bottom right, above the player, shows the last block of What's new (with a close button) when it is not the one the user closed. A notice with an Update button appears when a new version was downloaded and is waiting (the extension asks the browser for updates a few times a day); the button loads it and reloads the page.

## 1.4.6
- A line under the list says "Loading more albums…" while the next batch is being loaded in the background (the first one right after a list is drawn, and each one when 10 or fewer are left to play). It goes away when the albums arrive, or when nothing more fits.

## 1.4.5
- The heart asks Bandcamp for the wishlist change the way Bandcamp's own button does (the same request, through its own security-token machinery), with our own callbacks: the answer says if it worked, so the heart no longer opens Bandcamp's error dialog on the first click, and the next click does not have to wait for a failed attempt that was still counting down. If that request fails, Bandcamp's own function is tried once, as before.

## 1.4.4
- Texts aligned with the radio and the rules of the lists: About (up to 50 albums, more in the background, shorter lists when few fit), README (install from the store, how it works, layout), INSTALL (tips), privacy policy (the radio reads more album pages while you listen) and the three list buttons, which now say what each list contains instead of "perfect matches" and "go beyond".

## 1.4.3
- What's new: the 1.4 entry is about the rules for what gets into a list and the number of albums (the stricter genre rule, the limit per genre, 50 more albums in the background, the radio, shorter lists when few albums fit).

## 1.4.2
- The hide button (⊘) hides at once again and applies the rule as before (the album, its artist and the albums Bandcamp pairs with it stop coming): the list of reasons of 1.4.1 and the reasons of 1.4.0 are gone, with the messages and styles that went with them. The local record of what was hidden, wishlisted or liked stays (without a reason).

## 1.4.1
- The hide button (⊘) opens a list of reasons instead of hiding at once and showing chips afterwards: Wrong genre, Not my sound, Too obscure, Already know it, and Just hide it. It works on the cards, in the player bar and in the rows of the queue; taking an album back (when it is already hidden) is still one click. The reason goes with the hide in the local record of decisions.

## 1.4.0
- Shuffle is a radio: one song from each album, and an album does not come back the same day (before: rounds that came back to albums with songs left). More albums are asked for in the background: 50 as soon as a list is loaded, and 50 more when 10 or fewer are left to play, up to 300 in a day. At the end of what is loaded the next button asks for more albums, or says there are none.
- Skipping a song does not hide the album or teach the taste anything (as before; now it is a rule).
- Lists fit better: an album only gets in when its genres were read and it shares one with the taste (Best matches and Surprise me no longer fill a list with albums whose genres are unknown), no genre (the first tag of an album) takes more than a fifth of a list (a third when the list would be short), and albums of the same genre are not put next to each other.
- A local record of decisions (up to 1000: hid, wishlisted, liked a song) with how much evidence the album had (sources, fans in common, genres, fit) is kept on this computer, never sent anywhere. It is meant to tune the lists.
- About, What's new, privacy policy and store listing describe the radio, the rules of the lists and the record.

## 1.3.2
- The toolbar icon with news is larger: the symbol uses the whole width of the icon (it was about 80% of it), with the dot over its top right corner.
- The dot also goes away when the toolbar icon is clicked (before: only when "What's new" was opened, or after a week).
- Starting from "My tags" keeps "My tags" as the active list in the toggle even when the run ends without a list (an error, or no album of that genre) or the list arrives later; before, the toggle fell back to "Best matches".

## 1.3.1
- A tab left open past midnight: a banner says "A new day has started. Get today's recommendations." (with a smaller line saying that the current list will be replaced) and has a "Get new recs" button. Nothing changes on screen until it is clicked (the music and the list stay), and the click asks for today's list of the same kind the user was in (Best matches, Surprise me or the same genres). The banner is checked when the tab becomes visible or focused, and at midnight.
- Liked Songs: "Export liked songs" at the bottom of the list saves a CSV file (artist, song, album, album link, album ID, track number). The footer now says "Saved in this browser · not synced". The file is built in the extension's page and saved by the browser; text that a spreadsheet would run as a formula is kept as text.
- The dot of the toolbar icon follows the final design: a smaller symbol and an orange dot with a thick ring over its top right corner.
- INSTALL.md points to the Chrome Web Store; the manual install is the alternative.

## 1.3.0
- A small orange dot on the toolbar icon when a major update is installed (a new minor or major number: 1.2.x to 1.3.0, not 1.2.34 to 1.2.35). It goes away when "What's new" is opened (right-click menu of the icon, or the About page), or after a week. The tooltip of the icon says which version brought news.
- The right-click menu of the icon has a "What's new" item.
- What's new has a 1.3 entry that gathers the changes since 1.2 (About and privacy texts, Clear saved data, the pages where it does not load, the wishlist record, the new logo).

## 1.2.34
- About: the logo has a transparent background (it was white), so it sits on the page whatever its colour.

## 1.2.33
- New logo: the wordmark reads "for Bandcamp" in lower case. Updated in the About page, the app and toolbar icons (light and dark), the favicon and the store images (promo tile, marquee).

## 1.2.32
- The wishlist record follows the real wishlist: each time the library is read, an album that Bandcamp has in the wishlist counts as wishlisted (an add that Bandcamp took but did not confirm in time), and one that is no longer there does not.
- About, privacy policy and store listing say that the wishlist lives in the Bandcamp account and that the extension keeps only a record of what was added from here.

## 1.2.31
- About: the listening text no longer names a "Full album" option (the player has only the Shuffle button): it says what happens with Shuffle off and with Shuffle on.

## 1.2.30
- About: the Google account's sync status is in its own box under "Sync" (the count of hidden albums and the last update).
- About and What's new rewritten with concrete wording: what each list contains, what the three buttons do, what the extension reads, keeps and syncs.

## 1.2.29
- About: the goal line says that the wishlist and Liked Songs also shape the next lists, not only the albums you hide.
- Corrects the texts of 1.2.25 to 1.2.28: what syncs through the Google account is the albums you hide and a score per source; the wishlist hearts and Liked Songs stay on this computer.

## 1.2.28
- The texts about sync use the names of the interface: "albums in your wishlist" and "hidden albums" (the About page said "likes" and "dislikes"), in About, the store listing and the README.

## 1.2.27
- About: a "Clear saved data" button removes everything the extension keeps in the browser and in the Google account (the Bandcamp account is not touched).
- Covers and audio only load from Bandcamp's own hosts (bcbits.com, bandcamp.com); the song link on the bar and the profile address are only taken when they are https and Bandcamp's.
- Taste sync ignores entries of a shape the extension never writes (bad ids, votes or scores) and writes nothing to the cloud for an empty state.
- A character reference out of range in a page no longer makes the whole page unreadable.
- About: the privacy section says plainly what the extension reads, what it keeps and where (this computer, the Google account), and what it changes on Bandcamp.

## 1.2.26
- The extension no longer loads on Bandcamp's sign-in, account settings, cart and checkout, and purchases pages (it only ever acted on your own profile).
- Privacy policy and store listing describe the background scan of your albums' genre tags (a few pages about every half hour) and the pages where the extension does not run.

## 1.2.25
- About, privacy policy and store listing say what really syncs through the Google account (the albums you wishlist and hide, and a score per source) and that Liked Songs stay in this browser.
- What's new: the Shuffle line says the rule (one song per album, never the same twice), and a line about the page remembering the queue and the song after a reload.

## 1.2.24
- Shuffle queue: each row names the song, then the artist and the album, like the Full album queue (song · artist · album). Rows of albums whose songs are not read yet show the album
  until they are; the songs of the albums that come next load in the background.
- Queue: the song that plays shows a pause on its cover (a play when it is paused) instead of the bars of the equalizer.
- The rules of which rows the queue shows are now in `src/lib/queue-rows.js`, with tests; the behavior of Full album is unchanged.

## 1.2.23
- Keyboard: the close buttons of the queue and of Liked Songs answer Enter and Space, and the cover of each row is a button that can be focused (Tab) and plays the song with Enter or
  Space (the play shows on it, as it does under the pointer).
- The + of the queue has two explicit commands: one for the whole album (`saveAlbum`) and one for the song of a Shuffle row (`saveSong`); the page no longer decides by the play mode.

## 1.2.22
- Simpler code, same behaviour: the queue is built by two small functions (one for Full album, one for Shuffle) instead of one long one; the previous and next buttons and the headings
  of the queue use `if` chains instead of nested ternaries; the check of an `https` address is written once. The queue gives the same rows in the three situations that were compared
  before and after (Full album with nothing playing, Full album with a song and a history, Shuffle).

## 1.2.21
- Comments brought up to date after the changes of 1.1 and 1.2 (the play mode, the queue of songs, the icons, the tag of the tab), and a rule of the stylesheet that nothing used any more
  (`.dr-menu--up`, from the old Playback menu) removed. The size of the tag of the tab is read from its token (`--dr-font-xs`, 10px, the same value). No change in behaviour.

## 1.2.20
- The list buttons (My tags, Best matches, Surprise me) are in the middle between the line under the tabs and the line that ends the header: they were 10 px lower, 37 px from one line and
  17 px from the other.

## 1.2.19
- Queue and Liked Songs: tooltips on the rows. The row says "Play song" (the row that plays says "Pause", or "Play" when paused) and the song and the artist, which are one link to the
  album, say "View album".

## 1.2.18
- Queue: on the "Playing now" row, with the pointer on it, the bars of the equalizer give way to a pause while the song plays (a play when it is paused); the dark layer stays. A click on that
  row pauses or resumes the song.

## 1.2.17
- Queue and Liked Songs: the song and the artist of a row are **one** link to the album (it wrapped each line in its own link in 1.2.16): both lines are underlined together under the pointer.
- The play over the cover, under the pointer, shows now (in 1.2.16 its icon was empty). It is not applied to the "Playing now" row, which already has a dark layer with the bars.

## 1.2.16
- Queue and Liked Songs: with the pointer on a row, the cover gets a dark layer with a play on it. The song and the artist (or the album) of a row are a link to the album, in a new tab,
  underlined under the pointer; a click on it does not start the song. The button to open the album, added to Liked Songs in 1.2.14, is gone (the link took its place).

## 1.2.15
- Queue and Liked Songs: a grey line under the header, the same as the one over the foot, to set it apart from the list.

## 1.2.14
- Liked Songs: each row has a button, before the heart, that opens the album on Bandcamp in a new tab (Material's `open_in_new`). A click on it does not start the song.

## 1.2.13
- The sequence of the queue no longer changes after a reload: in Shuffle the order of the round and the song chosen for each album are kept with what played (they were drawn again at each
  reload), and what was waiting in the short delay before the history is written goes out when the page closes. (A first version of this lost the kept round at the start, because the
  queue asked for the order before the list was drawn and the round was emptied; now an empty list leaves the round alone.)

## 1.2.12
- What played today and the song that was playing (with its position) are kept in `chrome.storage.local` instead of `chrome.storage.session`: the session storage is emptied when the
  extension is reloaded or updated, so 1.2.6 and 1.2.8 lost them in that case. They still count only for the day they were kept. PRIVACY.md says it.

## 1.2.11
- Queue and Liked Songs: the count ("27 albums", "5 songs") is under the title, and the close X is a button that lights up under the pointer.

## 1.2.10
- Queue and Liked Songs: the headings ("Played", "Playing now", "Up next"), the title, the foot and the note at the end are on the same left edge as the covers (12 px; the headings were at 16 px).

## 1.2.9
- When the extension is reloaded or updated while a Bandcamp tab is open, the old page no longer fills the errors of the extension with "Extension context invalidated": the page stops the
  music and says "Daily Recs was updated. Reload this page to keep using it.", and the old script takes its player bar away. (A reload of the tab brings the new version.)

## 1.2.8
- After a reload of the page, the bar shows the song that was playing, paused at the point where it stopped (the song and its position are kept in `chrome.storage.session`, for today, every
  few seconds and at once on a pause). Chrome does not let a page start playing by itself, so you press play and it goes on from there. A song of the loading box is not kept.

## 1.2.7
- The heart of an album that is in your wishlist is Bandcamp's own orange (`#F99F32`, a lighter and more yellow orange than the `#E65225` it had), on the cards, in the queue and in the player bar.

## 1.2.6
- The history of what played today survives a reload of the page: "Played" in the queue keeps its songs, and Shuffle does not play them again. It is kept in `chrome.storage.session`
  (it goes when the browser closes, and it is for today only); the Liked Songs are not touched by this, they stay in `chrome.storage.local`.
- The tooltip of the toolbar icon and the first item of its menu say "27 new albums for today" ("1 new album for today"); 1.2.5 had "to listen to".

## 1.2.5
- The text of the toolbar icon (its tooltip and the first item of its right-click menu) says "27 new albums to listen to" (it said "27 new recommendations"; "1 new album to listen to" for
  one) and, when you opened them all, "You've opened all of today's albums". The tag of the tab keeps "27 NEW".

## 1.2.4
- The animation of the Liked Songs icon (the cover that flies into it) also plays for the **first** song you add. The bar never knew that the list was empty (an empty list was not sent, and
  the page that carries the messages kept only the last update, which has no list), so the first song arrived with nothing to compare it to. Now the first message carries the list, even
  empty, and the host keeps it until the bar has drawn it.

## 1.2.3
- The "new" tag of the tab goes after the name again (1.2.1 had moved it before the name, like Bandcamp's playlists tab). It keeps Bandcamp's colours, type, size and 19 px height.

## 1.2.2
- The "new" tag of the tab is 19 px tall, like Bandcamp's (it was 16 px: the line height of the tag was not set, and the tab gave it a smaller one). Now `line-height: 1.5`.

## 1.2.1
- The "new" tag of the daily recs tab has Bandcamp's own look and place, from its rule for the "New" tag of the playlists tab: it comes **before** the name of the tab (it used to come after),
  with `#99DBEB` as the background, `#222` text in Helvetica Neue bold 10px, upper case, letter spacing .4px, padding 2px 5px, 4px corners and 4px (plus a space) to the name.

## 1.2.0
- Full album: the queue lists **songs**, one after the other, like a streaming app. It shows what already played ("Played"), the song that plays ("Playing now") and, under "Up next",
  the rest of its album and all the songs of the **next three albums**; at the end, a note says that more songs load as you listen. The window moves as the music plays. The top
  still counts albums ("24 albums") and the foot says how far the list went ("3 of 24 albums played"). A click on a song plays its album from that song; each song row has its own +
  (the heart and the block icon still act on the album).
- The songs of the albums in the window are read in the background, one at a time, as soon as the list is on screen and each time the album that plays changes (3 to 4 pages, not the
  whole list). An album whose songs are not read yet is one line until they arrive.
- Shuffle: the queue is as it was (one line per album, in the order of the round); the song of each album is chosen once and kept until it plays, so the queue shows what will play.
- The foot of the queue says "N of M albums played".

## 1.1.25
- The "What's new" page: the entries of 1.0.1 to 1.1.24 are one entry, "1.1", with what a user notices (this file keeps every step).

## 1.1.24
- The About page said "one song per album or full albums, even while your list is loading": it now describes the Shuffle button and says the song while waiting is for the first list.

## 1.1.23
- Queue: all the buttons of a row are always visible (the block icon used to show only on hover).
- Queue: the + of a row follows the play mode. With Shuffle off (Full album) it adds the whole album, as before. With Shuffle on it adds only the song of that album (the one that
  is playing or last played of it; for an album that has not played yet, the song its artist highlights), and its tooltip says "Add song to Liked Songs". Pressing it again takes
  the song out. The + of the cards still adds the whole album.
- The button of the loading box (a song from your collection while waiting) shows only in the first load, while no list has been drawn. Switching between My tags, Best matches and
  Surprise me no longer offers it.

## 1.1.22
- Play mode is a single **Shuffle** button, like in any player, instead of the pair of Full album and Shuffle buttons: Full album (the albums in order, every song) is simply what
  plays when Shuffle is off. The button is an icon on its own (Material's `shuffle`); when it is on it shows `shuffle_on`, in the blue of the other active icons. Tooltip:
  "Shuffle" and, on the second line, "One song from each album, in random order". The notices are "Shuffle on" and "Shuffle off". The saved choice is the same as before.

## 1.1.21
- Changing the play mode shows a notice above the player bar, like the one for adding to Liked Songs: "Albums play in order, every song" for Full album and "One song from each
  album, in random order" for Shuffle. Clicking the mode that is already on says nothing.

## 1.1.20
- The count at the top of the queue says "X albums" again in Shuffle too (1.1.19 had made it "X songs"): the number of songs is not known until the albums are opened.

## 1.1.19
- The count at the top of the queue says "X songs" in Shuffle (it plays one song of each album) and "X albums" in Full album ("1 song" and "1 album" for one).

## 1.1.18
- The tooltips of the Play mode buttons have two lines: "Play mode", then the text of the mode ("Full album: albums in order, every song" or "Shuffle: one song from each album, in random order").

## 1.1.17
- Opening the queue scrolls it to the album that is playing: its "Playing now" heading goes to the top of the list. With nothing playing, the list starts at the top.

## 1.1.16
- Play mode: the icon of the selected button is white again (the bar's `a { color: inherit }` rule was beating the component's colour, so it showed grey on the dark
  button), and the two buttons touch each other (the space between them showed, because the bar made the control `inline-block`).
- The Full album icon has a disc (a circle with a small dot) cut out of the card, in place of the play triangle.
- The tooltips of both buttons start with "Play mode".

## 1.1.15
- The close icon (the X of the queue and Liked Songs) and the mute icon are the 18 px variants of Material Symbols (`close`, `volume_off`), like the other icons.

## 1.1.14
- The icons are the 18 px variants of Material Symbols (optical size 20), downloaded from the site and converted to the 24 grid of the code: the heart (outline and filled), the +,
  the check circle, the block icon, the queue (`playlist_play`), Liked Songs (`library_music`, filled), volume, shuffle, Full album (Material's `full_album`, in place of the
  disc of 1.1.11), the three list buttons, the arrow of the genre button, and play and pause. Every icon is now **18 px** (one token, `--dr-icon-size`), the big play and pause
  (28 px) and the arrows apart. Still as before: the previous and next arrows, the close icon, the mute icon and the spinner (no new file).

## 1.1.13
- The icon of Best matches is the 18 px variant of Material's `target_check` (optical size 20, downloaded from Material Symbols), which keeps its lines firm at this size.

## 1.1.12
- Icons inside buttons are 18 px (they were 16 px, which rendered a little rough): the list buttons, Play mode, the song while waiting and the arrow of the genre button.
  Icons on their own stay at 20 px. Token `--dr-icon-size-button`.

## 1.1.11
- Two sizes for the icons: **16 px** (made 18 px in 1.1.12) for an icon inside a button (the list buttons, Play mode, the song while waiting, and the arrow of the genre button) and **20 px** for an
  icon on its own (the heart, the + and the block icon, the queue, Liked Songs, volume and the close icon). The big play and pause and the previous and next arrows
  keep their own sizes. New tokens `--dr-icon-size` (20 px) and `--dr-icon-size-button` (16 px).
- The arrow of the genre button is Material's `arrow_drop_down` (a small solid triangle) instead of a thin chevron.
- The Full album icon has the shape of the Liked Songs icon, with a disc in place of the music note.

## 1.1.10
- The icons are back to the sizes of 1.1.8: the heart, the + and the block icon are 18 px again (1.1.9 had made them 20 px). The rest is as it was.

## 1.1.9
- One size for the icons: every icon is now in a 20 px box (token `--dr-icon-size`, which was 18 px): the heart, the + and the block icon of the cards, the queue and the
  player bar, besides the list buttons, the queue, Liked Songs, volume and play mode icons that already were. The big play and pause (28 px), the previous and next arrows,
  and the small arrow of the genre button keep their own sizes.

## 1.1.8
- New filled icons (Material Symbols, made solid from the outline files): the list buttons (My tags, Best matches, Surprise me) in a 20 px box, the same as the icons of the
  player; the play and pause of the page header and of the player bar (a 28 px box, since the glyph takes about half of it); and the volume icon. The heart, the + and the
  block icon stay as they were.

## 1.1.7
- The button of the loading box is as wide as its text again, up to 260 px (before, 1.1.6, it had one fixed width). A name longer than that scrolls inside it.

## 1.1.6
- The button of the loading box (a song from your collection while the list is built) is a square-cornered button like Bandcamp's, always the same width (250 px, it shrinks
  in a narrow window). It reads "Play a song while waiting" and shows Material's plain play and pause icons. While a song plays it shows "Artist - Song" (no "Now playing"),
  with the same fade between the two texts; a name wider than the button scrolls inside it, to the end and back (not with reduced motion: it is cut with an ellipsis).

## 1.1.5
- The full stop at the end of sentences stays only in the two lines at the top of the genre menu. The "first time only" note, the toasts (wishlist and Liked Songs) and
  the note in the footer of Liked Songs are back to how they were, without it.

## 1.1.4
- The genre menu is wider (340 px instead of 300 px), so its first line no longer breaks in two.
- Texts that are sentences now end with a full stop: the genre menu lines, the "first time only" note while learning your taste, the toasts (wishlist and Liked Songs)
  and the note in the footer of Liked Songs. Tooltips, titles and short labels stay as they were.

## 1.1.3
- Play mode icons: Shuffle is now Material's own icon (it looked too big), and Full album is a disc inside Material's empty square. Both use the same 960 box as the other Material icons.

## 1.1.2
- Play mode: the two icons (Full album, Shuffle) now have the same size as the other icons on the right of the bar (a 20 px box, a glyph of about 15 px, like the queue icon).

## 1.1.1
- Play mode has two options now, shown as a pair of buttons with icons (a tooltip says what each does) instead of a menu: **Full album** (the default: the albums
  in order, every song, starting at the first song of the first album) and **Shuffle** (one song of each album in a random order, never the same song twice, with new
  rounds until everything has played). "One song per album" is gone; if it was your saved choice, you get Full album. Shuffle still starts each album with the song
  its artist highlights.

## 1.1.0
- "Playback" is now **Play mode**, with a third option, **Shuffle**. In "One song per album" and in "Shuffle" a song plays only once. The first time an album plays,
  it plays the song its artist highlights; later rounds draw one of the songs that have not played. "One song per album" keeps the order of the list and starts over
  at the end; "Shuffle" plays the albums in a random order, with a new order for each round. An album with no song left is skipped, and the player stops when every
  song has played; Play then starts everything again. The queue follows the mode (in Shuffle it shows the order of the round), and the previous button goes back along
  the songs that played. "Full album" is unchanged.

## 1.0.9
- When the list is ready while a song of your collection is playing, the song is no longer stopped: it keeps playing and now shows in the player bar (without the
  wishlist, Liked Songs and hide icons, since it is on no list). Next, or the end of the song, moves on to the first album of the list. (This replaces the fade out
  of 1.5 s that started the list.)

## 1.0.8
- Fix: the + of a card did nothing and never lit up (1.0.6 left a call to a removed helper in the cards' repaint, which stopped the save before it was written).
  It now adds the whole album to Liked Songs, lights up, and takes it out on a second click, also when nothing is playing.

## 1.0.7
- The Recommendations queue and Liked Songs lists now share one layout: the same header (title, count, close), rows with the cover, the title and a second line
  (artist, or artist and album for a song), the same icons and hover, and a footer. The queue groups its rows under "Played", "Playing now" and "Up next" (the playing
  album shows equaliser bars on its cover) and its footer counts the albums played; the footer of Liked Songs says where the list is stored. The don't-show icon
  appears on hover.

## 1.0.6
- A card only shows its album as added to Liked Songs when the whole album was added with the + of the card. Saving a single song from the player no longer ticks the
  album. Each song added with its album carries a mark (`all`) that is cleared as soon as you take one of its songs out. Albums added before this version show as not added
  until you add them again.

## 1.0.5
- Player bar: the play button, the title with its progress bar, and the previous / next arrows are now centred on the cover (the play button was 3 px high, and the
  progress block 1 px low). The buttons on the right (Playback, queue, Liked Songs, volume) sit on the same centre; the arrows stay on the line of the progress bar.

## 1.0.4
- Your Liked Songs are safer. They now live under a storage key of their own (`likedSongs`), apart from the big state, and they only change when you add or take out a
  song: a search, an update of the extension or a state that has to be rebuilt can no longer touch them. They are also written the moment you click the +, straight from
  the page, instead of waiting in the queue of the service worker behind a search (or being lost if the browser stops the worker). A search that ends with an old copy of the
  state no longer undoes what you liked meanwhile. The first time, the list you already had moves to the new key by itself. They still stay on this browser only (an
  export / import is planned).

## 1.0.3
- A bolder animation when a song goes to Liked Songs: the cover of its album appears above the Liked Songs icon, shrinks into it, and the icon jumps and wobbles as if it kept
  the cover. Songs added one after the other (an album adds all its songs) play one animation, not many. With "reduce motion" on, there is no animation.

## 1.0.2
- Wording review: one name per thing. "Liked Songs" everywhere (the button, the panel and its close button), the button of the queue is "Recommendations queue", the tags menu says
  "tags" (Type a tag…, Tags found so far, Find music (2 tags)), loading step "Checking tags", wishlist messages are "Added to your wishlist" / "Removed from your wishlist"
  (one reload hint instead of two), and the error texts match the screens ("You're not signed in to Bandcamp.", "Bandcamp asked us to slow down.").
- The summary of the extension (manifest and store) says the same as the page: "New music every day, built from your own taste. Never shows what you already own on Bandcamp."
  The store description names the three lists with the same words as the app, and the old "Hide what you don't" bullet is gone.
- The old progress texts that were kept only for a test are removed.

## 1.0.1
- A "What's new" page, opened from the About page, with a short note per release (`src/pages/about/whats-new.html`). The full history is this file, which now also
  travels inside the zip. Docs and store texts are all in English.

## 1.0.0
First stable version. What it does:
- A **daily recs** tab on your own Bandcamp profile with a fresh list of albums every day, picked from what you own and save, never repeating and never showing what you
  already have. Three lists: **My tags** (explore new music by genre), **Best matches** (perfect matches with your collection) and **Surprise me** (go beyond your collection).
- **Heart** (Bandcamp wishlist, the only thing that touches your account), **+** (Liked Songs, kept in your browser) and **⊘** (don't show music like this).
- A player bar in Bandcamp's style: one song per album or full albums, queue, Liked Songs, and a random song of your collection while a list is being built.
- One design system for the page, the bar and the tab (`src/styles`), with Bandcamp's own values, and our own drawings for every icon and animation.
- Private by design: everything runs in your browser and only talks to Bandcamp.

## 0.18.16
- From the opening screen to the loading: "Start digging" fades the opening screen out (0.3 s) and then fades the list in (its header, the progress and the placeholders, 0.3 s),
  instead of swapping at once. With "reduce motion" on, it still swaps at once.

## 0.18.15
- The icons that are used in the player bar are SVG now, not images: the previous and next arrows and the spinner of the song that is loading. The spinner is one
  drawing that turns in nine steps (like the nine pictures it replaces), so it is sharp at any zoom, uses the tokens, and stops when the system asks for less motion.
  The two image files are gone, and the page of the extension no longer has to be told which images to load from the Bandcamp page. The About logo stays a PNG.

## 0.18.14
- Our own drawings, looking the same: the previous / next sprite and the loading spinner of the player bar are redrawn from their shapes (measured to match: the
  difference is about 1 in 255 per pixel), and the check mark of the Liked Songs circle, the check of the Playback menu and the record-box icon of the full-album mode are
  now simple shapes of ours. Nothing is copied from Bandcamp's files any more (the layout and style of the bar still follow Bandcamp's).
- Docs: the privacy policy now mentions Liked Songs, the audio and covers that come from Bandcamp's media servers, and the song while waiting; the store listing and the README
  describe the current features; the store has its first screenshot (`store/images/screenshot-1-1280x800.png`).

## 0.18.13
- Wording: "Click" instead of "Tap" in the empty Liked Songs and in the About page (it is a desktop extension).

## 0.18.12
- A tag that holds several genres is now split into those genres, for all the usual ways of writing a list: `#hashtags`, commas, semicolons and slashes ("rock, punk",
  "hip-hop/rap", "rock #indie #lofi"). It also fixes what was already stored: the albums you had scanned, the genre labels, the taste profile (the weight of the list is shared
  among its genres) and the cache are cleaned the next time the extension loads, and places are removed from them. Nothing is read again.

## 0.18.11
- Cleaner genres in the picker. Lists written as one tag, places, clubs and typos no longer show up:
  - a tag where the artist wrote a list of #hashtags ("rock #indie #lofi") is read as the separate tags instead of one odd tag;
  - names of countries, regions and cities (about 400) are never genres, and are not even recorded when an album is read;
  - a tag only counts as a genre when it is a known genre (a list of about 450) found on two of your albums; any other tag (a club, a scene, a typo, a label) has to be on
    four albums and almost always among the first tags of the page;
  - tags with odd characters are dropped.
  Your albums are not read again: the filter works on what was already scanned.

## 0.18.10
- The text of the primary buttons (Start digging, Find music) is centred vertically by its letters: it sat about 2 px low, because the box is centred by the line and the
  letters rest on the baseline. The boxes keep their size.

## 0.18.9
- Liked Songs has an empty state: the list icon, "No liked songs yet" and "Tap the + on an album or in the player to save songs here.", with the same + icon
  as the cards (the grey one, before it turns green). It also shows from the start; before, the empty panel was blank until a song was added and removed.

## 0.18.8
- Opening screen: the line under the options ("Perfect matches with your collection.") always has its line reserved, so it appearing no longer pushes the Start digging button down.
  Opening the genre menu no longer scrolls the page to its search field.

## 0.18.7
- About: "How it works" is shorter and says what you get (five lines); the separate "Listening" section is gone.

## 0.18.6
- About page updated: Liked Songs and the + button, the ⊘ inside genre lists, a short "Listening" section (playback modes, the queue, the song while the list loads), and the
  privacy line says that the audio comes from Bandcamp's own servers.

## 0.18.5
- The primary button when it can't be pressed is the light blue of the profile's disabled button (`#95cddf`, white text), not grey.

## 0.18.4
- The text of the primary button is bold, like the blue button of the profile.

## 0.18.3
- The primary button (Start digging, Find music) is the blue button of the Bandcamp profile (`#309fc3`, like "Send message"), with a darker hover and pressed look; disabled
  stays grey. Its colours are tokens of their own (`--dr-profile-button*`). The hover and pressed colours are my estimate of the profile's, not read from it.

## 0.18.2
- The accent blue is the blue of the profile's own tabs again (`#00a1c6`), now a token of its own (`--dr-profile-blue`), since the profile uses it and Bandcamp's design system
  does not have it. Links, checks and the progress of the loading use it, so they match the tab bar next to them.

## 0.18.1
- The token values are now Bandcamp's own, read from bandcamp.com (the names stay ours). Visible changes: the accent blue is Bandcamp's blue (`#0cacd7`), "don't show"
  is Bandcamp's red (`#e50a0a`), the heart in the wishlist is Bandcamp's orange (`#e65225`), resting icons are `#949494`, the primary button (Start digging, Find music)
  is Bandcamp's dark button with its hover, pressed and disabled looks, the hover of the selects is Bandcamp's 8% veil, the titles of the page and of the queue are 1.25 rem,
  and the lines of the bar, the progress and the veil over the covers use Bandcamp's transparencies.

## 0.18.0
- **Every value comes from the tokens.** Not only the corner radius: all colours, greys, font family, sizes and weights, line heights, durations and delays of the
  recs page, the player bar, the tab and the About page now use `src/styles/tokens.css`, which follows Bandcamp's design system (palette, type scale, 4 px corners).
  No loose colour, size or timing is left in the stylesheets.
- A few near-duplicates became one value: the base text of the player bar (`#505958`) is Bandcamp's grey `#5a5a5a`, the dark marks (`#2d2d2d`, `#333`) are `#333`, the
  bars of the player are `#333`, and the separator of the bar uses the same line as the bar.

## 0.17.6
- One corner radius, Bandcamp's (4 px, `--dr-radius`), everywhere: the queue and Liked Songs panels (their top corners were 5 px), the play button over the
  covers (3 px), and the toast and the "new" tag of the tab, which had the 4 px written by hand.

## 0.17.5
- The queue and Liked Songs panels have a border, in the same colour as the line of the player bar (it closes them at the bottom).

## 0.17.4
- The Liked Songs icon no longer restarts its jump halfway when several songs are added in a row (an album adds all its songs one after the other): one jump at
  a time, and a new one only after it has finished.

## 0.17.3
- Fixed: the genre menu had no fade and slide when it opened and closed. A general rule of the page (`[hidden]` means `display: none`) was stronger than the menu's
  own closed state, so the menu was removed instead of animated. Menus are now the exception to that rule.

## 0.17.2
- Fixed: opening the profile straight on the daily recs tab (the toolbar icon, or a reload on that tab) showed Bandcamp's own collection for a moment before our tab
  replaced it. The collection is now kept out of sight from the first moment (a small script that runs as the page starts loading), and shown again if the
  tab can't be opened (not your profile, or the page takes too long).

## 0.17.1
- Fixed: when the page opened, it first drew the Best matches list and, a moment later, replaced it with the list you had chosen today (or with the
  opening screen). Now the first drawing is already the right one: the page stays blank until it knows what to show, today's choice is applied before
  the first drawing, and a list that is still being built shows its placeholders instead of another list or a message.

## 0.17.0
- **Design system.** The colours, sizes and timings used by more than one element now live in one place, `src/styles/tokens.css` (`--dr-*`), used by the
  recs page and by the player bar. The page and the bar no longer repeat the same hex values.
- **Shared components** in `src/styles/components.css`: `dr-select` (the buttons that pick a list or open a menu), `dr-menu` with `dr-menu-head` and
  `dr-menu-row` (the genre menu and the Playback menu are now the same component), and `dr-act` (the heart, the + and the ⊘, which were drawn three times,
  on the cards, in the bar and in the queue).
- The queue icons have the same size and spacing as the ones of the cards and the bar (18 px, 12 px). Unused styles and variables were removed.
- The About page loads the same tokens.

## 0.16.9
- The Playback button and its menu now follow the genre button and its menu: same height (32 px), border, text and hover on the button; same rows
  (12 px text, same spacing and hover colour), header, colours, shadow, and the same fade and slide (0.15 s, 6 px) when they open and close.
  The queue rows use the same hover colour.
- One green for "in Liked Songs" (the cards and the player used two), one blue for the loading bar and the equalizer (the accent blue, like the links), and the
  placeholder shimmer uses the page greys.

## 0.16.8
- Fixed: 0.16.7 broke the recs page (a helper was removed by mistake and the page stopped at the start). Nothing else changed.

## 0.16.7
- The page no longer scrolls by itself when a list finishes loading: it stays where you left it. (The scroll to the top of the list was sent after the
  search ended, so it fired right when the albums appeared.)

## 0.16.6
- Clean-up, nothing changes on screen: unused styles removed (`.sr-only`, `.button--ghost`, and the toast of the page, which has been drawn by the
  Bandcamp page for a long time), duplicated style rules merged, an unused function removed, and a stale comment fixed.

## 0.16.5
- Player bar: the heart, + and ⊘ sit on the bottom edge of the cover (the title already starts at its top edge).

## 0.16.4
- The queue and Liked Songs panels are back to their old shape (no border, rounded top corners, against the bar), with the same shadow as the menus. They open
  rising a little from the bar (14 px) instead of fading.

## 0.16.3
- When the list is ready while a song of the loading is playing, the song fades out (1.5 s) and the first album of the list starts. If the song was
  paused, nothing starts by itself.

## 0.16.2
- The text of the loading button says where the song comes from: "Play a song from your collection while waiting".

## 0.16.1
- The player bar no longer shows up while a song plays during the loading: the button of the loading box is the only control (the bar appears when the list is ready, as always).

## 0.16.0
- **A song while you wait.** On the right of the loading box there is "Play a song while waiting" and a small play button (Material's play and
  pause circles). It plays a random song from an album of your own collection (not the wishlist or the recommendations). While it plays, the
  line says "Now playing: Artist - Song" and the button turns into pause; paused, the first text comes back. The text changes with the same
  fade as the title of the steps. When the song ends, another one starts, until the list is ready. The player bar shows the song meanwhile.
- Fixed: the player bar failed to draw when something played before any list existed (the queue was missing in the first update).

## 0.15.14
- The Playback menu, the queue, Liked Songs and the genre menu open and close with a short fade and slide (they used to pop in and out).

## 0.15.13
- The queue and Liked Songs panels sit against the bar again (they keep the new border, corners and shadow).

## 0.15.12
- The queue and Liked Songs panels have the same border, corners, shadow and distance from the bar as the Playback and genre menus.

## 0.15.11
- The Liked Songs icon now jumps and wobbles from side to side, like a bell, when a song is added (instead of the two bumps).

## 0.15.10
- The bump of the Liked Songs icon is bigger (10 px and 5 px, with a little zoom) and the icon turns the accent blue while it jumps.

## 0.15.9
- The dot after the heart in the player bar is gone: the heart, the + and the ⊘ are evenly spaced (12 px).

## 0.15.8
- The queue and Liked Songs panels close when you click outside them: anywhere on the Bandcamp page or inside the recs page.

## 0.15.7
- Next to the cover, the player bar shows the name of the song with the artist under it (it was the album's name), and the cover and the
  name link to the song's own page on Bandcamp instead of the album's.

## 0.15.6
- The Playback menu has the same border, corners, shadow and distance from its button as the genre menu.
- The Playback menu closes when you click anywhere in the recs page, not only on the Bandcamp page around it.

## 0.15.5
- Loading texts are shorter and consistent ("Signing in", "Reading your library", "Sampling your collection", "Ranking candidates", "Checking genres",
  "Choosing your 8"). The second line only shows when there is something to say (how many albums are done, how many candidates were found); it
  slides in and out, the title fades in at each step, and the text stays centred in a box that keeps its height. The counter on the right is gone.

## 0.15.4
- The Playback menu follows the genre menu: the title "Playback" in bold, a short explanation under it in normal text, and a thin line
  before the options. The chosen option has Bandcamp's own check, in the accent blue, instead of a bold name.

## 0.15.3
- Adding a song to Liked Songs makes the list icon in the player bar bump up twice, softly (not with "reduce motion" on).

## 0.15.2
- Loading: the placeholder cards fill whole rows of the grid (two rows, whatever the number of columns, and they follow the window if it
  is resized), they come in one after the other, and the shimmer is easier to see.
- Loading: the box keeps the same height all the time. It always has two lines (what is being done, and a short detail), so it no longer
  starts with one line, grows to two and then pushes the page down.

## 0.15.1
- Each item of the queue has the + for Liked Songs, between the heart and the ⊘: it adds the whole album (like on the cards), turns into
  the green check when a song of the album is in the list, and a second click takes the album out.

## 0.15.0
- **New loading.** While a list is being built, the grey box with one line is replaced by a box with an animated equalizer, what is being
  done ("Digging through your collection…"), a detail line ("Reading 60 of your 500 albums"), a counter (24 / 60) and a thin progress
  bar, and the grid shows placeholder cards that shimmer where the albums will be, so the page does not jump when they arrive. With "reduce
  motion" on, nothing moves.

## 0.14.15
- Under the "Find music" button of the genre menu there is now a caption (Bandcamp's small text size): "This will refresh your list with a new
  search." The page keeps a little more room (540 px) for the menu, which is now taller.

## 0.14.14
- The icons (heart, +, ⊘ and the buttons of the player bar and of its lists) no longer get a grey background when clicked. The focus ring
  for keyboard users is kept.

## 0.14.13
- Player bar: the "·" after the heart is closer to the icons on both sides (7 px instead of 12 px).

## 0.14.12
- The button that opens the Liked Songs list in the player bar uses the "library music" icon (a note on a stack of albums) instead of the
  bookmark.

## 0.14.11
- The + on a card says **"Add album to Liked Songs"** (and "Remove album from Liked Songs"), and it adds **all the songs** of the album
  (up to 60); taking it out removes them all. The + of the player bar says **"Add to Liked Songs"** and adds **only the song that is
  playing**. (A test that depended on the draw was made steadier.)

## 0.14.10
- The two icons of the Playback button (and of its list) are centred in their own box and have a similar size: the record box was
  bigger and heavier than the music note, so it is a little smaller and the note a little bigger.

## 0.14.9
- Once a song is in Liked Songs, the + becomes a **filled** green disc with Bandcamp's check mark cut out of it (cards, player bar and list),
  filled the way the heart is when it is selected.

## 0.14.8
- Genre picker: the "+ Add “…”" row for a typed genre now comes first in the list (it used to be at the end, out of sight in a long list),
  and Enter adds it. When there is no such row, Enter ticks the first genre of the list that is not ticked yet (before, it took the first
  one even if it was already ticked, so nothing seemed to happen).

## 0.14.7
- The opening screen no longer reserves a fixed 500 px: it measures the genre menu and keeps just that room (plus a margin), so with few
  genres found there is much less white space, and it is still tall enough for the menu to open without pushing Bandcamp's footer.

## 0.14.6
- Opening screen: "Pick one to start." now comes before the buttons (it replaces "Pick a mood, or let us pick for you."); under the buttons
  there is only the description of the list you picked.

## 0.14.5
- Fix: Best matches says "Perfect matches with your collection" (it said "for").

## 0.14.4
- Shorter descriptions of the lists: "Explore new music by genre." (My tags), "Perfect matches with your collection." (Best matches) and
  "Go beyond your collection." (Surprise me).

## 0.14.3
- The descriptions of the three lists say what each one is for: My tags ("Discover other music based on your favorite genres"), Best
  matches ("Discover new music based on your collection") and Surprise me ("Music that goes beyond your collection: explore similar music
  and genres").

## 0.14.2
- New, shorter descriptions of the three lists (tooltips, opening screen, About, README and the store text): My tags, Best matches and
  Surprise me.

## 0.14.1
- The "next album" button is gone from the player bar. The "next" arrow next to the time already moves to the next album in "one song per
  album", and the album's next song in "full album".

## 0.14.0
- **Liked Songs on the cards.** A + next to the heart on each card adds the song the album starts with (the featured one, or the first) to
  Liked Songs; it turns into a green check ring when a song of that album is in the list, and a second click takes the album's songs out.
- **Bandcamp's own check mark.** The check inside the ring (cards, player bar and list) is the one Bandcamp uses for "following", scaled
  into the ring, instead of the generic one.
- **Same buttons everywhere.** The heart, the + and the ⊘ have the same size (18 px) and spacing (12 px) on the cards and in the player bar.
- **Player bar.** A "·" after the heart, and the same space (16 px) between all the elements on the right side (Playback, next album,
  queue, Liked Songs, volume and the separators).

## 0.13.1
- The Playback button is centred vertically on the player bar, on the same line as the icons next to it (next album, queue, Liked Songs,
  volume) and the separators. They all sit on the middle of the bar now (the whole group moved up by 1 px).

## 0.13.0
- Each way to play has its own icon, on the Playback button and in its list: a **music note** for one song per album, and Bandcamp's
  collection icon (the record box) turned 90° to the right for whole albums. In a narrow window (up to 1,150 px) the button shows only the
  icon and the arrow, so it does not run into the time counter; the tooltip and the list have the names.

## 0.12.2
- Once a song is in Liked Songs, the + becomes a filled circle with a check mark (green), in the player bar and in the list.

## 0.12.1
- The + of the player bar says "Add to Liked Songs" and, once the song is in the list, "Remove from Liked Songs" (a second click takes it out).
  The same wording in the list and in the messages.

## 0.12.0
- The playback choice is now a **"Playback" button** with the name of the mode ("One per album" / "Full album"), in the place the shuffle
  button was. It opens a short list upwards (with "One song per album" and "Full album", a tick on the one that is on); the list closes when
  you pick, click outside or press Esc.
- **Shuffle is gone** completely (the button, the code and its tests): a list plays in order, one song per album by default.

## 0.11.0
- **Type of playback.** A new button in the player bar, next to "next album", switches between **one song per album** (the default: the song
  the artist features, or the first one, of each album in the order of the list, the way Bandcamp's own lists play) and **whole albums**
  (the way it used to be). The choice is remembered. It shows a note (blue) for one song per album and a disc for whole albums.
- In one song per album, "next" and "previous" move between albums, a song that ends goes on to the next album's, and there is **no
  shuffle** (its button is hidden). Shuffle is back when you switch to whole albums.

## 0.10.1
- On the opening screen no option is selected to begin with ("Best matches" used to be). "Start digging" stays off until one is picked
  (and, for "My tags", until at least one genre is ticked).

## 0.10.0
- **Liked list (songs).** A **+** next to the heart in the player bar adds the song that is playing to your Liked list (green when it is
  there; a second click takes it out). A bookmark button in the bar opens the list: most recent first, each song can be played (it starts
  that track), have its album added to the wishlist (heart) or be taken out (the green +). It is only on the player bar, not on the cards.
- **It feeds the search.** The albums of the songs in the list count like the library: they are read for their recommendations and tags
  at once, weigh in your taste, are used as the albums a genre list starts from, and never come back as recommendations.
- **More variety.** Albums to read are now drawn at random from the whole library (the recent ones no longer have an edge), and "Best
  matches" draws from the top 150 instead of always taking the top 50, so a fresh install (or a new day) gives a different list. In genre
  lists, albums that tie are put in a random order. "Surprise me" never repeats an album of the best list.

## 0.9.2
- Umbrella genres (the ones that cover many sub-genres: electronic, rock, pop, ambient, folk, jazz, classical, hip hop, dance, experimental,
  indie...) are ignored: they are not offered in "My tags", typing one does not offer to add it, a list is never built around one (or only
  with the specific genres picked next to it), and they no longer count when judging how well an album fits your taste.

## 0.9.1
- Hiding an album from inside a genre list now holds only for lists of those genres: the album, its artist and the albums Bandcamp pairs
  with it stay out of lists that share one of those genres, but can still show up in the daily lists and in lists of other genres. The
  taste thermometer is not touched either. Hiding an album anywhere else works for every list, as before (and hiding it again outside a
  genre list makes it global).

## 0.9.0
- Genre lists are less strict, because they were coming out too short:
  - the genre may be among the album's **first four** tags (it was three);
  - when a list still has fewer than **20** albums, it looks one step further: at the albums of that genre that Bandcamp recommended
    (read in batches of 40, up to three times). They come after the albums that come straight from yours, they only need to carry the
    genre, and their tags don't enter your taste profile.
- A list with 20 or more albums is still not filled up to 50 with albums that don't match.

## 0.8.8
- In the player bar, the name of the album and the artist are underlined when you hover over them (both together, like on the cards).

## 0.8.7
- The shuffle button at the top of the page is gone; shuffle is only in the player bar.

## 0.8.6
- The shuffle icon is back to the first one (Material "shuffle": straight diagonals and solid arrow heads), on the page and in the player bar.

## 0.8.5
- Shuffle icon: the line that goes behind is shorter, as in Spotify's. Both of its pieces now stop the same distance from the crossing
  (before, one of them almost touched the front line), leaving an even gap on each side.

## 0.8.4
- The shuffle icon follows the Spotify one more closely (drawn over a picture of it): straight 45° diagonals in an X, short flat ends and
  open arrow heads, and a thinner stroke (1.25 on a 24 × 24 grid).

## 0.8.3
- A new, thinner shuffle icon (page and player bar): the shape Spotify uses, two crossing arrows with open heads, drawn with a 1.5 stroke on
  a square grid. It replaces the Bandcamp-app-style one.

## 0.8.2
- The shuffle icon (page and player bar) is drawn on a square grid, so it fills the square button instead of looking flat: same shapes
  as before (straight line ends, sharp arrow corners), just taller.

## 0.8.1
- The "don't show music like this" icon no longer turns into a "+": it keeps the same icon, turns red while it is on, and a second click
  brings the album back (cards, queue and player bar).

## 0.8.0
- Simpler feedback. The thumbs up and the list of liked albums are gone; the card has the **heart** (Bandcamp wishlist) and the **⊘**
  (the icon is back). The ⊘ now means **"don't show music like this"**: the album stays hidden, and so do its artist and the albums
  Bandcamp pairs with it ("you may also like" of that album, read once when you hide it). Undoing it brings everything back.
- The hide made inside a genre list no longer counts double or penalises tags (0.6.2); the new rule above replaces it.
- Albums liked in older versions keep working as before.

## 0.7.3
- Faster genre lists: when a list comes out short, the genre tags of more candidates are read in steps of 50 (up to 300), and it stops
  after two steps that found no new album, instead of always reading all 300.

## 0.7.2
- Faster lists: the library (collection + wishlist) is no longer read page by page every time. The profile page already says how many
  items there are and which are the newest, so when that is what was saved, the saved copy is used (one request instead of one per 100
  items). A purchase or a save makes it read everything again, and so does a copy older than a week.

## 0.7.1
- Faster lists: the genre tags of a candidate album are remembered (up to 1,500 albums, for 30 days), so the same album is not read again in
  the next list, the next day or in a genre list. The lists themselves do not change, they only need fewer requests to Bandcamp.

## 0.7.0
- Lists built around genres now only hold close matches, for any genre you pick (think of a DJ digging for a sound):
  - the genre must be one of the album's **first three tags**; a tag far down the list no longer counts;
  - the list is **not filled up to 50** any more: it has as many albums as match (the extra reads of recommended albums that 0.4.15 added
    are gone, and albums whose genre was never checked are left out);
  - the albums that more of **your** albums of that genre recommend come first, and with several genres picked, the ones that match more
    of them come first.
- The daily lists ("Best matches" and "Surprise me") are not changed: they are still 50 long.

## 0.6.3
- Fix: hiding the album that is playing sometimes took a while to skip. The page waited for the background worker to confirm the dislike
  before moving on, and the worker answers only after the job it is busy with (a scan, a list being built). Now the next album (or the
  next shuffled track) starts at once, and the dislike and the replacement album are sent in the background, in the same order.

## 0.6.2
- Hiding an album from a genre list now says more: it is further from the genres that were selected. The dislike counts twice for where the
  album came from, and the other tags the album had besides the genre are held against the albums that come next in lists of those same
  genres (they go to the end of the list; they are not removed). Nothing changes in other lists, and the taste profile is not touched.
  Undoing the dislike undoes all of it.

## 0.6.1
- A shuffle button next to the play button at the top of the page: it turns shuffle on and off like the one in the player bar (blue when
  on), and both always show the same state. Both use the shuffle icon of Bandcamp's app: straight cut line ends and sharp arrow corners.

## 0.6.0
- The player bar has a thumbs-up button that opens the list of albums you like (the most recent like first, not only today's). Each item
  can be played, taken out of the likes (the green thumb) or added to / removed from the wishlist (the heart). It shares the space of the
  queue: opening one closes the other.
- The icons of the bar are grouped by thin separators: shuffle and next album, queue and likes, volume.

## 0.5.3
- Fix: the pause icon in the queue showed a single thick bar; it shows two bars again.
- Each item of the queue has the heart, the thumbs up and the thumbs down, and they act on that album (the heart and the thumbs up keep their colour).

## 0.5.2
- New wording for the thumbs: "See more like this" / "Stop seeing more like this" and "Hide this album" / "Show this album again".

## 0.5.1
- Hiding the album that is playing no longer waits for its replacement: the next album (or the next shuffled track) starts right away. The
  replacement is added at the end of the list in the background and, in shuffle, joins the albums that are left to play. Only when the
  hidden album was the last one does the replacement play, as soon as it arrives.

## 0.5.0
- The wishlist is kept apart from the like. On each card, the **heart** (left) only adds the album to, or removes it from, the Bandcamp
  wishlist. The **thumbs up** and **thumbs down** (right) only teach the taste: thumbs up turns green, thumbs down turns red and hides the
  album (a new one takes its place at the end, as before). The player bar has the same three buttons. "Go to album" is gone: the cover and
  the title already open it.
- A thumbs down never touches the wishlist any more (before, hiding a hearted album also removed it from the wishlist). Liking a hidden
  album brings it back; hiding a liked album takes the like back.
- Albums in the wishlist are remembered on this computer, never come back in a list, and count a little for the taste (less than a like).
- Albums that had a heart before this version keep it as a like and as a wishlist entry.

## 0.4.15
- A genre list aims for a full 50. When the user's own albums of the genre are used up and the list is still short, it goes on to the
  albums of that genre that Bandcamp recommended (one step beyond the user's albums, never further): their "you may also like" is read,
  and only albums that carry the genre are added. These come after the ones that come straight from the user's albums, up to three
  extra batches of reads per list. Their tags are not added to the user's taste profile. The same fallback serves a replacement album.

## 0.4.14
- The progress bar has a light grey track and Bandcamp's blue bar, so the progress is easy to see (it used to be dark grey on a dark track).

## 0.4.13
- In the genre picker, a genre that was typed but isn't in the list yet is offered as "+ Add “jazz”" (a button, not a check box); adding it
  puts it in the list already ticked. Enter adds it too.

## 0.4.12
- Fix: a replacement for a genre list no longer runs dry when every known album of that genre was used: more of the user's albums are
  scanned to find albums of the genre (found by repeating the test many times, where it sometimes found none).

## 0.4.11
- Fix: the album that takes the place of a hidden one in a genre list is now really of that genre. Albums whose tags were never read are
  no longer taken on trust: the tags of more of the leftovers are read and checked first, and if none fits there is no replacement.

## 0.4.10
- The favicon of the extension pages (About) is the same symbol as the toolbar icon, drawn in dark or white to match the theme (an SVG that
  follows the colour scheme), with the toolbar PNG as a fallback.

## 0.4.9
- About: explains choosing what to hear each day and the "My tags" option.

## 0.4.8
- New favicon (the small icon of the extension pages): the symbol from `design/favicon.png`, with its own margins, at 16 and 32 px.

## 0.4.7
- The About page starts with the logo (symbol, "Daily Recs", "For Bandcamp"), aligned to the left, in place of the banner of 0.4.6.

## 0.4.6
- The banner image at the top of the About page, shown through a shorter window (the same image, no new file for it).

## 0.4.5
- The number of new albums on the tab ("daily recs 35 new"), on the toolbar icon and in its menu now follows the list the user is
  using today (a genre list, Surprise me or Best matches), not only the Best matches list, and it changes when they pick another.

## 0.4.4
- The toggle shows the option the user just chose (for example "My tags: jazz") as soon as the list starts loading, instead of
  keeping the previous option highlighted until the list is ready. Same on the opening screen and on the list.

## 0.4.3
- Opening the genre drop-down on the opening screen no longer pushes Bandcamp's footer down: that screen is always tall enough for
  the menu, which is also a little shorter.

## 0.4.2
- The genre drop-down opens aligned to the left edge of its button, and to the right edge only when it would run past the window
  (on the opening screen and on the list).

## 0.4.1
- On the opening screen, "My tags" opens a drop-down with the genres, exactly like the one on the list (it used to open an inline
  box). The button shows the ticked genres, and the menu closes with a click outside or Esc.

## 0.4.0
- **Nothing is loaded until the user asks.** Opening the tab no longer builds a list in the background, and the extension no longer
  builds one by itself every few hours or when the browser starts: the opening screen shows, and the list of the chosen option is
  built when "Start digging" is pressed. The choice is remembered for the day: reopening the tab brings back the same list.
- The one-line "getting the list ready" note of 0.3.8 is gone (nothing loads on the opening screen any more).

## 0.3.8
- The opening screen says, in one quiet line under "Start digging", that today's list is being prepared in the background (and
  that the very first time takes a few minutes). Building the list starts the moment the tab opens.

## 0.3.7
- The selected button of the toggle keeps its dark look on hover (the text used to turn white on a light background).

## 0.3.6
- The opening screen no longer shows the progress bar of the list that is being built in the background; it appears once the
  user picks something (errors, like being signed out, are still shown).

## 0.3.5
- Tidy-up: the repository keeps only the files it needs (design sources, the icons the manifest uses, the three store images);
  unused icon sizes are no longer in the package.

## 0.3.4
- New icon (the parallelogram with a sparkle cut out of it): toolbar icon in black and in white (white is the default and the one
  used on dark toolbars), icon for the extensions page and the store (black on white, artwork at 75% as Chrome recommends),
  promo tile and banner. The sources are in `design/`; the store images are in `store/images/`.

## 0.3.3
- The genre picker no longer offers things that aren't genres: formats and years (cassette, 2023…), generic words, names of
  labels and artists (tags that are part of the account name that released the albums), tags that are almost never among the
  first ones on a page, and tags found on a single album. They stay in the taste profile.

## 0.3.2
- Opening screen, shown the first time the tab is opened each day: "What do you want to hear today?" with My tags, Best matches
  and Surprise me, and a "Start digging" button. The next times of the day the tab opens straight on the list.

## 0.3.1
- Hiding an album brings a new one to the end of the list (from what the run left over, or reading a few more albums in the
  background). The new album plays next; in shuffle, one of its tracks does.

## 0.3.0
- **Lists by genre.** A "My tags" picker with the genres found in the user's albums (check boxes, and a field to type one). The
  list starts from the user's own albums of those genres and keeps only albums of the genre. Several lists per day, switched
  with a toggle (My tags, Best matches, Surprise me); the same album may appear in different lists of the same day.
- Background scan: a few of the user's albums are read every 30 minutes to learn their genre tags, one album at a time.
- Genre tags are stored per album; different spellings of a genre (hip hop, hip-hop, hiphop) count as one.
- The page uses Bandcamp's own design tokens (colours, type scale, radius, focus).

## 0.2.6
- Albums on a label's own domain (e.g. listen.20buckspin.com) play through Bandcamp's embedded player instead of failing with a
  cross-origin error, and pages the extension cannot read are skipped when picking and scanning.

## 0.2.5
- New tagline, wording of the About page, footer order.

## 0.2.4
- Each genre is kept in proportion to the user's taste in a list (a small genre can no longer fill a quarter of it); spellings
  of the same genre are merged.

## 0.2.3
- The play button next to the title shows two pause bars; spacing of the card actions; "go to album" on the right.

## 0.2.2
- Albums start on the track the artist highlights. Shuffle plays every track of every album before repeating.

## 0.2.1
- New icons that follow the browser theme; simpler README; sources of the symbol for Figma.

## 0.2.0
- First version sent to the Chrome Web Store: daily list of 50 albums, genre-aware ranking, Surprise me, player, About, support links.

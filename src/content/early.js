// Runs as soon as a bandcamp.com page starts loading (before the profile is drawn). When the page was opened on the "daily recs" tab
// (#dailyrecs, as the toolbar icon does), Bandcamp draws its own collection first and our tab replaces it a moment later. This marks the
// page so the stylesheet keeps the collection out of sight meanwhile; profile-tab.js lifts the mark when the panel is open.
(() => {
  // WebScrobbler's Bandcamp connector only wakes up on `playing` / `pause` / `timeupdate` events of an <audio> that exists in the page when it
  // starts. Our sound lives in an iframe, so the bar (src/player) sends those events on this silent element instead. It is created here, at
  // document_start, so it is there before WebScrobbler looks. It has no source and never plays anything.
  if (!document.getElementById('dr-scrobble-audio')) {
    const probe = document.createElement('audio');
    probe.id = 'dr-scrobble-audio'; probe.preload = 'none'; probe.hidden = true; probe.setAttribute('aria-hidden', 'true');
    document.documentElement.append(probe);
  }
  let reopening = false;
  try { reopening = sessionStorage.getItem('dr-reopen') === '1'; } catch { /* no session storage: the address decides */ }   // (set by profile-tab.js before a reload)
  if (location.hash !== '#dailyrecs' && !reopening) return;
  const root = document.documentElement;
  root.classList.add('dr-pending');
  setTimeout(() => root.classList.remove('dr-pending'), 8000); // never leaves the profile blank, whatever happens
})();

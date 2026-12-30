// Small notices at the bottom of the Bandcamp page, above the player bar, in the centre like the snackbar of the confirmations. Classic script
// (content scripts cannot import): it adds `DRNotice` for profile-tab.js.
//
// The pattern is the one of a snackbar with an action (Material) and of a toast with an action (Carbon): one line of text, the action as a
// text button at its end, and, when the notice can be dismissed, a close icon after it. A notice that asks for something (to update, to
// reload) has no close icon: it stays until the action is taken.
//
// DRNotice.show({ id, text, name, icon, action: { label, onClick }, closable = true, autoHide = 0, onClose }) shows one (the same id replaces it); `icon` is the path of a 24×24 icon before the text; `name` goes after it, in bold; `autoHide`
// is the time in ms after which it goes away by itself (a confirmation); the pointer over it keeps it.
// DRNotice.hide(id) takes one away without calling onClose. Only one notice is on screen: a new one waits for the previous one to fade out.
window.DRNotice = (() => {
  const FADE_MS = 220;   // = --dr-panel-rise
  // the close icon of the panels of the player bar (Material "close"), so the X is the same everywhere
  const CLOSE_PATH = 'M6.75 18.667l-1.417 -1.417 5.25 -5.25 -5.25 -5.25 1.417 -1.417 5.25 5.25 5.25 -5.25 1.417 1.417 -5.25 5.25 5.25 5.25 -1.417 1.417 -5.25 -5.25 -5.25 5.25Z';
  let box = null;

  function container() {
    if (box && box.isConnected) return box;
    box = document.createElement('div');
    box.id = 'dr-notices';
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Daily Recs notices');
    document.body.appendChild(box);
    // Escape closes the notice that has the focus (when it can be closed)
    box.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      const el = event.target.closest('.dr-notice');
      const close = el && el.querySelector('.dr-icon-button');
      if (close) close.click();
    });
    return box;
  }

  function remove(el) {
    el.classList.remove('show');
    el.classList.add('leaving');
    setTimeout(() => { el.remove(); restoreSticky(); }, FADE_MS);
  }

  /** A notice that asks for something (update, reload) and has no way to be closed comes back when a passing one is gone: it is never lost. */
  function restoreSticky() {
    if (pending || !sticky || container().querySelector('.dr-notice')) return;
    draw(sticky);
  }

  let pending = null;   // a notice waiting for the one on screen to go: { id, timer }
  let sticky = null;    // the last notice that stays until the user acts (no close icon, no timer)

  function hide(id) {
    if (pending && pending.id === id) { clearTimeout(pending.timer); pending = null; }
    if (sticky && sticky.id === id) sticky = null;
    const el = container().querySelector(`[data-notice="${CSS.escape(id)}"]:not(.leaving)`);
    if (el) remove(el);
  }

  function svgIcon(d) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.setAttribute('viewBox', '0 0 24 24');
    icon.setAttribute('aria-hidden', 'true');
    icon.setAttribute('focusable', 'false');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    icon.appendChild(path);
    return icon;
  }

  function closeButton(onClick) {
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'dr-icon-button';
    close.setAttribute('aria-label', 'Close');
    close.title = 'Close';
    close.appendChild(svgIcon(CLOSE_PATH));
    close.addEventListener('click', onClick);
    return close;
  }

  /**
   * One notice at a time: the one on screen goes away first, and the new one comes in when it is gone (they never overlap). If another
   * arrives while that happens, only the last one is shown.
   */
  function show(notice) {
    if (pending) { clearTimeout(pending.timer); pending = null; }
    const current = [...container().querySelectorAll('.dr-notice')];   // (one that is already leaving counts: the new one waits for it too)
    if (!current.length) { draw(notice); return; }
    current.filter((el) => !el.classList.contains('leaving')).forEach(remove);
    pending = { id: notice.id, timer: setTimeout(() => { pending = null; draw(notice); }, FADE_MS + 30) };
  }

  function draw(notice) {
    const { id, text, name = '', icon = '', action = null, closable = true, autoHide = 0, onClose = () => {} } = notice;
    if (!closable && !autoHide) sticky = notice;
    const el = document.createElement('section');
    el.className = 'dr-notice';
    el.dataset.notice = id;
    el.setAttribute('role', 'status');
    if (icon) {
      const mark = svgIcon(icon);
      mark.classList.add('dr-notice-icon');
      el.appendChild(mark);
    }
    const message = document.createElement('span');
    message.className = 'dr-notice-text';
    message.textContent = text;   // (text only: what comes from a page is never markup)
    if (name) {
      const strong = document.createElement('strong');
      strong.textContent = name;
      message.append(' ', strong);
    }
    el.appendChild(message);
    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'dr-notice-action';
      button.textContent = action.label;
      button.addEventListener('click', () => { button.disabled = true; action.onClick(); if (autoHide) remove(el); });
      el.appendChild(button);
    }
    if (closable) {
      const x = closeButton(() => { remove(el); onClose(); });
      x.classList.add('dr-icon-button--inverse');
      el.appendChild(x);
    }
    if (autoHide) {
      let timer = null;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => remove(el), autoHide); };
      el.addEventListener('pointerenter', () => clearTimeout(timer));
      el.addEventListener('pointerleave', arm);
      arm();
    }
    container().appendChild(el);
    void el.offsetWidth;   // (the first state is drawn before `show` is added, so it opens with a transition)
    el.classList.add('show');
  }

  /**
   * A modal window over the page (what's new after an update): the title (with a caption and a subtitle), a list and the X at the top. It closes with the X, Escape or a click on the veil, and then calls onClose once. Text only. Only one at a time (the same id replaces it).
   * `feature` ({ name, text }) is the new capability of a version: a box with the tag "New", before the list.
   * `actions` is a list of rows with a button: { id, title, text, strong, label, primary, onClick } (`strong` goes after the text, in bold).
   * DRNotice.modal({ id, title, caption, subtitle, lead, feature, items, actions, rate: { text, label, url, onClick }, onClose })
   * Returns say(id, text), which writes how the action of a row went, under its text.
   */
  function modal({ id, title, caption = '', subtitle = '', lead = '', feature = null, items = [], actions = [], rate = null, onClose = () => {} }) {
    document.querySelectorAll(`.dr-modal[data-modal="${CSS.escape(id)}"]`).forEach((old) => old.remove());
    const veil = document.createElement('div');
    veil.className = 'dr-modal';
    veil.dataset.modal = id;
    const dialog = document.createElement('section');
    dialog.className = 'dr-window dr-modal-box';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', `dr-modal-title-${id}`);
    const head = document.createElement('div');
    head.className = 'dr-window-head';
    const heading = document.createElement('h2');
    heading.className = 'dr-window-title';
    heading.id = `dr-modal-title-${id}`;
    heading.textContent = title;
    const titles = document.createElement('div');
    titles.appendChild(heading);
    if (caption) {
      const cap = document.createElement('p');
      cap.className = 'dr-window-caption';
      cap.textContent = caption;
      titles.appendChild(cap);
    }
    if (subtitle) {
      const sub = document.createElement('p');
      sub.className = 'dr-window-subtitle';
      sub.textContent = subtitle;
      titles.appendChild(sub);
    }
    head.appendChild(titles);
    let closed = false;
    const previousFocus = document.activeElement;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      veil.classList.remove('show');
      setTimeout(() => veil.remove(), FADE_MS);
      if (previousFocus && previousFocus.focus) try { previousFocus.focus(); } catch { /* gone */ }
      onClose();
    };
    function onKey(event) {
      if (event.key === 'Escape') { event.stopPropagation(); close(); return; }
      if (event.key !== 'Tab') return;
      // the window is modal: the focus stays inside it (Tab and Shift+Tab go round its buttons and its link)
      const focusable = [...dialog.querySelectorAll('button, a[href]')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;
      if (!dialog.contains(active) || (event.shiftKey && active === first) || (!event.shiftKey && active === last)) {
        event.preventDefault();
        (event.shiftKey && dialog.contains(active) ? last : first).focus();
      }
    }
    const x = closeButton(close);
    head.appendChild(x);
    dialog.appendChild(head);
    if (lead) {
      const intro = document.createElement('p');
      intro.className = 'dr-window-lead';
      intro.textContent = lead;
      dialog.appendChild(intro);
    }
    if (feature) {
      const box = document.createElement('div');
      box.className = 'dr-box dr-feature';
      const name = document.createElement('p');
      name.className = 'dr-feature-title';
      const tag = document.createElement('span');
      tag.className = 'dr-new-tag';
      tag.textContent = 'New';
      name.append(tag, feature.name);
      const text = document.createElement('p');
      text.className = 'dr-feature-text';
      text.textContent = feature.text;
      box.append(name, text);
      dialog.appendChild(box);
    }
    const list = document.createElement('ul');
    list.className = 'dr-window-list';
    for (const text of items) {
      const li = document.createElement('li');
      li.textContent = text;
      list.appendChild(li);
    }
    if (items.length) dialog.appendChild(list);
    const results = new Map();   // id of the row -> where its result is written
    for (const action of actions) {
      const { row, result } = actionRow(action);
      results.set(action.id, result);
      dialog.appendChild(row);
    }
    if (rate && /^https:\/\//.test(rate.url || '')) {   // (a line to rate the extension in the store: only when there is a link)
      const foot = document.createElement('p');
      foot.className = 'dr-window-foot';
      foot.append(`${rate.text} `);
      const link = document.createElement('a');
      link.href = rate.url;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = rate.label;
      if (rate.onClick) link.addEventListener('click', rate.onClick);   // (the link opens the store by itself; this tells the page it was answered)
      foot.appendChild(link);
      dialog.appendChild(foot);
    }
    veil.appendChild(dialog);
    veil.addEventListener('mousedown', (event) => { if (event.target === veil) close(); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(veil);
    void veil.offsetWidth;
    veil.classList.add('show');
    x.focus();
    return (action, text) => { if (results.has(action)) results.get(action).textContent = text; };
  }

  /** A row of a modal: what the action does, and its button. The button is read with the title of the row ("Export" alone does not say what). */
  function actionRow({ title, text, strong = '', label, primary = false, onClick }) {
    const row = document.createElement('div');
    row.className = 'dr-window-row';
    const words = document.createElement('div');
    const name = document.createElement('h3');
    name.textContent = title;
    const about = document.createElement('p');
    about.textContent = text;
    if (strong) {
      const bold = document.createElement('strong');
      bold.textContent = strong;
      about.append(' ', bold);
    }
    const result = document.createElement('p');
    result.className = 'dr-window-result';
    result.setAttribute('role', 'status');
    words.append(name, about, result);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = primary ? 'dr-button dr-button--primary' : 'dr-button';
    button.textContent = label;
    button.setAttribute('aria-label', title);
    button.addEventListener('click', () => { result.textContent = ''; onClick(); });   // (the last result goes: the same text is then read again)
    row.append(words, button);
    return { row, result };
  }

  return { show, hide, modal };
})();

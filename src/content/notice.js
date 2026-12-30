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

  /** An element with a class and a text (text only: what comes from a page or a file is never markup). */
  function element(tag, className, text = '') {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  /**
   * A modal window over the page: a head (title, caption and the X), a body made of sections and, at the end, a foot. It closes with the X, Escape
   * or a click on the veil, and then calls onClose once. Only one at a time (the same id replaces it).
   * DRNotice.modal({ id, title, caption, sections: [section], foot: { text, label, url, onClick }, onClose })
   * A section has any of, in this order: { title, main, text, items, action: { label, onClick }, rows }. `main` is the one the window is about (a larger
   * title); `items` is a list; `action` is a button that closes the window; `rows` are { id, title, text, strong, label, primary, onClick }, each
   * with its button (`strong` goes after the text, in bold).
   * Returns say(id, text), which writes how the action of a row went, under its text.
   */
  function modal({ id, title, caption = '', sections = [], foot = null, onClose = () => {} }) {
    document.querySelectorAll(`.dr-modal[data-modal="${CSS.escape(id)}"]`).forEach((old) => old.remove());
    const veil = element('div', 'dr-modal');
    veil.dataset.modal = id;
    const dialog = element('section', 'dr-window');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', `dr-modal-title-${id}`);
    const head = element('div', 'dr-window-head');
    const heading = element('h2', 'dr-window-title', title);
    heading.id = `dr-modal-title-${id}`;
    const titles = element('div');
    titles.appendChild(heading);
    if (caption) titles.appendChild(element('p', 'dr-window-caption', caption));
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
    const body = element('div', 'dr-window-body');
    const results = new Map();   // id of the row -> where its result is written
    for (const section of sections) body.appendChild(windowSection(section, { close, results }));
    dialog.appendChild(body);
    if (foot && /^https:\/\//.test(foot.url || '')) {   // (a line with a link: only when there is one)
      const line = element('p', '', `${foot.text} `);
      const link = element('a', '', foot.label);
      link.href = foot.url;
      link.target = '_blank';
      link.rel = 'noopener';
      if (foot.onClick) link.addEventListener('click', foot.onClick);   // (the link opens the page by itself; this tells that it was pressed)
      line.appendChild(link);
      const end = element('div', 'dr-window-foot');
      end.appendChild(line);
      dialog.appendChild(end);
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

  /** A section of the body of a modal (see modal). */
  function windowSection({ title = '', main = false, text = '', items = [], action = null, rows = [] }, { close, results }) {
    const section = element('div', 'dr-window-section');
    if (title) section.appendChild(element('h3', main ? 'dr-window-section-title dr-window-section-title--main' : 'dr-window-section-title', title));
    if (text) section.appendChild(element('p', 'dr-window-text', text));
    if (items.length) {
      const list = element('ul', 'dr-window-list');
      for (const item of items) list.appendChild(element('li', '', item));
      section.appendChild(list);
    }
    if (action) {
      const button = element('button', 'dr-button dr-button--primary', action.label);
      button.type = 'button';
      button.addEventListener('click', () => { close(); action.onClick(); });
      section.appendChild(button);
    }
    for (const each of rows) {
      const { row, result } = actionRow(each);
      results.set(each.id, result);
      section.appendChild(row);
    }
    return section;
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

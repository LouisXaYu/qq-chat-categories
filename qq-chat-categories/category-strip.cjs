'use strict';

module.exports = function createCategoryStrip(win, doc, choose) {
  const node = doc.createElement('div');
  node.className = 'sl-chat-categories-strip';

  const viewport = doc.createElement('div');
  viewport.className = 'slcc-strip-viewport';
  const track = doc.createElement('div');
  track.className = 'slcc-strip-track';
  track.setAttribute('role', 'group');
  track.setAttribute('aria-label', '聊天分类');
  const pill = doc.createElement('span');
  pill.className = 'slcc-strip-pill';
  pill.setAttribute('aria-hidden', 'true');
  pill.hidden = true;
  track.append(pill);
  viewport.append(track);

  const more = doc.createElement('button');
  more.type = 'button';
  more.className = 'slcc-strip-more';
  more.textContent = '⋯';
  more.setAttribute('aria-label', '切换分类与设置');
  more.title = '切换分类与设置';
  node.append(viewport, more);

  const tabs = new Map();
  let header;
  let search;
  let active;
  let badgeMode = 'chats';
  let drag;
  let suppressClick = false;
  let lastWidth = 0;

  function updateEdges() {
    const remaining = viewport.scrollWidth - viewport.clientWidth;
    node.toggleAttribute('data-overflow', remaining > 1);
    viewport.toggleAttribute('data-before', viewport.scrollLeft > 1);
    viewport.toggleAttribute('data-after', remaining - viewport.scrollLeft > 1);
  }
  viewport.addEventListener('scroll', updateEdges, { passive: true });

  function movePill() {
    if (!node.isConnected || !active) return;
    pill.style.width = active.offsetWidth + 'px';
    pill.style.transform = 'translateX(' + active.offsetLeft + 'px)';
    pill.hidden = false;
    updateEdges();
  }

  function reveal(button, animate) {
    if (!button || !viewport.clientWidth) return;
    const start = button.offsetLeft;
    const end = start + button.offsetWidth;
    const current = viewport.scrollLeft;
    const space = Math.min(14, Math.max(0, (viewport.clientWidth - button.offsetWidth) / 2));
    if (start >= current + space && end <= current + viewport.clientWidth - space) return;
    const left = start < current + space ? start - space : end - viewport.clientWidth + space;
    const reduce = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    viewport.scrollTo({ left, behavior: animate && !reduce ? 'smooth' : 'auto' });
  }

  function align() {
    if (!header?.isConnected || !node.isConnected) return;
    const column = header.parentElement.getBoundingClientRect();
    const bounds = header.getBoundingClientRect();
    const input = search.getBoundingClientRect();
    const end = Math.max(0, column.right - bounds.right + (parseFloat(win.getComputedStyle(header).paddingRight) || 0));
    const start = Math.max(0, Math.min(input.left - column.left, column.width - end - 66));
    node.style.marginLeft = start + 'px';
    node.style.marginRight = end + 'px';
    movePill();
    if (viewport.clientWidth !== lastWidth) {
      lastWidth = viewport.clientWidth;
      if (!drag) reveal(active, false);
    }
  }

  const resize = new win.ResizeObserver(align);

  function attach(nextHeader, nextSearch) {
    if (header === nextHeader && search === nextSearch && header.nextElementSibling === node) return;
    resize.disconnect();
    header = nextHeader;
    search = nextSearch;
    header.after(node);
    resize.observe(header.parentElement);
    resize.observe(search);
    resize.observe(track);
    resize.observe(viewport);
    align();
    reveal(active, false);
  }

  function detach() {
    if (!header) return;
    releaseDrag();
    resize.disconnect();
    header = null;
    search = null;
    node.remove();
  }

  function update(categories, selected, available, revealSelected = false) {
    const ids = new Set(categories.map(category => category.id));
    for (const [id, tab] of tabs) {
      if (!ids.has(id)) {
        tab.button.remove();
        tabs.delete(id);
      }
    }

    const previous = active;
    let position = pill;
    for (const category of categories) {
      let tab = tabs.get(category.id);
      if (!tab) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.className = 'slcc-strip-tab';
        button.dataset.category = category.id;
        button.addEventListener('click', () => choose(category.id));
        const name = doc.createElement('span');
        name.className = 'slcc-strip-name';
        const badge = doc.createElement('span');
        badge.className = 'slcc-strip-badge';
        badge.hidden = true;
        badge.setAttribute('aria-hidden', 'true');
        button.append(name, badge);
        tab = { button, name, badge, count: 0 };
        tabs.set(category.id, tab);
      }
      if (tab.name.textContent !== category.name) {
        tab.name.textContent = category.name;
        label(tab);
      }
      const pressed = String(category.id === selected);
      if (tab.button.getAttribute('aria-pressed') !== pressed) tab.button.setAttribute('aria-pressed', pressed);
      tab.button.disabled = category.id !== 'all' && !available;
      if (position.nextElementSibling !== tab.button) position.after(tab.button);
      position = tab.button;
    }
    active = tabs.get(selected)?.button;
    movePill();
    if (active !== previous || revealSelected) reveal(active, Boolean(previous));
  }

  function label(tab) {
    const unit = badgeMode === 'messages' ? ' 条已载入未读消息' : ' 个已载入未读会话';
    const title = tab.name.textContent + (tab.count ? '，' + tab.count + unit : '');
    tab.button.title = title;
    tab.button.setAttribute('aria-label', title);
  }

  function setBadges(counts, mode = 'chats') {
    const modeChanged = badgeMode !== mode;
    badgeMode = mode;
    const updates = [];
    for (const [id, tab] of tabs) {
      const count = counts?.get(id) || 0;
      if (count !== tab.count) updates.push({ tab, count });
    }
    if (!updates.length) {
      if (modeChanged) for (const tab of tabs.values()) label(tab);
      return;
    }

    const left = viewport.scrollLeft;
    const right = left + viewport.clientWidth;
    const visible = button => button.offsetLeft < right && button.offsetLeft + button.offsetWidth > left;
    const buttons = left > 0 ? [...track.querySelectorAll('.slcc-strip-tab')].filter(visible) : [];
    const anchor = buttons.includes(doc.activeElement) ? doc.activeElement : buttons[0];
    const anchorLeft = anchor?.offsetLeft;
    for (const { tab, count } of updates) {
      tab.count = count;
      tab.badge.hidden = count === 0;
      tab.badge.textContent = count > 99 ? '99+' : String(count);
      if (!modeChanged) label(tab);
    }
    if (modeChanged) for (const tab of tabs.values()) label(tab);
    if (anchor && anchor.offsetLeft !== anchorLeft) {
      const before = viewport.scrollLeft;
      viewport.scrollLeft = left + anchor.offsetLeft - anchorLeft;
      if (drag?.started) drag.left += viewport.scrollLeft - before;
    }
    movePill();
  }

  function releaseDrag() {
    drag?.lifetime.abort();
    drag = null;
    node.removeAttribute('data-dragging');
  }

  viewport.addEventListener('wheel', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey ||
        !event.deltaY || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
    const limit = viewport.scrollWidth - viewport.clientWidth;
    if (limit < 1) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientWidth : 1;
    const left = Math.min(limit, Math.max(0, viewport.scrollLeft + event.deltaY * unit));
    if (left === viewport.scrollLeft) return;
    event.preventDefault();
    viewport.scrollLeft = left;
  }, { passive: false });

  viewport.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    releaseDrag();
    suppressClick = false;
    if (viewport.scrollWidth <= viewport.clientWidth + 1) return;

    const lifetime = new win.AbortController();
    const { signal } = lifetime;
    const { pointerId } = event;
    drag = { lifetime, start: event.clientX, left: viewport.scrollLeft, started: false };
    win.addEventListener('pointermove', move => {
      if (move.pointerId !== pointerId) return;
      if (!(move.buttons & 1)) { releaseDrag(); return; }
      const delta = move.clientX - drag.start;
      if (!drag.started && Math.abs(delta) < 5) return;
      drag.started = true;
      suppressClick = true;
      node.setAttribute('data-dragging', '');
      viewport.scrollLeft = drag.left - delta;
      if (move.cancelable) move.preventDefault();
    }, { signal });
    for (const type of ['pointerup', 'pointercancel']) {
      win.addEventListener(type, release => { if (release.pointerId === pointerId) releaseDrag(); }, { signal });
    }
    win.addEventListener('blur', releaseDrag, { signal });
  });

  viewport.addEventListener('click', event => {
    if (!suppressClick || event.detail === 0) return;
    suppressClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  track.addEventListener('keydown', event => {
    if (event.isComposing || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const buttons = [...track.querySelectorAll('button:not(:disabled)')];
    const index = buttons.indexOf(doc.activeElement);
    if (index < 0) return;
    const step = event.key === 'ArrowLeft' ? -1 : 1;
    const next = buttons[(index + step + buttons.length) % buttons.length];
    event.preventDefault();
    next.focus({ preventScroll: true });
    reveal(next, true);
  });
  track.addEventListener('focusin', event => {
    if (!drag) reveal(event.target, false);
  });

  return { node, more, attach, detach, update, setBadges };
};

'use strict';

module.exports = function mountChatCategories(win, doc, model, createRecentList, createCategoryStrip, css) {
  const owner = Symbol.for('snowlora.qq-chat-categories.renderer');
  if (win[owner]) return;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const prefix = 'sl-chat-categories';

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(text, action, className = '') {
    const node = element('button', className, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  const style = element('style', '', css);
  const trigger = button('', () => togglePanel(trigger), prefix + '-trigger');
  trigger.setAttribute('aria-label', '聊天分类');
  const strip = createCategoryStrip(win, doc, id => choose(id, false));
  strip.more.addEventListener('click', () => togglePanel(strip.more));
  const clearUnread = button('未读 ×', () => setUnreadOnly(false), 'slcc-unread-clear');
  clearUnread.hidden = true;
  clearUnread.title = '退出只看未读';
  clearUnread.setAttribute('aria-label', clearUnread.title);
  strip.more.before(clearUnread);
  for (const opener of [trigger, strip.more]) {
    opener.setAttribute('aria-haspopup', 'dialog');
    opener.setAttribute('aria-expanded', 'false');
    opener.setAttribute('aria-controls', prefix + '-panel');
  }
  const icon = element('span', prefix + '-folder');
  icon.setAttribute('aria-hidden', 'true');
  trigger.append(icon);

  const panel = element('div', prefix + '-panel');
  panel.id = prefix + '-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '聊天分类');
  panel.hidden = true;
  const empty = element('div', prefix + '-empty', '这个分类暂无会话');
  empty.hidden = true;
  empty.setAttribute('role', 'status');

  let recent;
  let adapter;
  let available = false;
  let account = '';
  let groups = [];
  let selected = 'all';
  let unreadOnly = false;
  let placement = model.loadPlacement();
  let badgeSettings = model.loadBadgeSettings();
  let page = 'categories';
  let draft;
  let storageError = '';
  let visibleRows;
  let pendingProjection;
  let frame = 0;
  let retryDelay = 0;
  let retryTimer = 0;
  let badgeTimer = 0;
  let stopWatching;
  let unreadDirty = true;
  let counts;
  let panelOpener;
  let panelAnchor;
  const placements = [
    { id: 'sidebar', name: '左侧导航栏' },
    { id: 'search', name: '搜索栏下方' }
  ];
  const badgeModes = [
    { id: 'chats', name: '未读会话数' },
    { id: 'messages', name: '未读消息数' }
  ];

  function currentAccount() {
    try { return win.LiuliQQ?.selfUid?.() || ''; } catch { return ''; }
  }

  function readGroups() {
    storageError = '';
    try {
      groups = account ? model.load(account) : [];
    } catch (error) {
      groups = [];
      storageError = error.message;
    }
  }

  function syncAccount() {
    const next = currentAccount();
    if (next === account) return;
    account = next;
    selected = 'all';
    unreadOnly = false;
    readGroups();
    closePanel();
    updateFilter();
  }

  function selectedName() {
    return model.presets.concat(groups).find(group => group.id === selected)?.name || '全部聊天';
  }

  function updateTrigger(revealSelected = false) {
    trigger.title = '聊天分类 · ' + selectedName() + (unreadOnly ? ' · 只看未读' : '');
    trigger.setAttribute('aria-label', trigger.title);
    trigger.dataset.filtered = String(selected !== 'all' || unreadOnly);
    trigger.toggleAttribute('data-unread', unreadOnly);
    clearUnread.hidden = !unreadOnly;
    if (strip.node.isConnected) strip.update(model.presets.concat(groups), selected, available, revealSelected);
  }

  function showMenuCounts() {
    if (panel.hidden || page !== 'categories') return;
    for (const choice of panel.querySelectorAll('[data-category]')) {
      const count = counts?.get(choice.dataset.category) || 0;
      const badge = choice.querySelector('.slcc-menu-badge');
      badge.hidden = !count;
      const text = count > 99 ? '99+' : String(count);
      if (badge.textContent !== text) badge.textContent = text;
      const unit = badgeSettings.mode === 'messages' ? ' 条未读消息' : ' 个未读会话';
      const title = choice.firstElementChild.textContent + (count ? '，' + count + unit : '');
      choice.title = title;
      choice.setAttribute('aria-label', title);
    }
  }

  function refreshBadges() {
    unreadDirty = false;
    counts = available && adapter ? model.unreadCounts(adapter.getUnreadChats(), groups, badgeSettings) : null;
    if (strip.node.isConnected) strip.setBadges(counts, badgeSettings.mode);
    showMenuCounts();
  }

  function stopUnreadUpdates() {
    stopWatching?.();
    stopWatching = null;
    if (badgeTimer) win.clearInterval(badgeTimer);
    badgeTimer = 0;
  }

  function syncUnreadUpdates() {
    const needed = unreadOnly || strip.node.isConnected || (!panel.hidden && page === 'categories');
    if (!adapter || doc.hidden || !needed) {
      stopUnreadUpdates();
      return;
    }
    if (!stopWatching && !badgeTimer) {
      unreadDirty = true;
      stopWatching = adapter.watchUnread(() => {
        unreadDirty = true;
        schedule();
      });
      if (!stopWatching) badgeTimer = win.setInterval(refreshBadges, 500);
    }
    if (unreadDirty) refreshBadges();
  }

  function placePanel() {
    if (panel.hidden || !panelOpener?.isConnected) return;
    const rect = panelOpener.getBoundingClientRect();
    if (!panelAnchor || (rect.right > 8 && rect.width > 0)) panelAnchor = rect;
    const width = panel.offsetWidth;
    const height = panel.offsetHeight;
    const fromStrip = panelOpener === strip.more;
    const left = fromStrip ? panelAnchor.right - width : panelAnchor.right + 8;
    const top = fromStrip ? panelAnchor.bottom + 6 : panelAnchor.top;
    const x = Math.max(8, Math.min(left, win.innerWidth - width - 8));
    const y = Math.max(8, Math.min(top, win.innerHeight - height - 8));
    panel.style.left = x + 'px';
    panel.style.top = y + 'px';
  }

  function scroller() {
    return adapter?.viewport.closest('.q-scroll-view') || recent?.querySelector('.q-scroll-view.scroll-view--memory');
  }

  function placeEmpty() {
    empty.hidden = !recent || (!unreadOnly && selected === 'all') || visibleRows !== 0 || !available;
    if (empty.hidden) return;
    const text = unreadOnly ? '当前分类暂无未读会话' : '这个分类暂无会话';
    if (empty.textContent !== text) empty.textContent = text;
    const scrollView = scroller();
    const bounds = (scrollView || recent).getBoundingClientRect();
    empty.style.left = bounds.left + 'px';
    empty.style.top = Math.max(bounds.top, Math.min(bounds.top + (scrollView ? 24 : 72), bounds.bottom - 32)) + 'px';
    empty.style.width = bounds.width + 'px';
  }

  function updateFilter(resetScroll = false) {
    updateTrigger(resetScroll);
    unreadDirty = true;
    visibleRows = undefined;
    placeEmpty();
    if (!adapter) return;
    const category = selected === 'all' ? null : model.predicate(selected, groups);
    const unread = unreadOnly ? { includeMuted: badgeSettings.includeMuted[badgeSettings.mode] } : null;
    adapter.setFilter(category, unread);
    schedule();
    if (resetScroll) win.requestAnimationFrame(() => {
      const scrollView = scroller();
      if (scrollView) scrollView.scrollTop = 0;
    });
  }

  function setUnreadOnly(value) {
    if (!available && value) return;
    unreadOnly = value;
    updateFilter(true);
    if (!panel.hidden) closePanel(true);
  }

  function choose(id, returnFocus = true) {
    if (id === selected) {
      updateTrigger(true);
      closePanel(returnFocus);
      return;
    }
    selected = id;
    updateFilter(true);
    closePanel(returnFocus);
  }

  function togglePanel(opener) {
    if (!panel.hidden && panelOpener === opener) {
      closePanel(true);
      return;
    }
    closePanel();
    syncAccount();
    readGroups();
    page = 'categories';
    panelOpener = opener;
    panelAnchor = null;
    panel.hidden = false;
    opener.setAttribute('aria-expanded', 'true');
    unreadDirty = true;
    renderPanel(true);
  }

  function closePanel(returnFocus = false) {
    const opener = panelOpener;
    panelOpener = null;
    panel.hidden = true;
    panel.replaceChildren();
    panelAnchor = null;
    draft = null;
    opener?.setAttribute('aria-expanded', 'false');
    if (returnFocus && opener?.isConnected) opener.focus({ preventScroll: true });
    if (!strip.node.isConnected && !unreadOnly) stopUnreadUpdates();
  }

  function go(next) {
    page = next;
    renderPanel(true);
  }

  function title(text, back) {
    const header = element('div', 'slcc-header');
    header.append(element('strong', '', text));
    if (back) header.append(button('返回', () => go(back), 'slcc-link'));
    return header;
  }

  function appendCheckbox(label, checked) {
    const box = element('input', 'slcc-toggle-input');
    box.type = 'checkbox';
    box.checked = checked;
    const check = element('span', 'slcc-check-mark');
    check.setAttribute('aria-hidden', 'true');
    label.append(box, check);
    return box;
  }

  function addOptions() {
    const manage = button('管理分组', () => go('manage'), 'slcc-management');
    manage.disabled = !account || Boolean(storageError);
    if (!account) manage.title = '正在识别当前 QQ 账号';
    const options = element('div', 'slcc-options');
    options.append(manage, button('分类位置', () => go('placement'), 'slcc-management'),
      button('未读角标', () => go('badges'), 'slcc-management'));
    panel.append(options);
  }

  function renderCategories() {
    const header = title('切换分类');
    const toggle = button('只看未读', () => setUnreadOnly(!unreadOnly), 'slcc-unread-toggle');
    toggle.setAttribute('aria-pressed', String(unreadOnly));
    toggle.disabled = !available;
    toggle.title = badgeSettings.includeMuted[badgeSettings.mode] ? '包含免打扰会话' : '已排除免打扰会话';
    header.append(toggle);
    panel.append(header);
    const list = element('div', 'slcc-categories slcc-switcher');
    for (const category of model.presets.concat(groups)) {
      const choice = button('', () => choose(category.id), 'slcc-choice');
      const badge = element('span', 'slcc-menu-badge');
      badge.setAttribute('aria-hidden', 'true');
      badge.hidden = true;
      choice.append(element('span', 'slcc-choice-name', category.name), badge);
      choice.dataset.category = category.id;
      choice.disabled = category.id !== 'all' && !available;
      if (category.id === selected) choice.setAttribute('aria-current', 'true');
      if (category === groups[0]) choice.classList.add('slcc-first-custom');
      list.append(choice);
    }
    if (groups.length) {
      const search = element('input', 'slcc-input slcc-group-search');
      search.type = 'search';
      search.autocomplete = 'off';
      search.placeholder = '搜索分类';
      search.setAttribute('aria-label', '搜索分类');
      const noResult = element('p', 'slcc-message', '没有匹配的分类');
      noResult.hidden = true;
      noResult.setAttribute('role', 'status');
      const choices = [...list.children];
      list.append(noResult);
      search.addEventListener('input', () => {
        const query = search.value.trim().toLocaleLowerCase();
        for (const choice of choices) {
          choice.hidden = !choice.firstElementChild.textContent.toLocaleLowerCase().includes(query);
        }
        noResult.hidden = choices.some(choice => !choice.hidden);
        list.scrollTop = 0;
        placePanel();
      });
      panel.append(search);
    }
    panel.append(list);
    if (!available) panel.append(element('p', 'slcc-message', '当前会话列表暂不可筛选。'));
    else if (adapter?.hasUnloadedChats()) panel.append(element('p', 'slcc-message', '筛选和角标以 QQ 当前已载入的会话为准。'));
    if (storageError) panel.append(element('p', 'slcc-message', storageError));
    addOptions();
    showMenuCounts();
  }

  function renderPlacement() {
    panel.append(title('分类位置', 'categories'));
    const list = element('div', 'slcc-categories');
    const errorArea = element('p', 'slcc-error');
    errorArea.setAttribute('role', 'alert');
    for (const option of placements) {
      const choice = button(option.name, () => {
        if (placement === option.id) {
          go('categories');
          return;
        }
        try {
          model.savePlacement(option.id);
        } catch (error) {
          errorArea.textContent = error.message;
          placePanel();
          return;
        }
        placement = option.id;
        closePanel();
        bind();
        const nextOpener = strip.node.isConnected ? strip.more : trigger;
        nextOpener.focus({ preventScroll: true });
      }, 'slcc-choice');
      if (option.id === placement) choice.setAttribute('aria-current', 'true');
      list.append(choice);
    }
    panel.append(list, errorArea);
  }

  function renderBadgeSettings() {
    panel.append(title('未读角标', 'categories'));
    const list = element('div', 'slcc-categories');
    const errorArea = element('p', 'slcc-error');
    errorArea.setAttribute('role', 'alert');
    function save(next) {
      try {
        badgeSettings = model.saveBadgeSettings(next);
        errorArea.textContent = '';
        if (unreadOnly) updateFilter(true);
        else refreshBadges();
        return true;
      } catch (error) {
        errorArea.textContent = error.message;
        placePanel();
        return false;
      }
    }
    for (const mode of badgeModes) {
      const choice = button(mode.name, () => {
        if (mode.id !== badgeSettings.mode && save({ ...badgeSettings, mode: mode.id })) renderPanel(true);
      }, 'slcc-choice');
      if (mode.id === badgeSettings.mode) choice.setAttribute('aria-current', 'true');
      list.append(choice);
    }
    const mode = badgeSettings.mode;
    const filterLabel = element('label', 'slcc-check-setting');
    const box = appendCheckbox(filterLabel, badgeSettings.includeMuted[mode]);
    filterLabel.append(element('span', '', '包含免打扰会话'));
    box.addEventListener('change', () => {
      const next = { ...badgeSettings, includeMuted: { ...badgeSettings.includeMuted, [mode]: box.checked } };
      if (!save(next)) box.checked = badgeSettings.includeMuted[mode];
    });
    panel.append(list, filterLabel, errorArea);
  }

  function startEditing(group) {
    draft = { id: group?.id, name: group?.name || '', members: new Set(group?.members), query: '' };
    go('edit');
  }

  function showManagement() {
    panel.append(title('管理分组', 'categories'));
    const list = element('div', 'slcc-categories');
    for (const group of groups) {
      list.append(button(group.name, () => startEditing(group), 'slcc-choice'));
    }
    if (groups.length) panel.append(list);
    panel.append(button('新建分组', () => startEditing(null), 'slcc-management'));
  }

  function saveChanges(action, errorArea) {
    const editingAccount = account;
    syncAccount();
    if (!editingAccount || editingAccount !== account) return;
    try {
      groups = action();
      if (!model.presets.concat(groups).some(group => group.id === selected)) selected = 'all';
      updateFilter();
      draft = null;
      go('manage');
    } catch (error) {
      errorArea.textContent = error.message;
      placePanel();
    }
  }

  function showEditor() {
    const editing = draft.id;
    const form = element('form', 'slcc-editor');
    const name = element('input', 'slcc-input');
    name.autocomplete = 'off';
    name.maxLength = 32;
    name.value = draft.name;
    name.setAttribute('aria-label', '分组名称');
    name.placeholder = '分组名称';
    name.addEventListener('input', () => { draft.name = name.value; });

    const search = element('input', 'slcc-input');
    search.type = 'search';
    search.autocomplete = 'off';
    search.value = draft.query;
    search.placeholder = '搜索最近会话';
    search.setAttribute('aria-label', '搜索最近会话');
    const members = element('div', 'slcc-members');
    members.setAttribute('role', 'group');
    members.setAttribute('aria-label', '分组成员');
    const count = element('div', 'slcc-count');
    const error = element('p', 'slcc-error');
    error.setAttribute('role', 'alert');

    function displayCount() { count.textContent = '已选 ' + draft.members.size + ' 个会话'; }
    function displayMembers() {
      const chats = model.memberOptions(adapter?.getChats() || [], draft.members);
      const query = draft.query.trim().toLocaleLowerCase();
      const matching = chats.filter(chat => chat.name.toLocaleLowerCase().includes(query));
      members.replaceChildren();
      for (const chat of matching) {
        const row = element('label', 'slcc-member');
        const box = appendCheckbox(row, draft.members.has(chat.key));
        box.addEventListener('change', () => {
          if (box.checked) draft.members.add(chat.key);
          else draft.members.delete(chat.key);
          displayCount();
        });
        const caption = element('span', 'slcc-member-name', chat.name);
        caption.title = chat.name;
        row.append(caption, element('span', 'slcc-kind', chat.kind === 'group' ? '群组' : '私人'));
        members.append(row);
      }
      if (!matching.length) members.append(element('p', 'slcc-message', '没有可选的会话。'));
      members.scrollTop = 0;
      displayCount();
      placePanel();
    }
    search.addEventListener('input', () => { draft.query = search.value; displayMembers(); });

    const controls = element('div', 'slcc-controls');
    if (editing) controls.append(button('删除分组', () => go('confirm'), 'slcc-danger'));
    const save = element('button', 'slcc-primary', '保存');
    save.type = 'submit';
    controls.append(save);
    form.append(name, search, count, members, error, controls);
    form.addEventListener('submit', event => {
      event.preventDefault();
      saveChanges(() => editing ? model.edit(account, editing, draft.name, draft.members) :
        model.create(account, draft.name, draft.members), error);
    });
    panel.append(title(editing ? '编辑分组' : '新建分组', 'manage'), form);
    displayMembers();
  }

  function confirmDelete() {
    const group = groups.find(item => item.id === draft.id);
    const error = element('p', 'slcc-error');
    error.setAttribute('role', 'alert');
    const controls = element('div', 'slcc-controls');
    controls.append(button('取消', () => go('edit'), 'slcc-link'),
      button('确认删除', () => saveChanges(() => model.remove(account, draft.id), error), 'slcc-danger'));
    panel.append(title('删除分组'), element('p', 'slcc-message', '删除「' + (group?.name || draft.name) + '」？'), error, controls);
  }

  function renderPanel(focus = false) {
    if (panel.hidden) return;
    panel.replaceChildren();
    if (page === 'categories') renderCategories();
    else if (page === 'placement') renderPlacement();
    else if (page === 'badges') renderBadgeSettings();
    else if (page === 'manage') showManagement();
    else if (page === 'edit') showEditor();
    else confirmDelete();
    syncUnreadUpdates();
    placePanel();
    if (focus) {
      const control = panel.querySelector('.slcc-group-search, [aria-label="分组名称"], [aria-current="true"]') ||
        panel.querySelector('button:not(:disabled)');
      control?.focus({ preventScroll: true });
      panel.querySelector('.slcc-switcher [aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
    }
  }

  function onProjection(projection) {
    pendingProjection = projection;
    unreadDirty = true;
    schedule();
  }

  function unbindList() {
    stopUnreadUpdates();
    adapter?.dispose();
    adapter = null;
    recent = null;
    pendingProjection = null;
    available = false;
    counts = null;
    visibleRows = undefined;
    strip.setBadges(null, badgeSettings.mode);
    empty.hidden = true;
  }

  function mountControls(nav) {
    const header = placement === 'search' ? recent.querySelector(':scope > .contact-top-bar') : null;
    const search = header?.querySelector(':scope > .main-search');
    if (search?.getClientRects().length) {
      if (panelOpener === trigger) closePanel();
      trigger.remove();
      if (!strip.node.isConnected) unreadDirty = true;
      strip.attach(header, search);
    } else {
      if (panelOpener === strip.more) closePanel();
      strip.detach();
      if (nav && !nav.contains(trigger)) {
        const messages = [...nav.querySelectorAll(':scope > .nav-item')].find(item => {
          return [item, ...item.querySelectorAll('[aria-label]')].some(node => /消息/.test(node.getAttribute('aria-label') || ''));
        });
        if (messages) messages.after(trigger);
        else nav.prepend(trigger);
      } else if (!nav) trigger.remove();
    }
  }

  function bind() {
    const main = /^#\/main(?:[/?]|$)/.test(win.location.hash);
    const nav = main ? doc.querySelector('.container-sidebar .sidebar__nav') : null;
    const nextRecent = main ? doc.querySelector('.recent-contact') : null;
    if (!nextRecent) {
      if (recent) unbindList();
      trigger.remove();
      strip.detach();
      if (!panel.hidden) closePanel();
      return;
    }
    const listChanged = recent !== nextRecent || (adapter && !nextRecent.contains(adapter.viewport));
    if (listChanged) {
      unbindList();
      recent = nextRecent;
      retryDelay = 0;
    }
    syncAccount();
    mountControls(nav);
    if (!adapter && Date.now() >= retryDelay) {
      adapter = createRecentList(recent, onProjection);
      retryDelay = Date.now() + 500;
      if (adapter) {
        available = true;
        updateFilter();
      }
      if ((adapter || listChanged) && page === 'categories') renderPanel(true);
    }
    if (pendingProjection) {
      const result = pendingProjection;
      pendingProjection = null;
      if (available !== result.available) {
        available = result.available;
        if (!available) {
          selected = 'all';
          unreadOnly = false;
          unbindList();
          recent = nextRecent;
          retryDelay = Date.now() + 500;
        }
        if (page === 'categories') renderPanel();
      }
      visibleRows = result.visible;
    }
    if (!adapter && !retryTimer) retryTimer = win.setTimeout(() => { retryTimer = 0; schedule(); }, 550);
    adapter?.syncPinned();
    updateTrigger();
    syncUnreadUpdates();
    placeEmpty();
    placePanel();
  }

  function schedule() {
    if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; bind(); });
  }

  doc.head.append(style);
  doc.body.append(panel, empty);
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (panel.contains(record.target) || strip.node.contains(record.target) || empty.contains(record.target)) continue;
      if (recent?.contains(record.target)) {
        if (record.target.closest?.('.rc-pin-list') || record.target === scroller()) unreadDirty = true;
        schedule();
        continue;
      }
      if (recent && (!recent.isConnected || (!trigger.isConnected && !strip.node.isConnected))) {
        schedule();
        continue;
      }
      if (!recent || !strip.node.isConnected) {
        const changed = [...record.addedNodes, ...record.removedNodes];
        if (changed.some(node => node.nodeType === 1 &&
            (node.matches('.recent-contact, .sidebar__nav') || node.querySelector('.recent-contact, .sidebar__nav')))) {
          schedule();
        }
      }
    }
  });
  observer.observe(doc.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-contact-id'] });
  win.addEventListener('hashchange', schedule, { signal });
  win.addEventListener('resize', schedule, { signal });
  win.addEventListener('focus', schedule, { signal });
  win.addEventListener('liuli-scope', schedule, { signal });
  doc.addEventListener('visibilitychange', schedule, { signal });
  win.addEventListener('storage', event => {
    if (event.key === null || event.key === model.badgeSettingsKey) {
      badgeSettings = model.loadBadgeSettings();
      if (unreadOnly) updateFilter();
      else refreshBadges();
      if (page === 'badges' || page === 'categories') renderPanel();
      if (event.key === model.badgeSettingsKey) return;
    }
    if (event.key === null || event.key === model.placementKey) {
      placement = model.loadPlacement();
      schedule();
      if (event.key === model.placementKey) return;
    }
    if (event.key !== null && !event.key.startsWith('snowlora.qq-chat-categories.v1:')) return;
    syncAccount();
    readGroups();
    if (!model.presets.concat(groups).some(group => group.id === selected)) selected = 'all';
    updateFilter();
    if (page === 'categories') renderPanel();
  }, { signal });
  doc.addEventListener('pointerdown', event => {
    if (!panel.hidden && !panel.contains(event.target) && !panelOpener?.contains(event.target)) closePanel();
  }, { capture: true, signal });
  doc.addEventListener('keydown', event => {
    if (panel.hidden || event.isComposing) return;
    const search = panel.querySelector('.slcc-group-search');
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (search?.value) {
        search.value = '';
        search.dispatchEvent(new win.Event('input'));
        search.focus({ preventScroll: true });
        return;
      }
      closePanel(true);
      return;
    }
    if (page !== 'categories' || !panel.contains(doc.activeElement)) return;
    const fromSearch = search && event.target === search;
    const arrow = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    if (!arrow && !(fromSearch && event.key === 'Enter')) return;
    const choices = [...panel.querySelectorAll('[data-category]:not([hidden]):not(:disabled)')];
    event.preventDefault();
    event.stopPropagation();
    if (!choices.length) return;
    if (event.key === 'Enter') {
      const query = search.value.trim().toLocaleLowerCase();
      const exact = choices.find(choice => choice.firstElementChild.textContent.toLocaleLowerCase() === query);
      (exact || choices[0]).click();
      return;
    }
    const index = choices.indexOf(doc.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const origin = index < 0 && step < 0 ? 0 : index;
    const next = choices[(origin + step + choices.length) % choices.length];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'nearest' });
  }, { capture: true, signal });

  win[owner] = {
    dispose() {
      lifetime.abort();
      observer.disconnect();
      if (frame) win.cancelAnimationFrame(frame);
      if (retryTimer) win.clearTimeout(retryTimer);
      unbindList();
      strip.detach();
      trigger.remove();
      panel.remove();
      empty.remove();
      style.remove();
      delete win[owner];
    }
  };
  schedule();
};
